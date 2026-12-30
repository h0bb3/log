// Browser checks for site-wide keyboard shortcuts, the help dialog and nav tooltips.
//
//   node tools/check/site-keys.mjs [base-URL]
//   SITE_KEYS_SCREENSHOT_DIR   optional directory for 390/1440 screenshots
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import axe from 'axe-core';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const postURL = new URL('2026/12/10/one-engine-four-worlds.html', base).href;
const footerButton = '.site-foot .shortcuts-link button';
const help = 'dialog.shortcuts';
const randomButton = '#archive .section-head button.random-post';
const indexURL = new URL('search-index.json', base).href;
const shots = process.env.SITE_KEYS_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });

const EXPECTED_LINKS = [
  { key: '1', title: 'Projects (1)', hrefSuffix: '#projects', extra: false },
  { key: '2', title: 'Archive (2)', hrefSuffix: '#archive', extra: false },
  { key: '3', title: 'Tags (3)', hrefSuffix: 'tags.html', extra: false },
  { key: '4', title: 'Search posts (4 or /)', hrefSuffix: 'search.html', ariaLabel: '4 Search posts', extra: false },
  { key: '5', title: 'Atom feed (5)', hrefSuffix: 'feed.xml', extra: true },
  { key: '6', title: 'GitHub (6)', hrefPrefix: 'https://github.com/', extra: true },
];

const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--no-sandbox', '--disable-audio-output'],
});

async function setupPage(browser, { width = 1440, height = 900, scheme = 'dark', js = true, touch = false, intercept } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
  // Navigating from a @view-transition HTML page to same-origin feed.xml (no CSS opt-in)
  // triggers Chromium's own ViewTransition opt-in abort rejection on the destination document.
  page.on('pageerror', err => {
    if (err.message.includes('ViewTransition opt-in disabled')) return;
    errors.push(`pageerror: ${err.message}`);
  });
  await page.setViewport({ width, height, hasTouch: touch, isMobile: touch });
  await page.setJavaScriptEnabled(js);
  await page.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: scheme },
    { name: 'prefers-reduced-motion', value: 'reduce' },
  ]);
  await page.setRequestInterception(true);
  page.on('request', req => {
    const url = new URL(req.url());
    if (intercept?.(req, url)) return;
    if (url.hostname === 'api.github.com') return req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"total_count":0,"incomplete_results":false,"items":[]}' });
    if (url.hostname === 'gc.zgo.at') return req.respond({ status: 200, contentType: 'text/javascript', body: '' });
    if (url.hostname === 'github.com') return req.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><title>GitHub stub</title>' });
    // Raw Atom XML (feed.xml) has no <link rel="icon">, so Chromium probes /favicon.ico.
    if (url.pathname === '/favicon.ico') return req.respond({ status: 204, body: '' });
    return req.continue();
  });
  return { page, errors };
}

async function navInfo(page) {
  return page.$$eval('.site-head nav a', links => links.map(a => {
    const r = a.getBoundingClientRect();
    return {
      key: a.dataset.key || '',
      title: a.getAttribute('title') || '',
      ariaLabel: a.getAttribute('aria-label') || '',
      href: a.href,
      extra: a.classList.contains('nav-extra'),
      visible: getComputedStyle(a).display !== 'none' && r.width > 0 && r.height > 0,
    };
  }));
}

const between = [['Newer post', 'n'], ['Older post', 'p']];
// The articles used for the image viewer are both the last part of a series.
const lastPart = [['Newer post', 'n'], ['Previous part in series', 'p']];
const middlePart = [['Next part in series', 'n'], ['Previous part in series', 'p']];

async function checkHelp(page, label, viewer, neighbours = []) {
  const chord = await page.evaluate(() => /Mac/.test(navigator.platform) ? '⌘K' : 'Ctrl+K');
  const rows = await page.$eval(help, d => [...d.querySelectorAll('dt')].map(dt =>
    [dt.innerText, [...dt.nextElementSibling.querySelectorAll('kbd')].map(k => k.innerText).join('')]));
  assert.deepEqual(rows, [
    ['Quick jump', chord], ['Focus search', '/'], ['Random post', 'r'], ...neighbours, ['Show or hide this list', '?'],
    ['Projects', '1'], ['Archive', '2'], ['Tags', '3'], ['Search posts', '4'], ['Atom feed', '5'], ['GitHub', '6'],
    ...(viewer === 'multiple' ? [
      ['Browse images in Fit', '←→'], ['First / last image in Fit', 'HomeEnd'],
    ] : []),
    ...(viewer ? [
      ['Pan when zoomed', '←↑↓→'], ['Zoom in / out', '+−'],
      ['Fit to screen', '0'], ['Original size (1:1)', '1'], ['Close viewer', 'Esc'],
    ] : []),
  ], label);
  await page.evaluate(axe.source);
  const issues = await page.$eval(help, async (d, footer) => {
    const issues = [];
    if (!d.matches(':modal') || !d.querySelector('button:focus')) issues.push('not modal or Close not focused');
    const title = d.querySelector('h2');
    if (title.innerText !== 'Keyboard shortcuts' || title.getBoundingClientRect().right > d.querySelector('button').getBoundingClientRect().left) {
      issues.push('expected title and Close side by side');
    }
    const bounds = d.getBoundingClientRect();
    if (bounds.left < 0 || bounds.right > innerWidth || bounds.top < 0 || bounds.bottom > innerHeight ||
        d.scrollWidth > d.clientWidth || document.documentElement.scrollWidth > innerWidth) issues.push('overflow');
    // axe may leave one-character keys undecided. Check every rendered colour pair.
    const { Color, getContrast } = window.axe.commons.color;
    const opener = document.querySelector(footer);
    for (const el of [opener, opener.querySelector('kbd'), ...d.querySelectorAll('h2, h3, dt, kbd, button')]) {
      const rect = el.getBoundingClientRect();
      const box = d.contains(el) ? bounds : { left: 0, right: innerWidth };
      if (!rect.width || rect.left < box.left || rect.right > box.right || el.scrollWidth > el.clientWidth) {
        issues.push('clipped ' + el.textContent);
      }
      let bg;
      for (let parent = el; parent; parent = parent.parentElement) {
        bg = new Color().parseString(getComputedStyle(parent).backgroundColor);
        if (bg.alpha) break;
      }
      const ratio = getContrast(bg, new Color().parseString(getComputedStyle(el).color));
      if (bg.alpha !== 1 || !(ratio >= 4.5)) issues.push(el.textContent + ' contrast ' + ratio);
    }
    const { violations } = await window.axe.run(d);
    return [...issues, ...violations.map(v => v.id)];
  }, footerButton);
  assert.deepEqual(issues, [], label);
  if (shots) await page.screenshot({ path: join(shots, label + '.png') });
}

async function checkClosed(page, selector) {
  assert.equal(await page.$eval(help, d => d.open), false, 'help closed');
  assert.equal(await page.evaluate(s => document.activeElement.matches(s), selector), true, 'focus back on ' + selector);
}

// Exercise the two ends of the draw without depending on which post happens to be newest.
async function draw(page, roll, action, expected) {
  await page.evaluate(value => { Math.random = () => value; }, roll);
  const [response] = await Promise.all([page.waitForNavigation(), action()]);
  // The next viewport can revalidate a post already drawn in this browser.
  assert([200, 304].includes(response?.status()), 'the selected article exists');
  assert.equal(page.url(), expected);
  assert(await page.$('article.post h1'), 'the selected page is a post');
}

async function checkRandomPost() {
  const archive = new URL('#archive', base).href;
  const key = page => page.keyboard.press('r');
  const positions = page => page.$$eval('#archive .section-head > *, #archive .archive-actions > *, #archive .years', items =>
    items.map(el => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]));
  for (const scheme of ['light', 'dark']) {
    for (const [width, height, large] of [[1440, 900], [390, 844], [390, 844, true]]) {
      const touch = width === 390;
      const label = `random-${scheme}-${width}${large ? '-200pct' : ''}`;
      const gate = Promise.withResolvers();
      let requests = 0;
      const { page, errors } = await setupPage(browser, { width, height, scheme, touch, intercept(req, url) {
        if (url.pathname.endsWith('/site-keys.js')) return gate.promise.then(() => req.continue());
        if (url.href === indexURL) requests++;
      } });
      if (large) {
        const client = await page.createCDPSession();
        await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
      }
      const loaded = page.goto(archive);
      await page.waitForFunction(() => document.readyState === 'interactive' && document.querySelector('#archive .random-post')?.offsetHeight >= 44);
      const before = await positions(page);
      gate.resolve();
      await loaded;
      assert.deepEqual(await positions(page), before, label + ': controls and years stay put as JS starts');
      await page.$eval('#archive', el => el.scrollIntoView({ behavior: 'instant' }));
      const posts = await page.$$eval('#archive .list a', links => links.map(a => a.href));
      assert(posts.length > 2);
      assert(await page.$eval(randomButton, b => {
        const box = b.getBoundingClientRect();
        const tag = b.nextElementSibling;
        const hit = y => b.contains(document.elementFromPoint(box.x + box.width / 2, y));
        return b.innerText.trim() === 'Random post' && b.title === 'Open a random post (r)' &&
          b.getAttribute('aria-keyshortcuts') === 'r' && tag.textContent === 'by tag →' &&
          box.width >= 44 && box.height >= 44 && hit(box.top + 1) && hit(box.bottom - 1) &&
          box.left >= 0 && box.right <= innerWidth && tag.getBoundingClientRect().right <= innerWidth &&
          b.scrollWidth <= b.clientWidth && document.documentElement.scrollWidth <= innerWidth;
      }), label + ': name, hint, hit area and bounds');
      if (shots) await page.screenshot({ path: join(shots, label + '.png') });
      await page.emulateMediaType('print');
      assert.equal(await page.$eval(randomButton, b => b.offsetWidth), 0);
      await page.emulateMediaType('screen');
      await page.focus('#archive .section-head a');
      await page.keyboard.down('Shift');
      await page.keyboard.press('Tab');
      await page.keyboard.up('Shift');
      assert(await page.$eval(randomButton, b => b.matches(':focus-visible') && parseFloat(getComputedStyle(b).outlineWidth) >= 2),
        label + ': keyboard focus');
      const activate = () => large ? page.keyboard.press('Enter') : touch ? page.tap(randomButton) : page.click(randomButton);
      await draw(page, 0, activate, posts[0]);
      if (!large) {
        await page.goto(archive);
        await draw(page, 0.999999, () => key(page), posts.at(-1));
        assert.equal(requests, 0, 'no index fetch on home or when arriving on an article');
        await page.evaluate(() => history.replaceState(null, '', '?read=1#main'));
        await draw(page, 0.999999, () => key(page), posts.at(-2));
        assert.equal(requests, 1, 'one lazy index fetch, current article excluded even with query and fragment');
      }
      assert.deepEqual(errors, [], label);
      await page.close();
    }
  }
  console.log('PASS Random post: click, tap, Enter, r, current post exclusion, stable layout, focus, print, 390/1440 light/dark and 200%');

  const gate = Promise.withResolvers();
  let requests = 0;
  const { page, errors } = await setupPage(browser, { intercept(req, url) {
    if (url.href !== indexURL) return;
    requests++;
    if (requests === 1) return gate.promise.then(() => req.continue());
    if (requests === 2) return req.respond({ contentType: 'application/json',
      body: JSON.stringify({ version: 1, posts: [{ url: 'https://example.invalid/elsewhere' }] }) });
  } });
  await page.goto(archive);
  const oldest = await page.$$eval('#archive .list a', links => links.at(-1).href);
  await page.goto(new URL('search.html?year=1999', base).href, { waitUntil: 'domcontentloaded' });
  // With a keyboard the words field has focus on arrival (t1500): r is a shortcut once focus has left it.
  await page.waitForFunction(() => document.activeElement?.id === 'search-query');
  await page.evaluate(() => document.activeElement.blur());
  await draw(page, 0.999999, async () => {
    await key(page);
    await key(page);
    await page.waitForFunction(() => document.querySelector('.random-status')?.textContent.startsWith('Opening'));
    gate.resolve();
  }, oldest);
  assert.equal(requests, 1, 'share the in-flight full index even with a zero-result filter');
  const tags = new URL('tags.html', base).href;
  await page.goto(tags);
  await key(page);
  await page.waitForFunction(() => document.querySelector('.random-status')?.textContent.includes('unavailable'));
  assert.equal(page.url(), tags, 'invalid index stays on page');
  await draw(page, 0.999999, () => key(page), oldest);
  assert.equal(requests, 3, 'a new keypress retries after failure');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS r: shared search index, double press, rejected external URL and manual retry on Tags');
}

// On an article the index can be slow or unavailable while Top is fixed to the screen.
async function checkRandomStatus() {
  for (const scheme of ['light', 'dark']) {
    for (const width of [320, 390, 1440]) {
      let gate;
      const { page, errors } = await setupPage(browser, { width, height: width === 320 ? 568 : 844, scheme, touch: width < 500,
        intercept(req, url) {
          if (url.href === indexURL) return gate.promise.then(() => req.respond({ contentType: 'application/json', body: '{}' }));
        },
      });
      await page.goto(new URL('2026/12/03/corecad.html', base).href);
      const client = await page.createCDPSession();
      for (const percent of [100, 200]) {
        gate = Promise.withResolvers();
        await client.send('Page.setFontSizes', { fontSizes: { standard: 16 * percent / 100, fixed: 13 * percent / 100 } });
        // Top shows after a turn back up where it lies over the text (t1500): a frame apart, or the two steps count as one.
        await page.evaluate(() => new Promise(done => {
          window.scrollTo({ top: 2 * innerHeight + 120, behavior: 'instant' });
          requestAnimationFrame(() => requestAnimationFrame(() => { window.scrollTo({ top: 2 * innerHeight, behavior: 'instant' }); done(); }));
        }));
        await page.waitForSelector('.back-to-top', { visible: true });
        await page.keyboard.press('r');
        for (const message of ['Opening', 'unavailable']) {
          await page.waitForFunction(text => document.querySelector('.random-status').textContent.includes(text), {}, message);
          const label = `random-${message}-${scheme}-${width}-${percent}`;
          const issue = await page.$eval('.random-status', status => {
            const box = status.getBoundingClientRect();
            const top = document.querySelector('.back-to-top').getBoundingClientRect();
            if (!box.height || box.top < 0 || box.bottom > innerHeight || box.left < 0 || box.right > innerWidth ||
                status.scrollWidth > status.clientWidth) return 'clipped status';
            if (!top.width || (box.right > top.left && box.bottom > top.top)) return 'status covers Top';
            if (!parseFloat(getComputedStyle(status).borderWidth)) return 'missing status border';
          });
          assert(!issue, label + ': ' + issue);
          if (shots) await page.screenshot({ path: join(shots, label + '.png') });
          if (message === 'Opening') gate.resolve();
        }
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  }
  console.log('PASS r: loading and failure messages clear Top at 320/390/1440, light/dark, 100/200% text');
}

try {
  await checkRandomPost();
  await checkRandomStatus();
  // 1. Markup, titles, aria-label and responsive visibility (desktop + mobile, JS on + off).
  for (const [width, js] of [[1440, true], [390, true], [1440, false], [390, false]]) {
    const { page, errors } = await setupPage(browser, { width, height: 844, scheme: 'dark', js });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    const links = await navInfo(page);
    assert.equal(links.length, 6, `${width}px js=${js}: expected 6 nav links`);
    for (let i = 0; i < EXPECTED_LINKS.length; i++) {
      const exp = EXPECTED_LINKS[i], got = links[i];
      assert.equal(got.key, exp.key, `link ${i + 1} data-key`);
      assert.equal(got.title, exp.title, `link ${i + 1} title`);
      assert.equal(got.extra, exp.extra, `link ${i + 1} nav-extra class`);
      if (exp.ariaLabel) assert.equal(got.ariaLabel, exp.ariaLabel, 'link 4 preserves aria-label');
      if (exp.hrefSuffix) assert(got.href.endsWith(exp.hrefSuffix), `link ${i + 1} href ${got.href}`);
      if (exp.hrefPrefix) assert(got.href.startsWith(exp.hrefPrefix), `link ${i + 1} href ${got.href}`);
      const expectVisible = width >= 816 ? true : !exp.extra;
      assert.equal(got.visible, expectVisible, `${width}px js=${js}: link ${exp.key} visibility`);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false, `${width}px js=${js}: no horizontal overflow`);
    assert.equal(await page.$eval(footerButton, b => !!b.offsetWidth), js, 'footer help needs JavaScript');
    assert.equal(await page.$eval(randomButton, b => !!b.offsetWidth), js, 'Random post needs JavaScript');
    if (!js) assert.equal(await page.$(help), null, 'no dialog without JavaScript');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS markup & responsive nav: 6 numbered links, titles, aria-label and mobile visibility (JS on/off)');

  // 2. '/' from home navigates to /search.html, focuses #search-query once, and accepts immediate typing.
  {
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'dark' });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle2' }),
      page.keyboard.press('/'),
    ]);
    assert.equal(page.url(), new URL('search.html', base).href, '/ navigates to clean search.html URL');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'search-query', '/ focuses #search-query on arrival');
    // Typing shortcuts inside #search-query must send them to the input.
    await page.keyboard.type('123456/?r');
    assert.equal(page.url(), new URL('search.html', base).href, 'typing 123456/? in search input stays on search.html');
    assert.equal(await page.$eval('#search-query', el => el.value), '123456/?r', 'typed characters reach input verbatim');
    // With a keyboard at hand the field is ready on every arrival (t1500), also after a reload.
    await page.reload({ waitUntil: 'networkidle2' });
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'search-query', 'reload keeps #search-query ready for typing');
    assert.deepEqual(errors, []);
    await page.close();
  }
  {
    // On a touch screen focus would raise the keyboard, so only / asks for it, once (one-shot sessionStorage flag).
    const { page, errors } = await setupPage(browser, { width: 390, height: 844, scheme: 'dark', touch: true });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle2' }),
      page.keyboard.press('/'),
    ]);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'search-query', 'touch: / focuses #search-query on arrival');
    await page.reload({ waitUntil: 'networkidle2' });
    assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'search-query', 'touch: reload does not re-focus #search-query');
    await page.goto(new URL('search.html?q=noatun', base).href, { waitUntil: 'networkidle2' });
    assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'search-query', 'touch: a plain arrival leaves the keyboard down');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS / from home: opens search.html, focuses input once, silent while typing');

  // 3. '/' when already on /search.html focuses and selects query without typing '/';
  //    Swedish Shift+7 works, US Shift+/ (?) opens help, and blocked sessionStorage still navigates.
  {
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'light' });
    await page.goto(new URL('search.html?q=noatun', base).href, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => /^\d+ posts?/.test(document.querySelector('[role=status]')?.textContent.trim() || ''));
    // Scroll down so input is above viewport, ensure focus is not in input.
    await page.evaluate(() => { window.scrollTo(0, 800); document.activeElement?.blur(); });
    await page.keyboard.press('/');
    const focused = await page.evaluate(() => {
      const el = document.getElementById('search-query');
      const r = el.getBoundingClientRect();
      const head = document.querySelector('.site-head').getBoundingClientRect();
      return {
        active: document.activeElement === el,
        value: el.value,
        selected: el.value.slice(el.selectionStart, el.selectionEnd),
        belowHead: r.top >= head.bottom - 1 && r.bottom <= innerHeight,
      };
    });
    assert.equal(focused.active, true, '/ on search.html focuses #search-query');
    assert.equal(focused.value, 'noatun', '/ does not insert slash into input');
    assert.equal(focused.selected, 'noatun', '/ selects existing query text');
    assert.equal(focused.belowHead, true, 'focused search input scrolls clear of sticky header');

    // Holding '/' down on search.html must not overwrite the selected query on key repeat;
    // releasing and pressing '/' again inside the input still types '/'.
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.down('/');
    await page.keyboard.down('/');
    await page.keyboard.down('/');
    await page.keyboard.up('/');
    assert.equal(await page.$eval('#search-query', el => el.value), 'noatun', 'holding / repeat does not type slashes into input');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('/');
    assert.equal(await page.$eval('#search-query', el => el.value), 'noatun/', 'typing / after keyup works normally inside input');
    await page.$eval('#search-query', el => { el.value = 'noatun'; });

    // Silent when focus is on any search filter.
    for (const sel of ['#search-tag', '#search-year', '#search-sort']) {
      await page.focus(sel);
      for (const k of ['1', '2', '3', '4', '/', '?', 'r', 'n', 'p']) await page.keyboard.press(k);
      assert.equal(page.url(), new URL('search.html?q=noatun', base).href, `shortcuts silent in ${sel}`);
      assert.equal(await page.evaluate(s => document.activeElement?.matches(s), sel), true, `focus stays in ${sel}`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  {
    // Swedish layout Shift+7 triggers search. US Shift+/ ('?') opens help.
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'dark' });
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('storage blocked'); } });
    });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true })));
    assert(await page.$eval(help, d => d.open), 'Shift+/ opens help with storage blocked');
    await page.keyboard.press('Escape');
    assert.equal(page.url(), base.href, 'US Shift+/ (?) does not navigate');
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle2' }),
      page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', shiftKey: true, bubbles: true, cancelable: true }))),
    ]);
    assert.equal(page.url(), new URL('search.html', base).href, 'Swedish Shift+7 navigates even with blocked sessionStorage');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS / on search.html, select guards, Swedish Shift+7 and blocked sessionStorage');

  // 4. Keys 1-6 navigation from home and from an article, plus AZERTY Shift+1 and modifier/repeat/IME guards.
  {
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'dark' });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    // Modifiers, repeat, IME composing, and US Shift+1 ('!') must do nothing.
    for (const init of [
      { key: '/', ctrlKey: true },
      { key: '/', metaKey: true },
      { key: '/', altKey: true },
      { key: '1', ctrlKey: true },
      { key: '2', metaKey: true },
      { key: '3', altKey: true },
      { key: '4', ctrlKey: true },
      { key: '3', repeat: true },
      { key: '3', isComposing: true },
      { key: '?', ctrlKey: true },
      { key: '?', metaKey: true },
      { key: '?', altKey: true },
      { key: '?', repeat: true },
      { key: '?', isComposing: true },
      { key: '?', keyCode: 229 },
      { key: 'r', ctrlKey: true },
      { key: 'r', metaKey: true },
      { key: 'r', altKey: true },
      { key: 'r', shiftKey: true },
      { key: 'R', shiftKey: true },
      { key: 'r', repeat: true },
      { key: 'r', isComposing: true },
      { key: '!', shiftKey: true },
    ]) {
      assert(await page.evaluate(o => document.dispatchEvent(new KeyboardEvent('keydown', { ...o, bubbles: true, cancelable: true })), init),
        'browser shortcut must not be cancelled: ' + JSON.stringify(init));
      assert.equal(await page.$eval(help, d => d.open), false, JSON.stringify(init));
    }
    await new Promise(r => setTimeout(r, 100));
    assert.equal(page.url(), base.href, 'modified/repeat/composing/shifted-symbol keys do nothing');

    // Home: 1 -> #projects, 2 -> #archive (and visible below sticky header).
    await page.keyboard.press('1');
    assert.equal(new URL(page.url()).hash, '#projects', '1 jumps to #projects on home');
    await page.keyboard.press('2');
    assert.equal(new URL(page.url()).hash, '#archive', '2 jumps to #archive on home');

    // Both editable targets and events already handled elsewhere suppress shortcuts.
    const stayed = await page.evaluate(() => {
      const ta = document.createElement('textarea');
      const ce = document.createElement('div');
      ce.contentEditable = 'true';
      for (const el of [ta, ce]) {
        document.body.append(el);
        el.focus();
        for (const key of ['3', '/', '?', 'r']) {
          if (!el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))) return false;
        }
        el.remove();
      }
      const event = new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true });
      event.preventDefault();
      document.dispatchEvent(event);
      return !document.querySelector('dialog[open]');
    });
    assert.equal(stayed, true, 'shortcuts silent in editors and on prevented events');

    // Article -> 1, 2, 3, 4, 5, 6 and AZERTY Shift+1.
    const targets = [
      ['1', new URL('#projects', base).href],
      ['2', new URL('#archive', base).href],
      ['3', new URL('tags.html', base).href],
      ['4', new URL('search.html', base).href],
      ['5', new URL('feed.xml', base).href],
    ];
    for (const [key, expected] of targets) {
      await page.goto(postURL, { waitUntil: 'networkidle2' });
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle2' }),
        page.keyboard.press(key),
      ]);
      assert.equal(page.url(), expected, `key ${key} navigates to ${expected}`);
      if (key === '4') {
        await page.waitForFunction(() => !document.getElementById('search-form')?.hidden);
        // Since t1500 every arrival with a keyboard has the field ready, not only the one by /.
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'search-query', 'key 4 arrives with the field ready for typing');
      }
    }
    // Key 6 -> GitHub (stubbed by request interceptor).
    await page.goto(postURL, { waitUntil: 'networkidle2' });
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      page.keyboard.press('6'),
    ]);
    assert(page.url().startsWith('https://github.com/'), `key 6 navigates to GitHub (got ${page.url()})`);

    // AZERTY Shift+1 from post -> #projects.
    await page.goto(postURL, { waitUntil: 'networkidle2' });
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', shiftKey: true, bubbles: true, cancelable: true }))),
    ]);
    assert.equal(page.url(), new URL('#projects', base).href, 'AZERTY Shift+1 activates link 1');

    // Fullscreen guard: shortcuts stay silent while document.fullscreenElement is active.
    await page.goto(postURL, { waitUntil: 'networkidle2' });
    const enteredFs = await page.evaluate(() => {
      const btn = document.createElement('button');
      btn.id = 'fs-test-btn';
      btn.textContent = 'FS';
      btn.style.cssText = 'position:fixed;top:0;left:0;z-index:9999';
      btn.addEventListener('click', () => document.documentElement.requestFullscreen?.());
      document.body.append(btn);
      return Boolean(document.documentElement.requestFullscreen);
    });
    assert.equal(enteredFs, true, 'fullscreen API available');
    await page.click('#fs-test-btn');
    await page.waitForFunction(() => Boolean(document.fullscreenElement), { timeout: 5000 });
    for (const k of ['1', '2', '3', '4', '5', '6', '/', '?', 'r', 'n', 'p']) await page.keyboard.press(k);
    assert.equal(await page.$eval(help, d => d.open), false, 'no help in fullscreen');
    await new Promise(r => setTimeout(r, 100));
    assert.equal(page.url(), postURL, 'shortcuts stay silent in fullscreen');
    await page.evaluate(() => document.exitFullscreen?.());
    await page.waitForFunction(() => !document.fullscreenElement, { timeout: 5000 });
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS keys 1-6: home hashes, cross-page navigation, GitHub, AZERTY Shift+1, fullscreen and guards');

  // 5. Image viewer modal (<dialog open>): 1 zooms to 1:1, 2-6 and / stay silent; after Escape, shortcuts resume.
  {
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'dark' });
    await page.goto(postURL, { waitUntil: 'networkidle2' });
    const opener = await page.waitForSelector('img.post-image-open');
    await opener.evaluate(el => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await opener.click();
    await page.waitForSelector('dialog.post-image-viewer[open] img:not([hidden])', { timeout: 20000 });
    const fitStatus = await page.$eval('.post-image-status', el => el.textContent);
    // Key 1 must zoom to 1:1 in the viewer, NOT navigate to #projects.
    await page.keyboard.press('1');
    await page.waitForFunction(() => document.querySelector('.post-image-status')?.textContent.includes('100%'), { timeout: 5000 });
    assert.equal(page.url(), postURL, 'key 1 in open image viewer stays on article');
    assert.notEqual(await page.$eval('.post-image-status', el => el.textContent), fitStatus, 'key 1 zoomed viewer to 100%');
    // Keys 2-6 and / must stay silent while dialog is open.
    for (const k of ['2', '3', '4', '5', '6', '/', '?', 'r', 'n', 'p']) await page.keyboard.press(k);
    assert.equal(await page.$eval(help, d => d.open), false, 'no help over image viewer');
    await new Promise(r => setTimeout(r, 100));
    assert.equal(page.url(), postURL, 'keys 2-6 and / stay silent while image viewer is open');
    assert.equal(await page.$eval('dialog.post-image-viewer', d => d.open), true, 'image viewer stays open');
    // Close viewer with Escape, then verify shortcuts work again.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog.post-image-viewer')?.open);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      page.keyboard.press('3'),
    ]);
    assert.equal(page.url(), new URL('tags.html', base).href, 'shortcuts resume after closing image viewer');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS image viewer modal: 1 zooms 1:1, 2-6 & / silent while open, resume after Escape');

  // 6. Embedded WASM demo posts (e.g. plasma.html): 1-6 yield to demo's render-mode shortcuts, while / still opens search.
  {
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'dark' });
    const plasmaURL = new URL('2025/09/15/plasma.html', base).href;
    await page.goto(plasmaURL, { waitUntil: 'networkidle2' });
    await page.keyboard.press('?');
    assert.match(await page.$eval(help, d => d.innerText), /reserved for the demo/);
    await page.keyboard.press('2');
    assert(await page.$('#renderRawBtn.active'), 'number keys do not change the demo behind help');
    await page.keyboard.press('Escape');
    for (const k of ['1', '2', '3', '4', '5', '6']) await page.keyboard.press(k);
    await new Promise(r => setTimeout(r, 100));
    assert.equal(page.url(), plasmaURL, '1-6 yield to embedded demo mode shortcuts on plasma.html');
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle2' }),
      page.keyboard.press('/'),
    ]);
    assert.equal(page.url(), new URL('search.html', base).href, '/ still opens search from plasma.html');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'search-query', '/ focuses #search-query from plasma.html');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS embedded WASM demo post: 1-6 yield to demo modes, / still opens search');

  // 7. Mobile viewport (390px): / and 1-6 work cleanly + optional screenshots.
  {
    const { page, errors } = await setupPage(browser, { width: 390, height: 844, scheme: 'dark' });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    if (shots) await page.screenshot({ path: join(shots, 'home-dark-390.png') });
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle2' }),
      page.keyboard.press('/'),
    ]);
    assert.equal(page.url(), new URL('search.html', base).href, 'mobile / opens search.html');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'search-query', 'mobile / focuses #search-query');
    if (shots) await page.screenshot({ path: join(shots, 'search-focused-dark-390.png') });
    await page.evaluate(() => document.activeElement?.blur());
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      page.keyboard.press('5'),
    ]);
    assert.equal(page.url(), new URL('feed.xml', base).href, 'mobile key 5 still activates rss link');
    assert.deepEqual(errors, []);
    await page.close();
  }
  if (shots) {
    for (const [scheme, width, height] of [['dark', 1440, 900], ['light', 1440, 900], ['light', 390, 844]]) {
      const { page, errors } = await setupPage(browser, { width, height, scheme });
      await page.goto(base.href, { waitUntil: 'networkidle2' });
      await page.screenshot({ path: join(shots, `home-${scheme}-${width}.png`) });
      assert.deepEqual(errors, []);
      await page.close();
    }
  }
  console.log('PASS mobile viewport: / and 1-6 work cleanly with zero errors');

  // 8. Both entry points, all four ways out, and the longer list only on posts with a viewer.
  for (const scheme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 900], [390, 844], [320, 568]]) {
      const touch = width < 500;
      const { page, errors } = await setupPage(browser, { width, height, scheme, touch });
      const run = `${scheme}-${width}${width === 320 ? '-200pct' : ''}`;
      if (width === 320) {
        const client = await page.createCDPSession();
        await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
      }
      await page.goto(base.href);
      await page.focus('.brand');
      await page.keyboard.down('?');
      await page.keyboard.down('?'); // holding the key must not immediately close help
      await page.keyboard.up('?');
      await checkHelp(page, 'shortcuts-' + run, false);
      for (const k of ['/', '1', '2', '3', '4', '5', '6', 'r', 'n', 'p']) await page.keyboard.press(k);
      assert.equal(page.url(), base.href, 'no navigation while reading help');
      await page.keyboard.press('?');
      await checkClosed(page, '.brand');

      await page.$eval(footerButton, b => b.scrollIntoView({ behavior: 'instant', block: 'center' }));
      if (shots) await page.screenshot({ path: join(shots, 'footer-' + run + '.png') });
      const activate = selector => touch ? page.tap(selector) : page.click(selector);
      await activate(footerButton);
      assert(await page.$eval(help, d => d.matches(':modal')), 'footer opens modal help');
      await activate(help + ' button');
      await checkClosed(page, footerButton);
      await page.keyboard.press('Enter');
      await page.click(help + ' h2');
      assert(await page.$eval(help, d => d.open), 'inside click leaves help open');
      await page.mouse.click(2, 2);
      await checkClosed(page, footerButton);
      await page.keyboard.press('?');
      await page.emulateMediaType('print');
      assert(await page.$eval(help, (d, footer) => d.open && !d.offsetWidth && !document.querySelector(footer).offsetWidth &&
        getComputedStyle(d, '::backdrop').display === 'none', footerButton), 'no print button, dialog or backdrop');
      await page.emulateMediaType('screen');
      await page.keyboard.press('Escape');
      await checkClosed(page, footerButton);

      await page.goto(postURL);
      await page.focus('.brand');
      await page.keyboard.press('?');
      await checkHelp(page, 'shortcuts-viewer-' + run, 'multiple', lastPart);
      if (width === 320) {
        assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '32px');
        await page.keyboard.press('End');
        await page.waitForFunction(() => {
          const d = document.querySelector('.shortcuts');
          return d.scrollTop > 0 && d.scrollTop + d.clientHeight >= d.scrollHeight - 1;
        });
        assert(await page.$eval(help, d => {
          const close = d.querySelector('button').getBoundingClientRect();
          const last = d.querySelector('dl:last-child dd:last-child').getBoundingClientRect();
          return close.top >= 0 && close.bottom < last.top && last.bottom <= innerHeight;
        }), 'last shortcut and Close both reachable at 200%');
        if (shots) await page.screenshot({ path: join(shots, 'shortcuts-end-' + run + '.png') });
        await page.keyboard.press('?');
        await page.keyboard.press('?');
        assert(await page.$eval(help, d => d.open && d.scrollTop === 0), 'reopen from the top');
      }
      await page.keyboard.press('Escape');
      await checkClosed(page, '.brand');
      assert.deepEqual(errors, [], run);
      await page.close();
    }
  }
  console.log('PASS shortcuts: ? and footer, keyboard, touch, backdrop, focus, viewer, light/dark contrast, axe, 320px at 200%, print');

  // 9. A single image has no browsing keys, and a text-only post has no viewer.
  {
    const { page, errors } = await setupPage(browser);
    await page.goto(new URL('2026/12/24/two-games-i-dont-understand.html', base).href);
    assert.equal((await page.$$('.post-image-open')).length, 1);
    await page.keyboard.press('?');
    await checkHelp(page, 'shortcuts-single', 'single', middlePart);
    await page.keyboard.press('Escape');
    await page.goto(new URL('2024/07/31/python-and-solana.html', base).href);
    await page.keyboard.press('?');
    assert(await page.$eval(help, d => d.open && !d.innerText.includes('Image viewer')));
    await page.evaluateOnNewDocument(() => { HTMLDialogElement.prototype.showModal = undefined; });
    await page.goto(base.href);
    await page.keyboard.press('?');
    assert.equal(await page.$eval(footerButton, b => b.offsetWidth), 0);
    assert.equal(await page.$(help), null);
    await page.keyboard.press('2');
    assert.equal(new URL(page.url()).hash, '#archive', 'navigation still works without native dialogs');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS single-image and text-only help, missing native dialog support and no-JS footer');

  // 10. n/p follow the footer's own links: series first, then the pager or its Read next card.
  {
    const { page, errors } = await setupPage(browser, { width: 390, height: 844 });
    const url = path => new URL(path, base).href;
    const rows = () => page.$eval(help, d => [...d.querySelectorAll('dt')]
      .map(dt => [dt.innerText, dt.nextElementSibling.innerText]).filter(([, key]) => key === 'n' || key === 'p'));
    const nextPart = ['Next part in series', 'n'], previousPart = ['Previous part in series', 'p'];
    const [newer, older] = between;
    await page.goto(base.href);
    const archive = await page.$$eval('#archive .list a', links => links.map(a => a.href));
    // The newest post has nothing newer. When it is a later part of a series, p follows the series box
    // to the part before it, which need not be the post before it in the archive (t1514).
    await page.goto(archive[0]);
    const newestPart = await page.$eval('main', m => m.querySelector('#post-series a[rel="prev"]')?.href ?? null);
    const cases = [
      // The first and last parts fall back to the global neighbour in the free direction.
      ['2026/07/19/one-week-at-full-sail.html', [nextPart, older], '2026/07/20/the-long-watch.html', '2026/05/11/the-ghost-grows-up.html'],
      ['2026/07/21/the-deep-end.html', [nextPart, previousPart], '2026/07/22/the-shallows.html', '2026/07/20/the-long-watch.html'],
      ['2026/08/15/the-sea-gets-its-close-up.html', [newer, previousPart], '2026/11/07/the-editor-retires.html', '2026/07/29/the-wind-has-an-opinion.html'],
      // Two series side by side on the same day: p leaves the first part for the other series' last.
      ['2026/12/23/twenty-games-for-a-decided-battle.html', [nextPart, older], '2026/12/24/two-games-i-dont-understand.html', '2026/12/23/sir-avatar.html'],
      ['2026/12/23/sir-avatar.html', [newer, previousPart], '2026/12/23/twenty-games-for-a-decided-battle.html', '2026/12/20/local-open-source-ai-avatar.html'],
      // Both in the pager, then both only as Read next cards (also with an embedded demo).
      ['2026/11/07/the-editor-retires.html', between, '2026/11/22/noatun-sunken-gardens.html', '2026/08/15/the-sea-gets-its-close-up.html'],
      ['2025/09/15/plasma.html', between, '2025/11/15/interference.html', '2025/09/12/random-noise-wasm.html'],
      [archive[0], [newestPart ? previousPart : older], null, newestPart ?? archive[1]],
      [archive.at(-1), [newer], archive.at(-2), null],
    ];
    for (const [path, expected, next, prev] of cases) {
      const start = url(path);
      for (const [key, target] of [['n', next], ['p', prev]]) {
        await page.goto(start);
        await page.keyboard.press('?');
        assert.deepEqual(await rows(), expected, `help on ${path}`);
        for (const k of ['n', 'p']) await page.keyboard.press(k);
        await page.keyboard.press('Escape');
        assert.equal(page.url(), start, `n/p silent while help is open on ${path}`);
        if (target) {
          await Promise.all([page.waitForNavigation(), page.keyboard.press(key)]);
          assert.equal(page.url(), url(target), `${key} on ${path}`);
        } else {
          assert(await page.evaluate(k => document.dispatchEvent(
            new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), key), `${key} unbound at the end of the archive`);
          await new Promise(r => setTimeout(r, 100));
          assert.equal(page.url(), start);
        }
      }
    }

    // Caps Lock works; modifiers, Shift, repeat, IME, handled events and editors do not.
    await page.goto(postURL);
    assert.equal(await page.evaluate(() => {
      const send = (target, init) => target.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }));
      const extras = [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true },
        { repeat: true }, { isComposing: true }, { keyCode: 229 }];
      for (const key of ['n', 'p']) for (const extra of extras) if (!send(document, { key, ...extra })) return false;
      for (const tag of ['input', 'textarea', 'select', 'div']) {
        const el = document.createElement(tag);
        if (tag === 'div') el.contentEditable = 'true';
        document.body.append(el);
        el.focus();
        for (const key of ['n', 'p']) if (!send(el, { key })) return false;
        el.remove();
      }
      const stop = event => event.preventDefault();
      window.addEventListener('keydown', stop, true);
      for (const key of ['n', 'p']) send(document, { key });
      window.removeEventListener('keydown', stop, true);
      return true;
    }), true, 'guards leave n/p alone');
    await new Promise(r => setTimeout(r, 100));
    assert.equal(page.url(), postURL, 'guarded n/p stay on the article');
    await Promise.all([
      page.waitForNavigation(),
      page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'N', bubbles: true, cancelable: true }))),
    ]);
    assert.equal(page.url(), url('2026/12/14/dust-protocol-afterlight.html'), 'Caps Lock n');

    // Elsewhere neither key is listed or bound.
    for (const path of ['', 'search.html', 'tags.html', '404.html']) {
      await page.goto(url(path));
      for (const k of ['n', 'p']) await page.keyboard.press(k);
      await new Promise(r => setTimeout(r, 100));
      assert.equal(page.url(), url(path), `n/p unbound on ${path || 'home'}`);
      await page.keyboard.press('?');
      assert.deepEqual(await rows(), [], `n/p not listed on ${path || 'home'}`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS n/p: series, pager and Read next neighbours, archive ends, help labels and guards');
} finally {
  await browser.close();
}
