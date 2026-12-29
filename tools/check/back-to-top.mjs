// Browser checks for the progressive Back to top button.
//
//   node tools/check/back-to-top.mjs [base-URL]
//   BACK_TO_TOP_SCREENSHOT_DIR   optional directory for 390/1440/320 screenshots
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import axe from 'axe-core';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const homeURL = base.href;
const tagsURL = new URL('tags.html', base).href;
const plasmaURL = new URL('2025/09/15/plasma.html', base).href;
const worldsURL = new URL('2026/12/10/one-engine-four-worlds.html', base).href;
const notFoundURL = new URL('404.html', base).href;
const shots = process.env.BACK_TO_TOP_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--no-sandbox', '--disable-audio-output'],
});

async function setupPage({ width = 1440, height = 900, scheme = 'dark', reduced = true, js = true, touch = false } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
  await page.setViewport({ width, height, hasTouch: touch, isMobile: touch });
  await page.setJavaScriptEnabled(js);
  await page.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: scheme },
    { name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' },
  ]);
  await page.setRequestInterception(true);
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.hostname === 'api.github.com') {
      return req.respond({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: '{"total_count":0,"incomplete_results":false,"items":[]}',
      });
    }
    if (url.hostname === 'gc.zgo.at') return req.respond({ status: 200, contentType: 'text/javascript', body: '' });
    return req.continue();
  });
  return { page, errors };
}

async function buttonState(page) {
  return page.evaluate(() => {
    const btn = document.querySelector('.back-to-top');
    if (!btn) return null;
    const style = getComputedStyle(btn);
    const rect = btn.getBoundingClientRect();
    return {
      hidden: btn.hidden,
      display: style.display,
      visible: !btn.hidden && style.display !== 'none' && rect.width > 0 && rect.height > 0,
      ariaLabel: btn.getAttribute('aria-label'),
      title: btn.getAttribute('title'),
      text: btn.textContent.trim(),
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      scrollY: window.scrollY,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
}

async function scrollToInstant(page, y) {
  await page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

function rectsOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

try {
  // 1. Visibility thresholds, short page, and return-to-top hiding on home, article, tags and 404.
  for (const [name, url] of [['home', homeURL], ['article', plasmaURL], ['tags', tagsURL]]) {
    const { page, errors } = await setupPage({ width: 1440, height: 900, scheme: 'dark', reduced: true });
    await page.goto(url, { waitUntil: 'networkidle2' });
    const atTop = await buttonState(page);
    assert(atTop, `${name}: .back-to-top exists`);
    assert.equal(atTop.ariaLabel, 'Back to top', `${name}: aria-label`);
    assert.equal(atTop.title, 'Back to top', `${name}: title`);
    assert.equal(atTop.text, 'Top', `${name}: visible text`);
    assert.equal(atTop.hidden, true, `${name}: hidden at top`);
    assert.equal(atTop.visible, false, `${name}: not visible at top`);

    // Still hidden just at threshold (1.2 * innerHeight).
    await scrollToInstant(page, Math.floor(900 * 1.2));
    const atThreshold = await buttonState(page);
    assert.equal(atThreshold.hidden, true, `${name}: still hidden at exact 1.2 * innerHeight`);

    // Visible past threshold.
    await scrollToInstant(page, Math.ceil(900 * 1.2) + 120);
    const below = await buttonState(page);
    assert.equal(below.hidden, false, `${name}: visible past 1.2 * innerHeight`);
    assert.equal(below.visible, true, `${name}: rendered past threshold`);
    assert.equal(below.overflowX, false, `${name}: no horizontal overflow`);
    assert(below.rect.left >= 0 && below.rect.right <= below.innerWidth && below.rect.top >= 0 && below.rect.bottom <= below.innerHeight,
      `${name}: button within viewport`);

    // Scrolling back near top hides it immediately.
    await scrollToInstant(page, 200);
    const backUp = await buttonState(page);
    assert.equal(backUp.hidden, true, `${name}: hidden again near top`);
    assert.equal(backUp.visible, false, `${name}: not visible near top`);

    assert.deepEqual(errors, [], name);
    await page.close();
  }
  {
    // Short page (404): never crosses 1.2 * innerHeight, so stays hidden even at bottom.
    const { page, errors } = await setupPage({ width: 1440, height: 900, scheme: 'dark', reduced: true });
    await page.goto(notFoundURL, { waitUntil: 'networkidle2' });
    await scrollToInstant(page, 99999);
    const state = await buttonState(page);
    assert.equal(state.hidden, true, '404: stays hidden on short page');
    assert.deepEqual(errors, [], '404');
    await page.close();
  }
  console.log('PASS visibility: hidden at top and on short 404, shown past 1.2× viewport, hides near top');

  // 2. Click/Enter scroll behavior (smooth vs reduced-motion instant), focus to #main, history intact.
  for (const reduced of [false, true]) {
    const { page, errors } = await setupPage({ width: 1440, height: 900, scheme: 'dark', reduced });
    await page.goto(plasmaURL, { waitUntil: 'networkidle2' });
    await page.evaluate(() => {
      window.__scrollCalls = [];
      const orig = window.scrollTo.bind(window);
      window.scrollTo = (...args) => {
        window.__scrollCalls.push(args);
        return orig(...args);
      };
    });
    const beforeHistory = await page.evaluate(() => ({ len: history.length, href: location.href, hash: location.hash }));
    await scrollToInstant(page, 2200);
    await page.evaluate(() => { window.__scrollCalls = []; });

    // Activate via keyboard Enter.
    await page.focus('.back-to-top');
    const focusInfo = await page.evaluate(() => {
      const btn = document.querySelector('.back-to-top');
      const cs = getComputedStyle(btn);
      const r = btn.getBoundingClientRect();
      return {
        focused: document.activeElement === btn,
        outlineStyle: cs.outlineStyle,
        outlineWidth: parseFloat(cs.outlineWidth),
        inView: r.left >= 5 && r.right <= innerWidth - 5 && r.top >= 5 && r.bottom <= innerHeight - 5,
      };
    });
    assert.equal(focusInfo.focused, true, `reduced=${reduced}: button focusable`);
    assert.notEqual(focusInfo.outlineStyle, 'none', `reduced=${reduced}: visible focus outline`);
    assert(focusInfo.outlineWidth >= 2, `reduced=${reduced}: focus outline >= 2px`);
    assert.equal(focusInfo.inView, true, `reduced=${reduced}: focus ring stays clear of viewport edges`);

    await page.keyboard.press('Enter');
    if (reduced) {
      // Instant scroll completes immediately and hides button right away.
      const immediate = await page.evaluate(() => ({
        y: window.scrollY,
        activeId: document.activeElement?.id,
        hidden: document.querySelector('.back-to-top').hidden,
      }));
      assert.equal(immediate.y, 0, 'reduced motion: scrollY === 0 immediately');
      assert.equal(immediate.activeId, 'main', 'reduced motion: focus moves to #main');
      assert.equal(immediate.hidden, true, 'reduced motion: button hides immediately');
    } else {
      await page.waitForFunction(() => window.scrollY === 0 && document.querySelector('.back-to-top').hidden, { timeout: 8000 });
    }

    const after = await page.evaluate(() => ({
      y: window.scrollY,
      activeId: document.activeElement?.id,
      hidden: document.querySelector('.back-to-top').hidden,
      calls: window.__scrollCalls,
      len: history.length,
      href: location.href,
      hash: location.hash,
    }));
    assert.equal(after.y, 0, `reduced=${reduced}: reached scrollY === 0`);
    assert.equal(after.activeId, 'main', `reduced=${reduced}: focus on #main`);
    assert.equal(after.hidden, true, `reduced=${reduced}: hidden at top`);
    assert.equal(after.len, beforeHistory.len, `reduced=${reduced}: history length unchanged`);
    assert.equal(after.href, beforeHistory.href, `reduced=${reduced}: URL unchanged`);
    assert.equal(after.hash, beforeHistory.hash, `reduced=${reduced}: hash unchanged`);
    assert(after.calls.length >= 1, `reduced=${reduced}: window.scrollTo invoked`);
    assert.deepEqual(after.calls[0][0], { top: 0, behavior: reduced ? 'instant' : 'smooth' },
      `reduced=${reduced}: expected behavior ${reduced ? 'instant' : 'smooth'}`);

    // Pressing Tab from #main enters content inside <main> and clears the temporary tabindex.
    await page.keyboard.press('Tab');
    const afterTab = await page.evaluate(() => ({
      inMain: document.getElementById('main').contains(document.activeElement),
      tabindex: document.getElementById('main').getAttribute('tabindex'),
    }));
    assert.equal(afterTab.inMain, true, `reduced=${reduced}: Tab from #main lands inside main content`);
    assert.equal(afterTab.tabindex, null, `reduced=${reduced}: temporary tabindex cleared on blur`);

    // Also verify mouse click works after scrolling down again.
    await scrollToInstant(page, 2200);
    await page.click('.back-to-top');
    await page.waitForFunction(() => window.scrollY === 0 && document.querySelector('.back-to-top').hidden, { timeout: 8000 });
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'main', `reduced=${reduced}: click moves focus to #main`);

    assert.deepEqual(errors, [], `reduced=${reduced}`);
    await page.close();
  }
  console.log('PASS activation: smooth & reduced-motion instant scroll, #main focus, Tab order, history intact');

  // 3. Hidden while modal <dialog open> is open (shortcuts dialog, image viewer, dynamic dialog).
  {
    const { page, errors } = await setupPage({ width: 1440, height: 900, scheme: 'dark', reduced: true });
    await page.goto(worldsURL, { waitUntil: 'networkidle2' });
    await scrollToInstant(page, 2200);
    assert.equal((await buttonState(page)).visible, true, 'visible before opening shortcuts dialog');

    // Shortcuts modal via '?' while Top has focus: hidden via CSS while open,
    // and focus returns synchronously to Top on Escape (Opus review t1259).
    await page.focus('.back-to-top');
    assert.equal(await page.evaluate(() => document.activeElement?.matches('.back-to-top')), true, 'Top focused before ?');
    await page.keyboard.press('?');
    await page.waitForSelector('dialog.shortcuts[open]');
    const duringShortcuts = await buttonState(page);
    assert.equal(duringShortcuts.visible, false, 'not visible while shortcuts dialog is open');
    assert.equal(duringShortcuts.display, 'none', 'display:none while shortcuts dialog is open');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog.shortcuts[open]'));
    assert.equal((await buttonState(page)).visible, true, 'visible again after closing shortcuts dialog');
    assert.equal(await page.evaluate(() => document.activeElement?.matches('.back-to-top')), true, 'focus returns to Top after Escape');

    // Image viewer modal via clicking an article image.
    const opener = await page.waitForSelector('img.post-image-open');
    await opener.evaluate(el => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    // Ensure we are past threshold before opening viewer.
    const yBefore = await page.evaluate(() => window.scrollY);
    if (yBefore <= 900 * 1.2) await scrollToInstant(page, 2200);
    assert.equal((await buttonState(page)).visible, true, 'visible before opening image viewer');
    await opener.click();
    await page.waitForSelector('dialog.post-image-viewer[open]');
    const duringViewer = await buttonState(page);
    assert.equal(duringViewer.visible, false, 'not visible while image viewer dialog is open');
    assert.equal(duringViewer.display, 'none', 'display:none while image viewer dialog is open');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog.post-image-viewer[open]'));
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const afterViewer = await buttonState(page);
    assert.equal(afterViewer.visible, afterViewer.scrollY > 900 * 1.2, 'visibility matches scroll after closing viewer');

    // Dynamic <dialog open> inserted directly into DOM.
    await scrollToInstant(page, 2200);
    assert.equal((await buttonState(page)).visible, true, 'visible before dynamic dialog');
    await page.evaluate(() => {
      const d = document.createElement('dialog');
      d.id = 'test-dyn-dialog';
      d.setAttribute('open', '');
      d.textContent = 'Dialog';
      document.body.append(d);
    });
    const duringDynamic = await buttonState(page);
    assert.equal(duringDynamic.visible, false, 'not visible when dynamic <dialog open> is added');
    assert.equal(duringDynamic.display, 'none', 'display:none when dynamic <dialog open> is added');
    await page.evaluate(() => document.getElementById('test-dyn-dialog').remove());
    assert.equal((await buttonState(page)).visible, true, 'visible again when dynamic dialog is removed');

    assert.deepEqual(errors, [], 'dialogs');
    await page.close();
  }
  console.log('PASS dialogs: hidden during shortcuts modal, image viewer modal and dynamic <dialog open>');

  // 4. Contrast (light & dark, default / hover / active / icon / border), axe-core,
  //    non-collision (TOC, wide images, footer at bottom), touch target >= 44px,
  //    320px at 200% text, and screenshots.
  const matrix = [
    { label: 'article', url: plasmaURL, width: 1440, height: 900, percent: 100, touch: false },
    { label: 'article', url: plasmaURL, width: 390, height: 844, percent: 100, touch: true },
    { label: 'article', url: plasmaURL, width: 320, height: 568, percent: 200, touch: true },
    { label: 'home', url: homeURL, width: 1440, height: 900, percent: 100, touch: false },
    { label: 'home', url: homeURL, width: 390, height: 844, percent: 100, touch: true },
    { label: 'home', url: homeURL, width: 320, height: 568, percent: 200, touch: true },
    { label: 'tags', url: tagsURL, width: 390, height: 844, percent: 100, touch: true },
    { label: 'tags', url: tagsURL, width: 1440, height: 900, percent: 100, touch: false },
  ];

  for (const scheme of ['light', 'dark']) {
    for (const view of matrix) {
      const run = `${view.label}-${scheme}-${view.width}${view.percent === 200 ? '-200pct' : ''}`;
      const { page, errors } = await setupPage({
        width: view.width,
        height: view.height,
        scheme,
        reduced: true,
        touch: view.touch,
      });
      if (view.percent !== 100) {
        const client = await page.createCDPSession();
        await client.send('Page.setFontSizes', {
          fontSizes: { standard: 16 * view.percent / 100, fixed: Math.round(13 * view.percent / 100) },
        });
      }
      await page.goto(view.url, { waitUntil: 'networkidle2' });
      const midScroll = Math.ceil(view.height * 1.2) + 300;
      // Up to 54rem wide it lies over the text and waits for the reader to turn back up (reading-path.mjs).
      await scrollToInstant(page, midScroll + 80);
      await scrollToInstant(page, midScroll);

      const state = await buttonState(page);
      assert.equal(state.visible, true, `${run}: visible after scroll`);
      assert.equal(state.overflowX, false, `${run}: no horizontal overflow`);
      assert(state.rect.left >= 0 && state.rect.right <= state.innerWidth && state.rect.top >= 0 && state.rect.bottom <= state.innerHeight,
        `${run}: button fully inside viewport`);
      if (view.touch) {
        assert(state.rect.width >= 44 && state.rect.height >= 44,
          `${run}: coarse-pointer target >= 44x44 (got ${state.rect.width.toFixed(1)}x${state.rect.height.toFixed(1)})`);
      }

      // Check desktop TOC non-collision on wide articles.
      if (view.label === 'article' && view.width >= 1400 && view.percent === 100) {
        const tocRect = await page.$eval('.post-toc', el => {
          const r = el.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        });
        assert.equal(rectsOverlap(state.rect, tocRect), false, `${run}: button does not collide with desktop TOC`);
      }

      // Run axe-core on the button (and check exact contrast ratios for text, icon and border).
      await page.evaluate(axe.source);
      const a11y = await page.evaluate(async () => {
        const btn = document.querySelector('.back-to-top');
        const svg = btn.querySelector('svg');
        const { violations } = await window.axe.run(btn);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const parseRgb = value => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = value;
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
          return { rgb: [r, g, b], a };
        };
        const lum = ([r, g, b]) => {
          const lin = c => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
          return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        };
        const ratio = (a, b) => {
          const la = lum(a), lb = lum(b);
          return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
        };
        const cs = getComputedStyle(btn);
        const bg = parseRgb(cs.backgroundColor);
        const fg = parseRgb(cs.color);
        const svgColor = parseRgb(getComputedStyle(svg).color);
        const border = parseRgb(cs.borderTopColor);
        const pageBg = parseRgb(getComputedStyle(document.body).backgroundColor);
        return {
          violations: violations.map(v => `${v.id} (${v.impact})`),
          bgAlpha: bg.a,
          textContrast: ratio(fg.rgb, bg.rgb),
          iconContrast: ratio(svgColor.rgb, bg.rgb),
          borderContrast: ratio(border.rgb, pageBg.rgb),
        };
      });
      assert.deepEqual(a11y.violations, [], `${run}: axe violations on button`);
      assert.equal(a11y.bgAlpha, 255, `${run}: opaque button background`);
      assert(a11y.textContrast >= 4.5, `${run}: text contrast ${a11y.textContrast.toFixed(2)} < 4.5`);
      assert(a11y.iconContrast >= 4.5, `${run}: icon contrast ${a11y.iconContrast.toFixed(2)} < 4.5`);
      assert(a11y.borderContrast >= 3.0, `${run}: border contrast ${a11y.borderContrast.toFixed(2)} < 3.0`);

      // Check hover & active state contrast on desktop mouse viewport.
      if (!view.touch && view.label === 'article') {
        await page.hover('.back-to-top');
        const hover = await page.evaluate(() => {
          const btn = document.querySelector('.back-to-top');
          const svg = btn.querySelector('svg');
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          const parseRgb = v => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = v; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data]; };
          const lum = ([r, g, b]) => { const lin = c => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
          const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
          const cs = getComputedStyle(btn);
          const bg = parseRgb(cs.backgroundColor);
          return {
            text: ratio(parseRgb(cs.color), bg),
            icon: ratio(parseRgb(getComputedStyle(svg).color), bg),
          };
        });
        assert(hover.text >= 4.5, `${run}: hover text contrast ${hover.text.toFixed(2)} < 4.5`);
        assert(hover.icon >= 4.5, `${run}: hover icon contrast ${hover.icon.toFixed(2)} < 4.5`);
        // Move mouse away before screenshot so default state is captured cleanly.
        await page.mouse.move(10, 10);
      }

      if (shots) await page.screenshot({ path: join(shots, `${run}.png`) });

      // Scroll to very bottom (re-scrolling once lazy sections such as comments settle):
      // button must NOT overlap footer text, links or Shortcuts button.
      for (let i = 0; i < 3; i++) {
        await scrollToInstant(page, 999999);
        await new Promise(r => setTimeout(r, 80));
      }
      await scrollToInstant(page, 999999);
      const bottomCheck = await page.evaluate(() => {
        const btn = document.querySelector('.back-to-top');
        const bRect = btn.getBoundingClientRect();
        const items = [...document.querySelectorAll('.site-foot p, .site-foot a, .site-foot .shortcuts-link button')]
          .filter(el => el.offsetWidth > 0);
        const collisions = [];
        for (const el of items) {
          const r = el.getBoundingClientRect();
          if (bRect.left < r.right && bRect.right > r.left && bRect.top < r.bottom && bRect.bottom > r.top) {
            collisions.push(el.tagName + ':' + el.textContent.trim().slice(0, 30));
          }
        }
        return { visible: !btn.hidden && bRect.width > 0, collisions };
      });
      assert.equal(bottomCheck.visible, true, `${run}: visible at page bottom`);
      assert.deepEqual(bottomCheck.collisions, [], `${run}: button overlaps footer at bottom`);
      if (shots && view.label === 'home' && view.width !== 1440) {
        await page.screenshot({ path: join(shots, `${run}-bottom.png`) });
      }

      // Print media hides the button completely even when scrolled down.
      await page.emulateMediaType('print');
      const inPrint = await buttonState(page);
      assert.equal(inPrint.display, 'none', `${run}: display:none in print`);
      assert.equal(inPrint.rect.width, 0, `${run}: zero width in print`);
      await page.emulateMediaType('screen');

      assert.deepEqual(errors, [], run);
      await page.close();
    }
  }
  console.log('PASS layout, contrast, axe, touch targets, 320px/200%, footer clearance and print (light & dark)');

  // 5. No-JS: no dead button anywhere (top or scrolled down).
  for (const [name, url] of [['home', homeURL], ['article', plasmaURL], ['tags', tagsURL]]) {
    const { page, errors } = await setupPage({ width: 390, height: 844, scheme: 'dark', js: false });
    await page.goto(url, { waitUntil: 'networkidle2' });
    for (const y of [0, 3000]) {
      await page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y);
      const state = await buttonState(page);
      assert.equal(state.hidden, true, `no-JS ${name} y=${y}: hidden attribute stays set`);
      assert.equal(state.display, 'none', `no-JS ${name} y=${y}: display:none`);
      assert.equal(state.rect.width, 0, `no-JS ${name} y=${y}: zero width`);
    }
    assert.deepEqual(errors, [], `no-JS ${name}`);
    await page.close();
  }
  console.log('PASS no-JS: no dead button on home, article or tags');
} finally {
  await browser.close();
}
