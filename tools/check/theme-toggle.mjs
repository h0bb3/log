// Browser checks for the Auto / Dark / Light theme switcher in .site-head.
//
//   node tools/check/theme-toggle.mjs [base-URL]
//   THEME_SCREENSHOT_DIR   optional directory for 390/1440/320@200% screenshots
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const require = createRequire(import.meta.url);
const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const shots = process.env.THEME_SCREENSHOT_DIR;
const axeSource = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
if (shots) await mkdir(shots, { recursive: true });

const BG_DARK = 'rgb(26, 27, 38)';
const BG_LIGHT = 'rgb(225, 226, 231)';
const THEME_DARK = '#16161e';
const THEME_LIGHT = '#e1e2e7';

const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--no-sandbox', '--disable-audio-output'],
});

async function setupPage(browser, { width = 1440, height = 900, scheme = 'dark', js = true } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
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
    return req.continue();
  });
  return { page, errors };
}

async function state(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const btn = document.querySelector('.theme-toggle');
    const csMeta = document.querySelector('meta[name="color-scheme"]')?.content;
    const tcMetas = [...document.querySelectorAll('meta[name="theme-color"]')].map(m => ({ media: m.media, content: m.content }));
    const visibleIcon = ['t-auto', 't-dark', 't-light'].filter(c => {
      const el = btn?.querySelector(`.${c}`);
      return el && getComputedStyle(el).display !== 'none';
    });
    const label = btn?.querySelector('.theme-label');
    const labelVisible = label ? getComputedStyle(label).display !== 'none' : false;
    const labelText = label ? getComputedStyle(label, '::after').content.replace(/^"|"$/g, '') : '';
    let stored = null;
    try { stored = localStorage.getItem('log-theme'); } catch {}
    return {
      theme: root.dataset.theme ?? null,
      ready: 'themeReady' in root.dataset,
      colorScheme: getComputedStyle(root).colorScheme,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      csMeta,
      tcMetas,
      btnVisible: btn ? getComputedStyle(btn).display !== 'none' && btn.getBoundingClientRect().width > 0 : false,
      ariaLabel: btn?.getAttribute('aria-label') || '',
      title: btn?.getAttribute('title') || '',
      visibleIcon,
      labelVisible,
      labelText,
      stored,
    };
  });
}

try {
  // 1. OS-aware 3-state cycle in both OS dark and OS light, plus zero layout shift on desktop.
  for (const osScheme of ['dark', 'light']) {
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: osScheme });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    const s0 = await state(page);
    assert.equal(s0.ready, true);
    assert.equal(s0.theme, null);
    assert.equal(s0.stored, null);
    assert.equal(s0.colorScheme, 'light dark');
    assert.equal(s0.bodyBg, osScheme === 'dark' ? BG_DARK : BG_LIGHT);
    assert.equal(s0.csMeta, 'light dark');
    assert.deepEqual(s0.visibleIcon, ['t-auto']);
    assert.equal(s0.labelVisible, true);
    assert.equal(s0.labelText, 'auto');
    assert.equal(s0.ariaLabel, osScheme === 'dark' ? 'Theme: auto (dark). Switch to light' : 'Theme: auto (light). Switch to dark');

    const measurePos = () => page.evaluate(() => {
      const ck = document.querySelector('.clock').getBoundingClientRect();
      const bt = document.querySelector('.theme-toggle').getBoundingClientRect();
      return { ckRight: ck.right, btLeft: bt.left, btWidth: bt.width };
    });
    const p0 = await measurePos();

    // Click 1: immediately switches to opposite of OS.
    const first = osScheme === 'dark' ? 'light' : 'dark';
    const second = osScheme;
    await page.click('.theme-toggle');
    const s1 = await state(page);
    assert.equal(s1.theme, first);
    assert.equal(s1.stored, first);
    assert.equal(s1.colorScheme, first);
    assert.equal(s1.bodyBg, first === 'dark' ? BG_DARK : BG_LIGHT);
    assert.equal(s1.csMeta, first);
    assert(s1.tcMetas.every(m => m.content === (first === 'dark' ? THEME_DARK : THEME_LIGHT)));
    assert.deepEqual(s1.visibleIcon, [`t-${first}`]);
    assert.equal(s1.labelText, first);
    assert.equal(s1.ariaLabel, `Theme: ${first}. Switch to ${second}`);
    const p1 = await measurePos();
    assert(Math.abs(p1.ckRight - p0.ckRight) < 0.5, `clock shifted on click 1: ${p0.ckRight} -> ${p1.ckRight}`);
    assert(Math.abs(p1.btWidth - p0.btWidth) < 0.5, `button width shifted on click 1: ${p0.btWidth} -> ${p1.btWidth}`);

    // Click 2: immediately switches to explicit OS-matching mode.
    await page.click('.theme-toggle');
    const s2 = await state(page);
    assert.equal(s2.theme, second);
    assert.equal(s2.stored, second);
    assert.equal(s2.colorScheme, second);
    assert.equal(s2.bodyBg, second === 'dark' ? BG_DARK : BG_LIGHT);
    assert.deepEqual(s2.visibleIcon, [`t-${second}`]);
    assert.equal(s2.labelText, second);
    assert.equal(s2.ariaLabel, `Theme: ${second}. Switch to auto`);
    const p2 = await measurePos();
    assert(Math.abs(p2.ckRight - p0.ckRight) < 0.5, `clock shifted on click 2: ${p0.ckRight} -> ${p2.ckRight}`);
    assert(Math.abs(p2.btWidth - p0.btWidth) < 0.5, `button width shifted on click 2: ${p0.btWidth} -> ${p2.btWidth}`);

    // Click 3: returns to auto.
    await page.click('.theme-toggle');
    const s3 = await state(page);
    assert.equal(s3.theme, null);
    assert.equal(s3.stored, null);
    assert.equal(s3.colorScheme, 'light dark');
    assert.equal(s3.csMeta, 'light dark');
    assert.equal(s3.tcMetas.find(m => m.media.includes('light')).content, THEME_LIGHT);
    assert.equal(s3.tcMetas.find(m => m.media.includes('dark')).content, THEME_DARK);
    assert.deepEqual(s3.visibleIcon, ['t-auto']);
    assert.equal(s3.labelText, 'auto');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS cycle: OS-aware Auto -> opposite -> same -> Auto with zero layout shift');

  // 2. Zero FOUC before body exists + persistence across reload and all 5 page layouts.
  for (const [osScheme, forced] of [['light', 'dark'], ['dark', 'light']]) {
    const { page, errors } = await setupPage(browser, { width: 390, height: 844, scheme: osScheme });
    await page.evaluateOnNewDocument(() => {
      window.__earlyTheme = null;
      const obs = new MutationObserver(() => {
        const t = document.documentElement?.dataset?.theme;
        if (t && !document.body && window.__earlyTheme === null) {
          window.__earlyTheme = t;
        }
      });
      obs.observe(document, { subtree: true, attributes: true, attributeFilter: ['data-theme'], childList: true });
    });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle2' });
    await page.click('.theme-toggle');
    assert.equal((await state(page)).theme, forced);

    for (const path of ['', '2025/09/15/plasma.html', 'search.html?q=noatun', 'tags.html', '404.html']) {
      await page.goto(new URL(path, base).href, { waitUntil: 'networkidle2' });
      const s = await state(page);
      const early = await page.evaluate(() => window.__earlyTheme);
      assert.equal(early, forced, `${path}: data-theme must be applied synchronously in <head> before <body>`);
      assert.equal(s.theme, forced, `${path}: persisted data-theme`);
      assert.equal(s.bodyBg, forced === 'dark' ? BG_DARK : BG_LIGHT, `${path}: computed bg`);
      assert.equal(s.labelVisible, false, `${path}: mobile hides text label`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS persistence & zero-FOUC: synchronous <head> apply across home, post, search, tags and 404');

  // 3. Live OS media-feature changes, cross-tab storage sync, corrupt & blocked localStorage.
  {
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'dark' });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle2' });
    assert.equal((await state(page)).bodyBg, BG_DARK);
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.waitForFunction(() => document.querySelector('.theme-toggle')?.getAttribute('aria-label') === 'Theme: auto (light). Switch to dark', { timeout: 2000 });
    const sAutoLight = await state(page);
    assert.equal(sAutoLight.bodyBg, BG_LIGHT);
    assert.equal(sAutoLight.ariaLabel, 'Theme: auto (light). Switch to dark');

    // Storage event from another tab.
    await page.evaluate(() => {
      localStorage.setItem('log-theme', 'dark');
      window.dispatchEvent(new StorageEvent('storage', { key: 'log-theme', newValue: 'dark' }));
    });
    assert.equal((await state(page)).theme, 'dark');
    assert.equal((await state(page)).bodyBg, BG_DARK);

    // Corrupt value falls back cleanly to auto on reload.
    await page.evaluate(() => localStorage.setItem('log-theme', 'sepia'));
    await page.reload({ waitUntil: 'networkidle2' });
    assert.equal((await state(page)).theme, null);
    assert.equal((await state(page)).bodyBg, BG_LIGHT);
    assert.deepEqual(errors, []);
    await page.close();
  }
  {
    // Blocked localStorage: still renders and toggles in memory without error.
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'light' });
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new Error('storage blocked'); } });
    });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    assert.equal((await state(page)).theme, null);
    await page.click('.theme-toggle');
    assert.equal((await state(page)).theme, 'dark');
    assert.equal((await state(page)).bodyBg, BG_DARK);
    // Persisted bfcache restore must keep in-memory theme when localStorage is blocked.
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    assert.equal((await state(page)).theme, 'dark');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS resilience: OS change, storage sync, corrupt value, blocked localStorage');

  // 4. Keyboard navigation & focus ring.
  {
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'dark' });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle2' });
    let reached = false;
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => document.activeElement?.matches('.theme-toggle'))) { reached = true; break; }
    }
    assert(reached, 'theme button reachable via Tab');
    const outline = await page.$eval('.theme-toggle', el => getComputedStyle(el).outlineStyle);
    assert.notEqual(outline, 'none', 'visible focus ring on theme button');
    await page.keyboard.press('Enter');
    assert.equal((await state(page)).theme, 'light');
    assert(await page.evaluate(() => document.activeElement?.matches('.theme-toggle')), 'focus stays on button after Enter');
    await page.keyboard.press('Space');
    assert.equal((await state(page)).theme, 'dark');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS keyboard: Tab focus ring, Enter and Space cycling');

  // 5. No-JS: button hidden, follows system seamlessly.
  for (const osScheme of ['dark', 'light']) {
    const { page, errors } = await setupPage(browser, { width: 390, height: 844, scheme: osScheme, js: false });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    const s = await state(page);
    assert.equal(s.ready, false);
    assert.equal(s.btnVisible, false, 'theme button hidden without JavaScript');
    assert.equal(s.bodyBg, osScheme === 'dark' ? BG_DARK : BG_LIGHT);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS no-JS: button hidden and OS color-scheme preserved');

  // 6. Print mode: button hidden and color-scheme forced light even when dark was selected.
  for (const path of ['', '2025/09/15/plasma.html']) {
    const { page, errors } = await setupPage(browser, { width: 1440, height: 900, scheme: 'dark' });
    await page.goto(new URL(path, base).href, { waitUntil: 'networkidle2' });
    await page.evaluate(() => localStorage.setItem('log-theme', 'dark'));
    await page.reload({ waitUntil: 'networkidle2' });
    assert.equal((await state(page)).theme, 'dark');
    await page.emulateMediaType('print');
    const pr = await page.evaluate(() => ({
      btnDisplay: getComputedStyle(document.querySelector('.theme-toggle')).display,
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
    }));
    assert.equal(pr.btnDisplay, 'none', `${path}: theme button hidden in print`);
    assert.equal(pr.colorScheme, path ? 'light only' : 'light', `${path}: print forces light color-scheme (got ${pr.colorScheme})`);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS print: button hidden and light color-scheme preserved');

  // 7. Forced-opposite axe-core & button contrast (>= 4.5:1) + visual review screenshots.
  const gate = new Set(['serious', 'critical']);
  for (const [osScheme, forced] of [['light', 'dark'], ['dark', 'light']]) {
    for (const [width, height] of [[390, 844], [1440, 900]]) {
      const { page, errors } = await setupPage(browser, { width, height, scheme: osScheme });
      await page.goto(base.href, { waitUntil: 'networkidle2' });
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: 'networkidle2' });
      await page.click('.theme-toggle');
      await page.mouse.move(0, 0);
      // On a busy machine the first frame of the colour transition can arrive after 280 ms.
      await page.waitForFunction(() => !document.querySelector('.theme-toggle').getAnimations().length);
      assert.equal((await state(page)).theme, forced);
      // Verify resting contrast of .theme-toggle against .site-head composited over body.
      const contrast = await page.evaluate(() => {
        const c = document.createElement('canvas'); c.width = c.height = 1;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        const sample = colors => {
          ctx.clearRect(0, 0, 1, 1);
          for (const v of colors) { ctx.fillStyle = v; ctx.fillRect(0, 0, 1, 1); }
          return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
        };
        const lum = ([r, g, b]) => { const l = x => { const s = x / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * l(r) + 0.7152 * l(g) + 0.0722 * l(b); };
        const fg = sample([getComputedStyle(document.querySelector('.theme-toggle')).color]);
        const bg = sample([getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('.site-head')).backgroundColor]);
        const la = lum(fg), lb = lum(bg);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
      });
      assert(contrast >= 4.5, `${forced} ${width}px: .theme-toggle contrast ${contrast.toFixed(2)} < 4.5`);
      await page.evaluate(axeSource);
      const res = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }));
      const bad = res.violations.filter(v => gate.has(v.impact) || v.id === 'heading-order');
      assert.deepEqual(bad.map(v => v.id), [], `axe violations on forced ${forced} at ${width}px`);
      if (shots) await page.screenshot({ path: join(shots, `home-${forced}-${width}.png`) });
      assert.deepEqual(errors, []);
      await page.close();
    }
  }
  if (shots) {
    const { page } = await setupPage(browser, { width: 320, height: 640, scheme: 'dark' });
    const client = await page.createCDPSession();
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle2' });
    await page.screenshot({ path: join(shots, 'home-auto-320-200pct.png') });
    await page.close();
  }
  console.log('PASS axe & contrast: forced dark and forced light >= 4.5:1 with 0 violations');
} finally {
  await browser.close();
}
