// Exercise the archive as delivered by Jekyll or Pages. Use the no-JS links as the reference.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import axe from 'axe-core';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const archive = new URL('#archive', base).href;
const shots = process.env.ARCHIVE_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--disable-audio-output'],
});
const input = '#archive-filter';
const clear = '.archive-filter button';
const link = '.archive-filter a';
const errors = [];
const requests = [];

async function open(width, height, standard, scheme, { js = true, hold } = {}) {
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  await page.setViewport({ width, height, isMobile: width < 600, hasTouch: width < 600 });
  const client = await page.createCDPSession();
  await client.send('Page.setFontSizes', { fontSizes: { standard, fixed: standard === 32 ? 26 : 13 } });
  await page.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: scheme },
    { name: 'prefers-reduced-motion', value: 'reduce' },
  ]);
  await page.setJavaScriptEnabled(js);
  page.on('pageerror', e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.hostname === 'gc.zgo.at') return req.respond({ contentType: 'text/javascript', body: '' });
    requests.push(url.pathname);
    if (hold && url.pathname.endsWith('/archive-filter.js')) return hold(req);
    return req.continue();
  });
  return page;
}

const visible = (page, selector) => page.$eval(selector, el => el.checkVisibility({ visibilityProperty: true }));
const focused = page => page.$eval(input, el => el === document.activeElement);
const fill = (page, q) => page.$eval(input, (el, q) => {
  el.focus();
  el.value = q;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, q);

async function checkRows(page, expected) {
  const actual = await page.evaluate(() => {
    // Checking [hidden] alone would miss display:grid and display:flex overriding it.
    const shown = selector => [...document.querySelectorAll(selector)].filter(el => el.getClientRects().length);
    return {
      posts: shown('#archive .list a').map(a => a.href),
      groups: shown('#archive .year h3').map(el => el.id),
      jumps: shown('.years a').map(a => [a.hash, a.querySelector('small').textContent, a.ariaLabel]),
    };
  });
  const counts = Object.entries(Object.groupBy(expected, post => post.year)).reverse();
  assert.deepEqual(actual.posts, expected.map(post => post.url));
  assert.deepEqual(actual.groups, counts.map(([year]) => 'year-' + year));
  assert.deepEqual(actual.jumps, counts.map(([year, posts]) => [
    '#year-' + year, String(posts.length), year + ', ' + posts.length + (posts.length === 1 ? ' post' : ' posts'),
  ]));
}

async function checkAnchor(page, id) {
  await page.waitForFunction(id => {
    const target = document.getElementById(id);
    const rect = target.getBoundingClientRect();
    // A visible year can receive native focus before hashchange restores the complete list.
    return location.hash === '#' + id && !document.getElementById('archive-filter').value &&
      rect.top >= document.querySelector('.site-head').getBoundingClientRect().bottom + 5 &&
      rect.bottom <= innerHeight && document.activeElement === target;
  }, { timeout: 5000 }, id);
}

async function checkLayout(page, label) {
  const issues = await page.evaluate(async () => {
    const root = document.documentElement;
    const problems = [];
    if (root.scrollWidth > root.clientWidth) problems.push('horizontal overflow');
    for (const el of document.querySelectorAll('.archive-filter *, .years a, .series a, #archive .list a')) {
      const box = el.getBoundingClientRect();
      if (box.left < -1 || box.right > root.clientWidth + 1) problems.push('clipped ' + el.outerHTML);
    }
    const field = document.getElementById('archive-filter');
    const placeholder = getComputedStyle(field, '::placeholder');
    if (placeholder.color !== getComputedStyle(document.querySelector('.archive-filter span')).color ||
      placeholder.opacity !== '1') problems.push('placeholder must use the status text colour');
    for (const v of (await axe.run(document.querySelector('#archive'))).violations) {
      problems.push([v.id, v.nodes[0].html, v.nodes[0].failureSummary]);
    }
    return problems;
  });
  assert.deepEqual(issues, [], label);
  if (shots) await page.screenshot({ path: join(shots, label + '.png') });
}

async function checkLoading(size, all, fail = false) {
  const gate = Promise.withResolvers();
  const page = await open(...size, 'light', { hold: gate.resolve });
  // CLS ignores the year headings below the viewport. Compare their document positions
  // on the first rendered frame and after the deferred script starts (or fails).
  await page.evaluateOnNewDocument(() => {
    window.positions = () => [...document.querySelectorAll('.years, #archive .year h3')].map(el =>
      el.getBoundingClientRect().top + scrollY);
    requestAnimationFrame(function measure() {
      if (document.querySelector('.site-foot')?.offsetWidth) window.first = window.positions();
      else requestAnimationFrame(measure);
    });
  });
  const loaded = page.goto(archive);
  const script = await Promise.race([gate.promise, loaded.then(() => assert.fail('missing archive-filter.js'))]);
  await page.waitForFunction(() => window.first && document.readyState === 'interactive');
  assert(await page.$eval(input, el => el.disabled && el.offsetHeight >= 44));
  if (fail) await script.respond({ status: 404 });
  else await script.continue();
  await loaded;
  const [before, after] = await page.evaluate(() => [window.first, window.positions()]);
  assert.deepEqual(after, before, 'archive moved as script settled');
  assert.equal(await page.$eval(input, el => el.disabled), fail);
  if (fail) assert.equal(await page.$eval(input, el => el.placeholder), 'Filter offline');
  await checkRows(page, all);
  await page.close();
  console.log('PASS 0px movement at', size, fail ? 'missing script' : 'delayed script');
}

try {
  const sizes = [[1440, 900, 16], [390, 844, 16], [320, 568, 32]];
  const plain = await open(...sizes[1], 'light', { js: false });
  await plain.goto(archive);
  assert(!await visible(plain, '.archive-filter'));
  const all = await plain.$$eval('#archive .list a', links => links.map(a => ({
    url: a.href, year: a.closest('.year').querySelector('h3').textContent,
    title: a.firstChild.textContent.trim(), date: a.querySelector('time').textContent,
  })));
  assert(all.length > 50);
  await checkRows(plain, all);
  await plain.tap('.years a[href="#year-2021"]');
  await checkAnchor(plain, 'year-2021');
  await plain.close();
  console.log('PASS no JavaScript, year navigation and', all.length, 'posts');
  for (const size of sizes) await checkLoading(size, all);
  await checkLoading(sizes[2], all, true);

  for (const scheme of ['light', 'dark']) for (const size of sizes) {
    const [width, , standard] = size;
    const label = scheme + '-' + width + '-' + standard;
    const page = await open(...size, scheme);
    await page.goto(archive);
    // Finish the page's own lazy images first: a project tile near Chromium's lazy distance
    // would otherwise load when filtering or print layout moves the page, and look like the filter's request (t1445).
    await page.$$eval('img[loading=lazy]', images => Promise.all(images.map(img => { img.loading = 'eager'; return img.decode(); })));
    await page.waitForNetworkIdle({ idleTime: 150 });
    const start = requests.length;
    await page.evaluate(axe.source);
    const check = async (q, expected) => {
      assert.equal(await page.$eval(input, el => el.value), q);
      assert.equal(await page.$eval('.archive-filter [role=status]', el => el.textContent),
        expected.length + ' of ' + all.length + ' posts');
      assert.equal(await visible(page, clear), !!q);
      assert.equal(await visible(page, link), !!q.trim());
      if (q.trim()) {
        const url = new URL('search.html', base);
        url.searchParams.set('q', q.trim());
        assert.equal(await page.$eval(link, el => el.href), url.href);
      }
      await checkRows(page, expected);
    };
    await check('', all);
    await checkLayout(page, label + '-start');
    const q = '  ＮＯＡＴＵＮ  dec ２０２６ ';
    await fill(page, q);
    const box = await page.$eval(input, el => el.getBoundingClientRect().toJSON());
    const found = all.filter(p => /noatun/i.test(p.title) && p.date.startsWith('Dec ') && p.year === '2026');
    assert(found.length > 0);
    await check(q, found);
    await checkLayout(page, label + '-filtered');
    assert(await page.$eval(clear, el => {
      const b = el.getBoundingClientRect();
      return b.height >= 44 && el === document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    }), label + ' Clear reachable');
    if (width === 1440) {
      await page.keyboard.press('Tab');
      assert(await page.$eval(clear, el => el.matches(':focus-visible')));
      await page.keyboard.press('Enter');
    } else await page.tap(clear);
    assert(await focused(page));
    await check('', all);
    const keys = '/123456r?';
    await page.keyboard.type(keys);
    assert.equal(page.url(), archive);
    assert(await focused(page));
    await check(keys, []);
    assert.deepEqual(await page.$eval(input, el => el.getBoundingClientRect().toJSON()), box, label + ' input shifted');
    assert(await page.$eval(link, el => {
      const b = el.getBoundingClientRect();
      return el === document.elementFromPoint(b.right - 2, b.bottom - 2);
    }), label + ' full text link clear of Top');
    await checkLayout(page, label + '-empty');
    await page.keyboard.press('Escape');
    assert(await focused(page));
    await check('', all);
    await fill(page, '2025');
    await check('2025', all.filter(p => p.year === '2025' || p.title.includes('2025')));
    await fill(page, 'Solana');
    const solana = all.filter(p => /solana/i.test(p.title));
    await check('Solana', solana);
    await page.emulateMediaType('print');
    assert(!await visible(page, '.archive-filter'));
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await checkRows(page, all);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await page.emulateMediaType('screen');
    await check('Solana', solana);
    assert.deepEqual(requests.slice(start), [], 'filtering must not load anything');
    await page.evaluate(() => { location.hash = 'year-2021'; });
    await checkAnchor(page, 'year-2021');
    await check('', all);
    await page.keyboard.press('Tab');
    assert(await page.$eval('#year-2021 + .list a', el => el === document.activeElement));
    await page.close();
    console.log('PASS', label, 'words, year, dates, counts, links, focus, shortcuts, print, no requests, axe');
  }
  assert(!requests.some(path => path.endsWith('/search-index.json')));
  const page = await open(...sizes[1], 'light');
  await page.goto(new URL('#year-2024', base).href);
  await checkAnchor(page, 'year-2024');
  await fill(page, 'solana');
  await page.click('.years a[href="#year-2024"]');
  await checkAnchor(page, 'year-2024');
  assert.equal(await page.$eval(input, el => el.value), '');
  const special = 'C++ & #? å';
  await fill(page, special);
  const dest = new URL('search.html', base);
  dest.searchParams.set('q', special);
  await Promise.all([page.waitForNavigation(), page.tap(link)]);
  assert.equal(page.url(), dest.href);
  await page.waitForFunction(() => /^\d+ posts?\b/.test(document.getElementById('search-status').textContent));
  assert.equal(await page.$eval('#search-query', el => el.value), special);
  assert.equal(await page.$('script[src*="archive-filter.js"]'), null);
  assert.equal(requests.filter(path => path.endsWith('/search-index.json')).length, 1);
  await page.close();
  console.log('PASS direct/repeated year, full text query round trip, index only on Search');

  const animated = await open(...sizes[0], 'dark');
  await animated.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  await animated.goto(archive);
  await fill(animated, 'Solana');
  await animated.evaluate(() => { location.hash = 'year-2021'; });
  await checkAnchor(animated, 'year-2021');
  await animated.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await checkAnchor(animated, 'year-2021');
  await checkRows(animated, all);
  await animated.emulateMediaType('print');
  assert(await animated.$$eval('#archive .year', years => years.every(el => {
    const style = getComputedStyle(el);
    return style.animationName === 'none' && style.opacity === '1';
  })), 'offscreen years must print even when screen animations are enabled');
  await animated.close();

  // Use a fresh view so a pending scroll after print emulation cannot change
  // the measured reading position when focus returns from a tab or a dialog.
  const reader = await open(...sizes[0], 'dark');
  await reader.goto(archive);
  await reader.focus(input);
  const position = await reader.$eval(input, el => {
    el.value = '20';
    el.dispatchEvent(new Event('input'));
    el.setSelectionRange(0, 1, 'backward');
    document.getElementById('year-2021').scrollIntoView({ behavior: 'instant' });
    if (el.getBoundingClientRect().bottom >= 0) throw new Error('filter still in view');
    return scrollY;
  });
  const other = await browser.newPage();
  await other.bringToFront();
  await reader.bringToFront();
  assert(await focused(reader));
  assert.equal(await reader.evaluate(() => scrollY), position, 'tab return');
  await other.close();
  assert.equal(requests.filter(path => path.endsWith('/search-index.json')).length, 1);
  // Only an explicit Quick jump now loads the index on home.
  await reader.keyboard.down('Control');
  await reader.keyboard.press('k');
  await reader.keyboard.up('Control');
  await reader.waitForSelector('dialog.quick-jump[open] [role=option]');
  await reader.keyboard.press('Escape');
  await reader.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert(await focused(reader));
  assert.equal(await reader.evaluate(() => scrollY), position, 'Quick jump return');
  assert.deepEqual(await reader.$eval(input, el => [el.value, el.selectionStart, el.selectionEnd, el.selectionDirection]),
    ['20', 0, 1, 'backward']);
  assert.deepEqual(errors, []);
  console.log('PASS animated year jump and reading position on tab and Quick jump return');
} finally {
  await browser.close();
}
