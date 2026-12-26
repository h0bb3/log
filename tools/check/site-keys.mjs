// Browser checks for site-wide keyboard shortcuts (/ for search, 1-6 for top nav)
// and nav link hover tooltips.
//
//   node tools/check/site-keys.mjs [base-URL]
//   SITE_KEYS_SCREENSHOT_DIR   optional directory for 390/1440 screenshots
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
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

async function setupPage(browser, { width = 1440, height = 900, scheme = 'dark', js = true } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
  // Navigating from a @view-transition HTML page to same-origin feed.xml (no CSS opt-in)
  // triggers Chromium's own ViewTransition opt-in abort rejection on the destination document.
  page.on('pageerror', err => {
    if (err.message.includes('ViewTransition opt-in disabled')) return;
    errors.push(`pageerror: ${err.message}`);
  });
  await page.setViewport({ width, height });
  await page.setJavaScriptEnabled(js);
  await page.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: scheme },
    { name: 'prefers-reduced-motion', value: 'reduce' },
  ]);
  await page.setRequestInterception(true);
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.hostname === 'api.github.com') return req.respond({ status: 200, contentType: 'application/json', body: '{"total_count":0,"incomplete_results":false,"items":[]}' });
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

try {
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
    // Typing digits and '/' inside #search-query must not trigger shortcuts.
    await page.keyboard.type('123456/');
    assert.equal(page.url(), new URL('search.html', base).href, 'typing 123456/ in search input stays on search.html');
    assert.equal(await page.$eval('#search-query', el => el.value), '123456/', 'typed characters reach input verbatim');
    // Reloading search.html must not re-steal focus (one-shot sessionStorage flag).
    await page.reload({ waitUntil: 'networkidle2' });
    assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'search-query', 'reload does not re-focus #search-query');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS / from home: opens search.html, focuses input once, silent while typing');

  // 3. '/' when already on /search.html focuses and selects query without typing '/';
  //    Swedish Shift+/ works, US Shift+/ (?) is ignored, and blocked sessionStorage still navigates.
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

    // Silent when focus is on <select> (#search-tag, #search-sort).
    for (const sel of ['#search-tag', '#search-sort']) {
      await page.focus(sel);
      for (const k of ['1', '2', '3', '4', '/']) await page.keyboard.press(k);
      assert.equal(page.url(), new URL('search.html?q=noatun', base).href, `shortcuts silent in ${sel}`);
      assert.equal(await page.evaluate(s => document.activeElement?.matches(s), sel), true, `focus stays in ${sel}`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  {
    // Swedish layout Shift+/ triggers search; US Shift+/ ('?') does not; blocked sessionStorage degrades cleanly.
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'dark' });
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('storage blocked'); } });
    });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true })));
    await new Promise(r => setTimeout(r, 100));
    assert.equal(page.url(), base.href, 'US Shift+/ (?) does not navigate');
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle2' }),
      page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', shiftKey: true, bubbles: true, cancelable: true }))),
    ]);
    assert.equal(page.url(), new URL('search.html', base).href, 'Swedish Shift+/ navigates even with blocked sessionStorage');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS / on search.html, select guards, Swedish Shift+/ and blocked sessionStorage');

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
      { key: '!', shiftKey: true },
    ]) {
      await page.evaluate(o => document.dispatchEvent(new KeyboardEvent('keydown', { ...o, bubbles: true, cancelable: true })), init);
    }
    await new Promise(r => setTimeout(r, 100));
    assert.equal(page.url(), base.href, 'modified/repeat/composing/shifted-symbol keys do nothing');

    // Home: 1 -> #projects, 2 -> #archive (and visible below sticky header).
    await page.keyboard.press('1');
    assert.equal(new URL(page.url()).hash, '#projects', '1 jumps to #projects on home');
    await page.keyboard.press('2');
    assert.equal(new URL(page.url()).hash, '#archive', '2 jumps to #archive on home');

    // Editable textarea and contenteditable suppress shortcuts.
    const stayed = await page.evaluate(() => {
      const ta = document.createElement('textarea');
      const ce = document.createElement('div');
      ce.contentEditable = 'true';
      document.body.append(ta, ce);
      ta.focus();
      const e1 = new KeyboardEvent('keydown', { key: '3', bubbles: true, cancelable: true });
      ta.dispatchEvent(e1);
      const e2 = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
      ta.dispatchEvent(e2);
      ce.focus();
      const e3 = new KeyboardEvent('keydown', { key: '3', bubbles: true, cancelable: true });
      ce.dispatchEvent(e3);
      const e4 = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
      ce.dispatchEvent(e4);
      ta.remove(); ce.remove();
      return !e1.defaultPrevented && !e2.defaultPrevented && !e3.defaultPrevented && !e4.defaultPrevented;
    });
    assert.equal(stayed, true, 'shortcuts silent in textarea and contenteditable');

    // Article -> 1, 2, 3, 4, 5, 6 and AZERTY Shift+1.
    const postURL = new URL('2026/12/10/one-engine-four-worlds.html', base).href;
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
        assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'search-query', 'key 4 does not steal focus unlike /');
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
    for (const k of ['1', '2', '3', '4', '5', '6', '/']) await page.keyboard.press(k);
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
    const postURL = new URL('2026/12/10/one-engine-four-worlds.html', base).href;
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
    for (const k of ['2', '3', '4', '5', '6', '/']) await page.keyboard.press(k);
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
} finally {
  await browser.close();
}
