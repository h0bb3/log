// node tools/check/quick-jump.mjs [base-URL] or tools/check/browser.sh quick-jump
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import axe from 'axe-core';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const url = path => new URL(path, base).href;
const article = '2026/12/26/the-ending-nobody-found.html';
const palette = 'dialog.quick-jump';
const input = palette + ' input';
const option = '#jump-results [role=option]';
const shots = process.env.JUMP_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--no-sandbox', '--disable-audio-output'],
});
const errors = [];

async function visit(path, { width = 1440, height = 900, font = 16, scheme = 'light', mac, intercept } = {}) {
  const page = await browser.newPage();
  const touch = width < 500;
  await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
  await page.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: scheme },
    { name: 'prefers-reduced-motion', value: 'reduce' },
  ]);
  await page.evaluateOnNewDocument(() => {
    addEventListener('pagereveal', event => { window.hadTransition = !!event.viewTransition; });
  });
  if (font === 32) await (await page.createCDPSession()).send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  if (mac) await page.evaluateOnNewDocument(() => Object.defineProperty(navigator, 'platform', { value: 'MacIntel' }));
  const counts = { index: 0, module: 0 };
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', req => {
    const target = new URL(req.url());
    if (target.hostname === 'api.github.com') return req.respond({ contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"total_count":0,"incomplete_results":false,"items":[]}' });
    if (target.origin !== base.origin) return req.respond({ status: 200, body: '' });
    if (target.pathname.endsWith('/search-index.json')) counts.index++;
    if (target.pathname.endsWith('/quick-jump.js')) counts.module++;
    if (!intercept?.(req, target, counts)) return req.continue();
  });
  const search = path.startsWith('search.html');
  const requested = search && page.waitForRequest(url('search-index.json'));
  await page.goto(url(path), { waitUntil: 'domcontentloaded' });
  if (requested) await requested;
  assert.deepEqual(counts, { index: search ? 1 : 0, module: 0 }, 'cold ' + path);
  return { page, counts };
}

async function chord(page, modifier = 'Control') {
  await page.keyboard.down(modifier);
  await page.keyboard.press('k');
  await page.keyboard.up(modifier);
}
async function open(page, modifier) {
  await chord(page, modifier);
  await page.waitForSelector(input + ':focus', { visible: true });
}
async function filter(page, value) {
  await page.$eval(input, el => el.select());
  await page.keyboard.sendCharacter(value);
}
async function selection(page, expected) {
  const result = await page.$eval(palette, d => {
    const field = d.querySelector('input');
    const chosen = d.querySelectorAll('[aria-selected=true]');
    const row = chosen[0];
    const rect = row?.getBoundingClientRect();
    const list = d.querySelector('[role=listbox]').getBoundingClientRect();
    return {
      modal: d.matches(':modal'), focus: field === document.activeElement,
      selected: chosen.length, active: field.getAttribute('aria-activedescendant') === row?.id,
      visible: rect && rect.top < list.bottom && rect.bottom > list.top,
      index: [...d.querySelectorAll('[role=option]')].indexOf(row),
    };
  });
  assert.deepEqual(result, { modal: true, focus: true, selected: 1, active: true, visible: true, index: expected });
}
async function audit(page, label) {
  await page.evaluate(axe.source);
  const issues = await page.$eval(palette, async d => {
    const { violations } = await window.axe.run(d);
    const issues = violations.map(v => [v.id, v.nodes.map(n => n.failureSummary)]);
    for (const el of [document.documentElement, d, ...d.querySelectorAll('header, input, button, [role=listbox], [role=option], footer, a')]) {
      if (!el.offsetWidth) continue;
      const rect = el.getBoundingClientRect();
      if (el.scrollWidth > el.clientWidth + 1 || rect.left < 0 || rect.right > innerWidth + 1) issues.push('overflow ' + el.tagName);
    }
    if (d.scrollHeight > d.clientHeight + 1) issues.push('outer dialog scroll');
    return issues;
  });
  assert.deepEqual(issues, [], label);
  if (shots) await page.screenshot({ path: join(shots, label + '.png') });
}

try {
  for (const scheme of ['light', 'dark']) {
    for (const [width, height, font] of [[1440, 900, 16], [390, 844, 16], [390, 844, 32], [320, 568, 32]]) {
      const { page, counts } = await visit('', { scheme, width, height, font });
      await page.focus('.brand');
      await open(page);
      assert(await page.$eval(input, el => !el.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'k', ctrlKey: true, repeat: true, bubbles: true, cancelable: true,
      }))), 'holding Control+K must not move focus into the browser');
      await page.waitForSelector(option);
      await filter(page, 'game');
      await selection(page, 0);
      // The mark keeps the result's own spelling: the first hit was the tag `game` until it was merged into `games` (t1509).
      assert.equal(await page.$eval(option + ' mark', el => el.textContent.toLowerCase()), 'game');
      await audit(page, `jump-${scheme}-${width}-${font}`);
      const last = (await page.$$(option)).length - 1;
      assert(last > 2);
      for (const [key, i] of [['ArrowDown', 1], ['ArrowUp', 0], ['End', last], ['Home', 0], ['ArrowUp', last]]) {
        await page.keyboard.press(key);
        await selection(page, i);
      }
      await page.emulateMediaType('print');
      assert(await page.$eval(palette, d => !d.offsetWidth && getComputedStyle(d, '::backdrop').display === 'none'));
      await page.emulateMediaType('screen');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.brand:focus');
      await open(page);
      const top = await page.$eval(input, el => el.getBoundingClientRect().top);
      if (width === 320 && shots) {
        await filter(page, 'Fourteen places');
        await page.screenshot({ path: join(shots, `one-${scheme}-320-200pct.png`) });
      }
      await filter(page, 'no hits + & ?');
      assert.equal(await page.$eval(input, el => el.getBoundingClientRect().top), top, 'filter stays put');
      if (width === 320 && shots) await page.screenshot({ path: join(shots, `none-${scheme}-320-200pct.png`) });
      assert.equal(await page.$(option), null);
      assert.equal(await page.$eval(palette + ' a', a => a.href), url('search.html?q=no+hits+%2B+%26+%3F'));
      await page.keyboard.press('Enter');
      if (width === 1440) {
        const box = await (await page.$(input)).boundingBox();
        await page.mouse.move(box.x + 8, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(2, 2, { steps: 5 });
        await page.mouse.up();
        assert(await page.$(palette + '[open]'), 'dragging from the field is not a backdrop click');
      }
      await page.mouse.click(2, 2);
      assert(await page.$('.brand:focus'));
      assert.equal(page.url(), base.href);
      assert.deepEqual(counts, { index: 1, module: 1 }, 'reuse the palette across openings');
      await page.close();
    }
  }
  console.log('PASS Quick jump: keyboard, selection, highlighting, print, focus, cache, full search, axe, 320/390/1440, 200%, light/dark');

  {
    const { page, counts } = await visit('tags.html', { mac: true });
    await page.focus('.brand');
    await page.keyboard.press('?');
    await chord(page);
    assert(await page.$('dialog.shortcuts[open]'));
    assert.equal(await page.$eval('.shortcuts dt + dd kbd', k => k.textContent), '⌘K');
    assert.deepEqual(counts, { index: 0, module: 0 });
    await page.click('.shortcuts dt button');
    await page.waitForSelector(option);
    assert.equal(await page.$('dialog.shortcuts[open]'), null);
    await page.keyboard.press('Escape');
    assert(await page.$('.brand:focus'));
    await page.focus('#tag-filter');
    await chord(page);
    assert(await page.$('#tag-filter:focus'), 'keep the macOS Ctrl+K editing command');
    await open(page, 'Meta');
    await filter(page, 'ending nobody');
    assert.match(await page.$eval(option, el => el.innerText), /Post\s+The ending nobody found/);
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.keyboard.press('Enter')]);
    assert.equal(page.url(), url(article));
    await page.waitForFunction(() => window.hadTransition !== undefined);
    assert.equal(await page.evaluate(() => window.hadTransition), false, 'no navigation animation with reduced motion');
    await page.close();
  }
  {
    const { page } = await visit(article);
    await page.focus('.brand');
    const position = await page.evaluate(() => {
      scrollTo({ top: document.documentElement.scrollHeight / 2, behavior: 'instant' });
      return scrollY;
    });
    await open(page);
    await page.waitForSelector(option);
    await filter(page, 'bringing it back');
    assert.match(await page.$eval(option, el => el.innerText), /Section\s+Bringing it back\s+The ending nobody found/);
    await page.keyboard.press('Escape');
    assert(await page.$('.brand:focus'));
    assert.equal(await page.evaluate(() => scrollY), position, 'keep reading position');
    await open(page);
    await page.keyboard.press('Enter');
    await page.waitForSelector('#bringing-it-back:target');
    assert.equal(page.url(), url(article + '#bringing-it-back'));
    assert.equal(await page.$('dialog[open]'), null);
    await page.close();
  }
  {
    const missing = base.protocol === 'https:' ? 'missing/jump/check.html' : '404.html';
    const { page } = await visit(missing, { width: 390, height: 844 });
    await open(page);
    await page.waitForSelector(option);
    await filter(page, 'neural-rendering');
    assert.match(await page.$eval(option, el => el.innerText), /Tag\s+neural-rendering/);
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.tap(option + ' mark')]);
    assert.equal(page.url(), url('tags.html#neural-rendering'));
    assert(await page.$('.tag-group:target'));
    await page.close();
  }
  console.log('PASS Quick jump: macOS, help button and guard, article, same-page section, reading position, 404 to tag by touch');

  {
    const { page, counts } = await visit('2026/12/10/one-engine-four-worlds.html');
    await page.click('img.post-image-open');
    await page.waitForSelector('dialog.post-image-viewer[open]');
    await chord(page);
    assert(await page.$('dialog.post-image-viewer[open]'));
    assert.deepEqual(counts, { index: 0, module: 0 });
    await page.close();
  }
  {
    const { page } = await visit('');
    const projects = await page.$$eval('#projects .tile:not(.tile-post) h3 a', links => links.map(a => [a.textContent, a.href]));  // not the latest post's tile (t1522)
    await open(page);
    await page.waitForSelector(option);
    for (const [name] of projects) {
      await filter(page, name);
      assert.equal(await page.$eval(option, el => el.innerText.replace(/\s+/gu, ' ')), 'Project ' + name);
    }
    await filter(page, 'Cliffwing');
    assert.equal(await page.$$eval(option, rows => rows.some(r => r.firstElementChild.textContent === 'Project')), false);
    await filter(page, projects[0][0]);
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.keyboard.press('Enter')]);
    assert.equal(page.url(), projects[0][1]);
    await page.close();
  }
  for (const [key, name] of [['iron-tide', 'Iron Tide'], ['noatun-neural', 'Noatun Neural'], ['ai-avatar', 'Building an AI Avatar'], ['armada-games', 'Games inside Armada']]) {
    const { page } = await visit('404.html', { width: 390, height: 844 });
    await open(page);
    await page.waitForSelector(option);
    await filter(page, name.toLowerCase());
    assert.match(await page.$eval(option, el => el.innerText), new RegExp(`^Series\\s+${name}\\s+\\d+ posts$`));
    if (shots && key === 'iron-tide') await page.screenshot({ path: join(shots, 'series-390.png') });
    const count = parseInt(await page.$eval(option + ' small', el => el.textContent));
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.keyboard.press('Enter')]);
    assert.equal(page.url(), url('search.html?series=' + key));
    await page.waitForFunction(n => document.querySelectorAll('#search-results li').length === n, {}, count);
    await page.close();
  }
  console.log('PASS Quick jump: series to filtered search, modal image viewer guard, published projects match home, project navigation (external response stubbed)');

  for (const path of ['', 'search.html?year=1999']) {
    const gate = Promise.withResolvers();
    const { page, counts } = await visit(path, { width: 320, height: 568, font: 32, intercept(req, target, counts) {
      if (target.href !== url('search-index.json') || counts.index > 1) return;
      return gate.promise.then(() => req.respond({ status: 503, body: 'Unavailable' }));
    } });
    if (path) await page.focus('#search-query');
    await open(page);
    await page.waitForSelector('#jump-results');
    await filter(page, 'wrong side');
    await page.waitForFunction(() => document.querySelector('.quick-jump [role=status]').textContent.includes('Loading'));
    await page.keyboard.press('Escape');
    if (path) assert(await page.$('#search-query:focus'));
    await open(page);
    gate.resolve();
    await page.waitForSelector('.quick-jump > button:not([hidden])');
    assert.equal(counts.index, 1, 'one in-flight fetch without automatic retry');
    await audit(page, 'retry-' + (path ? 'search' : 'home'));
    await page.click('.quick-jump > button');
    await page.waitForSelector(option);
    await selection(page, 0);
    assert.match(await page.$eval(option, el => el.innerText), /You fly for the wrong side/);
    assert.equal(counts.index, 2);
    await page.close();
  }
  console.log('PASS Quick jump: in-flight and failed index shared with search, Try again keeps text and focus');
  {
    const { page, counts } = await visit('', { intercept(req, target, counts) {
      if (target.pathname.endsWith('/quick-jump.js') && counts.module === 1) return req.respond({ status: 503, body: '' });
      if (target.href !== url('search-index.json')) return;
      const post = { title: 'Café &amp; &lt;img src=x&gt;', url: counts.index === 1 ? 'https://example.invalid/' : url(article),
        sections: [[0, 'café&amp;tea', 'Café &amp; tea']] };
      return req.respond({ contentType: 'application/json', body: JSON.stringify({ version: 1, posts: [post] }) });
    } });
    await open(page);
    const retry = '.quick-jump > button:not([hidden])';
    await page.waitForSelector(retry);
    assert.equal(counts.index, 0);
    await page.click(retry);
    await page.waitForSelector('#jump-results');
    await page.waitForSelector(retry);
    assert.equal(await page.$(option), null, 'no external post target');
    await page.click(retry);
    await page.waitForSelector(option);
    await filter(page, 'cafe\u0301');
    assert.equal(await page.$eval(option + ' mark', el => el.textContent), 'Café');
    assert.match(await page.$eval(option, el => el.innerText), /Café & <img src=x>/);
    assert.equal(await page.$('#jump-results img'), null);
    await page.keyboard.press('ArrowDown');
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.keyboard.press('Enter')]);
    assert.equal(page.url(), url(article + '#caf%C3%A9%26tea'));
    await page.close();
  }
  console.log('PASS Quick jump: module retry, reject external posts, Unicode marks, entity decoding and fragment encoding');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
