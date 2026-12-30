// Article Copy link button in .post-head .meta (t1284).
//
//   node tools/check/post-copy-link.mjs [base-URL]
//   COPY_LINK_SCREENSHOT_DIR  saves 390/1440 px and 320 px / 200% text views (light & dark)
//
// Checks clean URL copying (stripping #hash and ?query), zero layout shift in
// .meta during "Copied ✓", screen-reader role=status receipt and reset, touch
// target & no stuck hover colour, keyboard Tab/Enter/Space focus, denied/absent
// clipboard manual fallback + Escape + coordination with section "#" fields,
// headingless and series articles, 320 px at 200% text, axe + WCAG contrast in
// light/dark, no-JS, @media print, and absence on non-article pages.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const require = createRequire(import.meta.url);
const axeSource = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const plasma = new URL('2025/09/15/plasma.html', base).href;
const series = new URL('2026/07/21/the-deep-end.html', base).href;
const noHeadings = new URL('2024/07/31/python-and-solana.html', base).href;
const shots = process.env.COPY_LINK_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--no-sandbox', '--disable-audio-output'],
});
await browser.defaultBrowserContext().overridePermissions(base.origin, ['clipboard-read', 'clipboard-sanitized-write']);

let passed = 0;
const pass = name => { passed++; console.log(`PASS ${name}`); };

async function open(url, { width = 1440, height = 900, touch = false, js = true, scheme = 'light', clipboard = 'real', post = true, textPercent = 100 } = {}) {
  const page = await browser.newPage();
  const errors = [], scripts = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !/api\.github\.com|Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  await page.setViewport({ width, height, hasTouch: touch, isMobile: touch });
  if (textPercent !== 100) {
    const client = await page.createCDPSession();
    await client.send('Page.setFontSizes', { fontSizes: { standard: 16 * textPercent / 100, fixed: Math.round(13 * textPercent / 100) } });
  }
  await page.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: scheme },
    { name: 'prefers-reduced-motion', value: 'reduce' },
  ]);
  await page.setJavaScriptEnabled(js);
  await page.evaluateOnNewDocument(mode => {
    if (mode === 'absent') Object.defineProperty(navigator, 'clipboard', { value: undefined });
    if (mode === 'denied') Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } });
  }, clipboard);
  await page.setRequestInterception(true);
  page.on('request', request => {
    const u = request.url();
    if (u.includes('post-anchors.js')) scripts.push(u);
    if (u.startsWith('https://api.github.com/')) return request.respond({ status: 200, contentType: 'application/json', body: '{"total_count":0,"incomplete_results":false,"items":[]}' });
    if (u.startsWith('https://gc.zgo.at/')) return request.respond({ status: 200, contentType: 'text/javascript', body: '' });
    request.continue();
  });
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
  if (js && post) await page.waitForSelector('.post-copy-link:not(:disabled)', { timeout: 10000 });
  return { page, errors, scripts };
}

const metaBoxes = page => page.evaluate(() => {
  const pick = sel => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };
  return {
    time: pick('.post-head .meta time'),
    readTime: pick('.post-head .meta .read-time'),
    series: pick('.post-head .meta .series-pos'),
    copyBtn: pick('.post-copy-link'),
    h1: pick('.post-head h1'),
  };
});

const assertSameBoxes = (before, after, ctx) => {
  for (const key of Object.keys(before)) {
    if (!before[key]) continue;
    assert(after[key], `${ctx}: missing ${key}`);
    for (const prop of ['x', 'y', 'w', 'h']) {
      assert(Math.abs(before[key][prop] - after[key][prop]) < 0.5,
        `${ctx}: ${key}.${prop} shifted (${before[key][prop]} -> ${after[key][prop]})`);
    }
  }
};

const buttonContrast = (page, spanSelector) => page.evaluate(sel => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const parseRgb = value => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    if (a !== 255) throw new Error(`unexpected alpha (${a}) for ${value}`);
    return [r, g, b];
  };
  const lum = ([r, g, b]) => {
    const lin = c => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
  const btn = document.querySelector('.post-copy-link');
  const text = btn.querySelector(sel);
  return ratio(parseRgb(getComputedStyle(text).color), parseRgb(getComputedStyle(btn).backgroundColor));
}, spanSelector);

try {
  // 1. No JavaScript: no dead button or fallback field on any article type. The button is in the page (t1509) and not shown.
  for (const [label, url] of [['long', plasma], ['series', series], ['no-headings', noHeadings]]) {
    const { page, errors } = await open(url, { js: false });
    assert.equal(await page.$$eval('.post-copy, .post-copy-link, .post-copy-manual', xs => xs.filter(x => x.getClientRects().length).length), 0, `no-JS ${label}`);
    assert.equal(await page.$eval('.post-copy-link', button => button.disabled), true, `no-JS ${label}: the hidden button is not disabled`);
    assert.deepEqual(errors, []);
    await page.close();
  }
  pass('no JavaScript: no copy button or fallback field');

  // 2. Article without h2/h3 headings still gets the Copy link button and copies cleanly.
  {
    const { page, errors } = await open(noHeadings + '?src=feed#old-frag', { width: 1440 });
    assert.equal(await page.$$eval('.post-heading', xs => xs.length), 0, 'headingless post has no section wrappers');
    await page.click('.post-copy-link');
    await page.waitForFunction(() => document.querySelector('.post-copy-status')?.textContent === 'Link copied', { timeout: 5000 });
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), noHeadings, 'headingless article copies clean URL');
    assert.deepEqual(errors, []);
    await page.close();
    pass('headingless article: Copy link works without h2/h3 headings');
  }

  // 3. 390 px (touch) & 1440 px (desktop) × light & dark on regular + series articles.
  for (const [name, url] of [['plasma', plasma], ['series', series]]) {
    for (const width of [390, 1440]) {
      for (const scheme of ['light', 'dark']) {
        const touch = width < 500;
        const run = `${name}-${width}-${scheme}`;
        const dirtyUrl = `${url}?utm_source=test&ref=1#some-section`;
        const { page, errors } = await open(dirtyUrl, { width, touch, scheme });
        await page.evaluate(axeSource);

        // Placement and semantics.
        const info = await page.evaluate(() => {
          const meta = document.querySelector('.post-head .meta');
          const copy = meta.querySelector('.post-copy');
          const sep = copy.firstElementChild;
          const btn = copy.querySelector('.post-copy-link');
          const status = copy.querySelector('.post-copy-status');
          const textRect = el => {
            const node = [...el.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
            const r = document.createRange();
            r.selectNodeContents(node);
            return r.getBoundingClientRect();
          };
          const sepRect = textRect(sep);
          const labelRect = textRect(btn.querySelector('.post-copy-label'));
          const doneRect = textRect(btn.querySelector('.post-copy-done'));
          return {
            isLastChild: meta.lastElementChild === copy,
            tag: btn.tagName,
            type: btn.type,
            ariaLabel: btn.getAttribute('aria-label'),
            labelText: btn.querySelector('.post-copy-label')?.textContent.trim(),
            doneText: btn.querySelector('.post-copy-done')?.textContent.trim(),
            statusRole: status.getAttribute('role'),
            statusText: status.textContent,
            manualCount: document.querySelectorAll('.post-copy-manual').length,
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            btnRect: btn.getBoundingClientRect().toJSON(),
            labelDy: Math.abs(labelRect.bottom - sepRect.bottom),
            doneDy: Math.abs(doneRect.bottom - sepRect.bottom),
            vw: document.documentElement.clientWidth,
          };
        });
        assert(info.isLastChild, `${run}: .post-copy is last item in .meta`);
        assert.equal(info.tag, 'BUTTON');
        assert.equal(info.type, 'button');
        assert.equal(info.ariaLabel, 'Copy link');
        assert.equal(info.labelText, 'Copy link');
        assert.equal(info.doneText, 'Copied ✓');
        assert.equal(info.statusRole, 'status');
        assert.equal(info.statusText, '');
        assert.equal(info.manualCount, 0, `${run}: fallback field absent before needed`);
        assert(!info.overflow, `${run}: no horizontal overflow`);
        assert(info.btnRect.left >= 0 && info.btnRect.right <= info.vw + 0.5, `${run}: button within viewport`);
        assert(info.labelDy <= 1 && info.doneDy <= 1, `${run}: button text aligns with .meta baseline (labelDy=${info.labelDy.toFixed(2)}, doneDy=${info.doneDy.toFixed(2)})`);

        // Rest contrast (axe + explicit WCAG ratio).
        const axeRest = await page.evaluate(() => axe.run(document.querySelector('.post-head'), { runOnly: ['color-contrast', 'button-name'] }));
        assert.deepEqual(axeRest.violations.map(v => v.id), [], `${run}: rest axe ${JSON.stringify(axeRest.violations)}`);
        const restCr = await buttonContrast(page, '.post-copy-label');
        assert(restCr >= 4.5, `${run}: rest contrast ${restCr.toFixed(2)}:1 < 4.5:1`);

        if (touch) {
          const target = await page.evaluate(() => {
            const btn = document.querySelector('.post-copy-link');
            const r = btn.getBoundingClientRect();
            const after = getComputedStyle(btn, '::after');
            const hitCenter = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return {
              pos: after.position,
              w: parseFloat(after.width),
              h: parseFloat(after.height),
              hitSelf: hitCenter === btn || btn.contains(hitCenter),
            };
          });
          assert(target.pos === 'absolute' && target.w >= 44 && target.h >= 44, `${run}: 44px touch target ${JSON.stringify(target)}`);
          assert(target.hitSelf, `${run}: center hit reaches button`);
        }

        if (shots && name === 'plasma') {
          await page.screenshot({ path: join(shots, `before-${width}-${scheme}.png`), clip: { x: 0, y: 0, width, height: 420 } });
        }

        // Click/tap copies clean URL with zero layout shift in .meta or h1.
        const before = await metaBoxes(page);
        const y0 = await page.evaluate(() => scrollY);
        const initialColor = await page.$eval('.post-copy-link', el => getComputedStyle(el).color);
        const btnHandle = await page.$('.post-copy-link');
        if (touch) await btnHandle.tap(); else await btnHandle.click();

        await page.waitForFunction(() => document.querySelector('.post-copy-status')?.textContent === 'Link copied', { timeout: 5000 });
        const during = await metaBoxes(page);
        assertSameBoxes(before, during, `${run}: during Copied ✓`);
        const copiedState = await page.evaluate(() => {
          const btn = document.querySelector('.post-copy-link');
          return {
            hasCopiedClass: btn.classList.contains('is-copied'),
            labelVis: getComputedStyle(btn.querySelector('.post-copy-label')).visibility,
            doneVis: getComputedStyle(btn.querySelector('.post-copy-done')).visibility,
            href: location.href,
            y: scrollY,
          };
        });
        assert(copiedState.hasCopiedClass, `${run}: .is-copied set`);
        assert.equal(copiedState.labelVis, 'hidden', `${run}: label hidden while copied`);
        assert.equal(copiedState.doneVis, 'visible', `${run}: Copied ✓ visible`);
        assert.equal(copiedState.href, dirtyUrl, `${run}: address bar unchanged`);
        assert(Math.abs(copiedState.y - y0) <= 1, `${run}: page did not scroll`);
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), url, `${run}: clean URL copied (stripped ?query and #hash)`);

        // Copied contrast (axe + explicit WCAG ratio) and button-name while label is hidden.
        const axeCopied = await page.evaluate(() => axe.run(document.querySelector('.post-head'), { runOnly: ['color-contrast', 'button-name'] }));
        assert.deepEqual(axeCopied.violations.map(v => v.id), [], `${run}: copied axe ${JSON.stringify(axeCopied.violations)}`);
        const copiedCr = await buttonContrast(page, '.post-copy-done');
        assert(copiedCr >= 4.5, `${run}: copied contrast ${copiedCr.toFixed(2)}:1 < 4.5:1`);

        if (shots && name === 'plasma') {
          await page.screenshot({ path: join(shots, `copied-${width}-${scheme}.png`), clip: { x: 0, y: 0, width, height: 420 } });
        }
        if (shots && name === 'series' && width === 390 && scheme === 'dark') {
          await page.screenshot({ path: join(shots, `series-copied-390-dark.png`), clip: { x: 0, y: 0, width, height: 420 } });
        }

        // Wait for automatic reset after 2.5 s.
        await page.waitForFunction(() => !document.querySelector('.post-copy-link')?.classList.contains('is-copied'), { timeout: 5000 });
        assert.equal(await page.$eval('.post-copy-status', el => el.textContent), '', `${run}: status cleared after reset`);
        const afterReset = await metaBoxes(page);
        assertSameBoxes(before, afterReset, `${run}: after reset`);
        if (touch) {
          await new Promise(r => setTimeout(r, 250));
          const afterColor = await page.$eval('.post-copy-link', el => getComputedStyle(el).color);
          assert.equal(afterColor, initialColor, `${run}: no stuck hover colour after tap`);
        }

        // Keyboard focus, Enter, and Space (on plasma).
        if (name === 'plasma') {
          await page.evaluate(() => navigator.clipboard.writeText('reset'));
          await page.focus('.post-copy-link');
          // Tab away and Shift+Tab back so :focus-visible activates via keyboard.
          await page.keyboard.press('Tab');
          await page.keyboard.down('Shift');
          await page.keyboard.press('Tab');
          await page.keyboard.up('Shift');
          const focused = await page.evaluate(() => {
            const btn = document.querySelector('.post-copy-link');
            const s = getComputedStyle(btn);
            return { active: document.activeElement === btn, outline: s.outlineStyle, width: parseFloat(s.outlineWidth) };
          });
          assert(focused.active && focused.outline === 'solid' && focused.width >= 2, `${run}: keyboard :focus-visible ${JSON.stringify(focused)}`);

          for (const key of ['Enter', 'Space']) {
            await page.evaluate(() => navigator.clipboard.writeText('reset'));
            const yBefore = await page.evaluate(() => scrollY);
            await page.keyboard.press(key);
            await page.waitForFunction(() => document.querySelector('.post-copy-link')?.classList.contains('is-copied'), { timeout: 5000 });
            assert.equal(await page.evaluate(() => navigator.clipboard.readText()), url, `${run}: ${key} copies clean URL`);
            assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.post-copy-link')), true, `${run}: ${key} keeps focus`);
            assert(Math.abs(await page.evaluate(() => scrollY) - yBefore) <= 1, `${run}: ${key} does not scroll`);
            await page.waitForFunction(() => !document.querySelector('.post-copy-link')?.classList.contains('is-copied'), { timeout: 5000 });
          }
        }

        // Print hides .post-copy completely.
        await page.emulateMediaType('print');
        assert.equal(await page.$$eval('.post-copy, .post-copy-link', els => els.filter(el => el.getClientRects().length).length), 0, `${run}: hidden in print`);

        assert.deepEqual(errors, [], `${run}: page errors`);
        await page.close();
        pass(`${run}: clean copy, zero shift, contrast, reset, keyboard, print`);
      }
    }
  }

  // 4. Refused and absent Clipboard API: manual fallback field, Escape, print, section coordination.
  for (const clipboard of ['denied', 'absent']) {
    for (const scheme of ['light', 'dark']) {
      const run = `${clipboard}-390-${scheme}`;
      const dirtyUrl = `${plasma}?utm_medium=share#fragment`;
      const { page, errors } = await open(dirtyUrl, { width: 390, touch: true, scheme, clipboard });
      await page.evaluate(axeSource);
      const before = await metaBoxes(page);
      await page.tap('.post-copy-link');
      await page.waitForSelector('.post-copy-manual:not([hidden]) input', { timeout: 5000 });

      // .meta elements stayed completely put.
      const afterOpen = await metaBoxes(page);
      for (const key of ['time', 'readTime', 'copyBtn']) {
        for (const prop of ['x', 'y', 'w', 'h']) {
          assert(Math.abs(before[key][prop] - afterOpen[key][prop]) < 0.5,
            `${run}: ${key}.${prop} shifted when manual field opened`);
        }
      }

      const manual = await page.evaluate(() => {
        const m = document.querySelector('.post-copy-manual');
        const f = m.querySelector('input');
        const r = f.getBoundingClientRect();
        return {
          afterMeta: m.previousElementSibling === document.querySelector('.post-head .meta'),
          label: m.textContent,
          value: f.value,
          focused: document.activeElement === f,
          selected: f.selectionStart === 0 && f.selectionEnd === f.value.length,
          readOnly: f.readOnly,
          left: r.left,
          right: r.right,
          vw: document.documentElement.clientWidth,
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          status: document.querySelector('.post-copy-status').textContent,
          copied: document.querySelector('.post-copy-link').classList.contains('is-copied'),
        };
      });
      assert(manual.afterMeta, `${run}: manual field placed right after .meta`);
      assert.equal(manual.label, 'copy this link:');
      assert.equal(manual.value, plasma, `${run}: manual field holds clean URL`);
      assert(manual.focused && manual.selected && manual.readOnly, `${run}: focused, selected, readOnly ${JSON.stringify(manual)}`);
      assert(manual.left >= 0 && manual.right <= manual.vw + 0.5 && !manual.overflow, `${run}: manual field fits viewport`);
      assert.equal(manual.status, '', `${run}: no copied status on fallback`);
      assert(!manual.copied, `${run}: button not marked copied on fallback`);

      const axeManual = await page.evaluate(() => axe.run(document.querySelector('.post-copy-manual'), { runOnly: ['color-contrast', 'label'] }));
      assert.deepEqual(axeManual.violations.map(v => v.id), [], `${run}: manual field axe ${JSON.stringify(axeManual.violations)}`);

      if (shots && clipboard === 'denied') {
        await page.screenshot({ path: join(shots, `denied-390-${scheme}.png`), clip: { x: 0, y: 0, width: 390, height: 420 } });
      }

      // Typing site shortcut keys in the read-only input must not navigate or open shortcuts dialog.
      await page.keyboard.press('?');
      assert.equal(await page.$$eval('dialog.shortcuts[open]', xs => xs.length), 0, `${run}: ? ignored inside fallback input`);

      // Print hides the open manual fallback field too.
      await page.emulateMediaType('print');
      assert.equal(await page.$$eval('.post-copy-manual', els => els.filter(el => el.getClientRects().length).length), 0, `${run}: manual field hidden in print`);
      await page.emulateMediaType('screen');

      // Coordination with section "#" manual field: at most one open field in the article.
      const anchor = (await page.$$('.post-anchor'))[1];
      await anchor.evaluate(a => a.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await anchor.tap();
      await page.waitForFunction(() => document.querySelector('.post-copy-manual')?.hidden === true &&
        document.querySelectorAll('.post-anchor-manual:not([hidden])').length === 1, { timeout: 5000 });

      // Re-opening header manual field closes the section field.
      await page.$eval('.post-copy-link', el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.tap('.post-copy-link');
      await page.waitForFunction(() => document.querySelector('.post-copy-manual')?.hidden === false &&
        document.querySelectorAll('.post-anchor-manual:not([hidden])').length === 1, { timeout: 5000 });

      // Escape closes it and restores focus to the Copy link button.
      await page.keyboard.press('Escape');
      assert.equal(await page.$$eval('.post-anchor-manual:not([hidden])', xs => xs.length), 0, `${run}: Escape closes manual field`);
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.post-copy-link')), true, `${run}: Escape restores focus to button`);
      assert.deepEqual(errors, [], `${run}: errors`);
      await page.close();
      pass(`${run}: fallback field, Escape, print, single-field coordination`);
    }
  }

  // 5. 320 px at 100% and 200% text (touch): no overflow, zero shift, no touch-target collision with .series-pos a.
  for (const [name, url] of [['plasma', plasma], ['series', series]]) {
    for (const textPercent of [100, 200]) {
      for (const scheme of ['light', 'dark']) {
        const run = `${name}-320-${textPercent}-${scheme}`;
        const { page, errors } = await open(`${url}#frag`, { width: 320, height: 844, touch: true, scheme, textPercent });
        await page.evaluate(axeSource);

        const layout = await page.evaluate(() => {
          const btn = document.querySelector('.post-copy-link');
          const r = btn.getBoundingClientRect();
          const seriesLink = document.querySelector('.post-head .series-pos a');
          let seriesHitOk = true;
          if (seriesLink) {
            const rects = [...seriesLink.getClientRects()].filter(sr => sr.width > 1 && sr.height > 1);
            // The middle is the link's. Its lower edge is never the button's: the button's touch area in the row below
            // took the last two pixels (t1509). Where the link wraps, the edge of one line may be the next line's text.
            seriesHitOk = rects.length > 0 && rects.every(sr => {
              const at = y => document.elementFromPoint(sr.left + sr.width / 2, y);
              const middle = at(sr.top + sr.height / 2);
              return (middle === seriesLink || seriesLink.contains(middle))
                && [sr.bottom - 2, sr.bottom - 1, sr.bottom - .3].every(y => !btn.contains(at(y)));
            });
          }
          const btnHit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          const textRect = el => {
            const node = [...el.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getBoundingClientRect();
          };
          const sepRect = textRect(document.querySelector('.post-copy').firstElementChild);
          const labelRect = textRect(btn.querySelector('.post-copy-label'));
          const doneRect = textRect(btn.querySelector('.post-copy-done'));
          return {
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            left: r.left,
            right: r.right,
            vw: document.documentElement.clientWidth,
            seriesHitOk,
            btnHitOk: btnHit === btn || btn.contains(btnHit),
            labelDy: Math.abs(labelRect.bottom - sepRect.bottom),
            doneDy: Math.abs(doneRect.bottom - sepRect.bottom),
          };
        });
        assert(!layout.overflow, `${run}: horizontal overflow`);
        assert(layout.left >= 0 && layout.right <= layout.vw + 0.5, `${run}: button outside viewport ${JSON.stringify(layout)}`);
        assert(layout.seriesHitOk, `${run}: .post-copy-link::after must not steal taps from .series-pos a`);
        assert(layout.btnHitOk, `${run}: button center receives taps`);
        assert(layout.labelDy <= 1 && layout.doneDy <= 1, `${run}: baseline aligns at 320px/${textPercent}% (labelDy=${layout.labelDy.toFixed(2)}, doneDy=${layout.doneDy.toFixed(2)})`);

        const before = await metaBoxes(page);
        await page.tap('.post-copy-link');
        await page.waitForFunction(() => document.querySelector('.post-copy-link')?.classList.contains('is-copied'), { timeout: 5000 });
        assertSameBoxes(before, await metaBoxes(page), `${run}: zero shift at 320px/${textPercent}%`);
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), url, `${run}: clean URL copied`);

        const axeRes = await page.evaluate(() => axe.run(document.querySelector('.post-head'), { runOnly: ['color-contrast', 'button-name'] }));
        assert.deepEqual(axeRes.violations.map(v => v.id), [], `${run}: axe ${JSON.stringify(axeRes.violations)}`);

        if (shots && textPercent === 200 && scheme === 'dark') {
          await page.screenshot({ path: join(shots, `${name}-320-200-dark.png`), clip: { x: 0, y: 0, width: 320, height: 520 } });
        }
        assert.deepEqual(errors, [], `${run}: errors`);
        await page.close();
      }
    }
    pass(`${name}: 320px at 100% and 200% text (light & dark, zero shift, no hit collision)`);
  }

  // 6. Denied clipboard at 320 px / 200% text fits without overflow.
  {
    const { page, errors } = await open(`${series}#frag`, { width: 320, height: 844, touch: true, scheme: 'dark', clipboard: 'denied', textPercent: 200 });
    await page.tap('.post-copy-link');
    await page.waitForSelector('.post-copy-manual:not([hidden]) input', { timeout: 5000 });
    const box = await page.evaluate(() => {
      const f = document.querySelector('.post-copy-manual input');
      const r = f.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        left: r.left,
        right: r.right,
        vw: document.documentElement.clientWidth,
        value: f.value,
      };
    });
    assert(!box.overflow && box.left >= 0 && box.right <= box.vw + 0.5, `320px/200% denied overflow: ${JSON.stringify(box)}`);
    assert.equal(box.value, series);
    assert.deepEqual(errors, []);
    await page.close();
    pass('320px at 200% text denied clipboard fallback fits without overflow');
  }

  // 7. Copied clean URL actually loads HTTP 200.
  {
    const response = await fetch(plasma);
    assert.equal(response.status, 200);
    pass('copied clean URL resolves HTTP 200');
  }

  // 8. Non-article pages have no Copy link button and do not load post-anchors.js.
  for (const path of ['', 'tags.html', 'search.html', '404.html']) {
    const { page, scripts, errors } = await open(new URL(path, base).href, { post: false });
    assert.equal(scripts.length, 0, `${path || 'home'} should not load post-anchors.js`);
    assert.equal(await page.$$eval('.post-copy, .post-copy-link', xs => xs.length), 0, `${path || 'home'} has no Copy link`);
    assert.deepEqual(errors, []);
    await page.close();
  }
  pass('non-article pages (home, tags, search, 404) omit Copy link');
} finally {
  await browser.close();
}
console.log(`${passed} checks passed`);
