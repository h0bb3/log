import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18772/log/');
const real = new URL('2024/07/31/python-and-solana.html', base).href;
const response = await fetch(real);
assert(response.ok);
const template = await response.text();
const expected = '  Räksmörgås 🦋 <tag>& "quote"\n\tsecond line  \n';
const rougeCode = `def inspect(url: str) -> str:\n    return "https://example.invalid/token_metadata_with_an_unbroken_segment_0123456789abcdef_0123456789abcdef"\n\t# indented comment  \n`;
const shortCode = 'x = 1\n';
const fixture = `<pre id="plain">${expected.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</pre>
<pre id="short"><code>${shortCode}</code></pre>
<div class="language-python highlighter-rouge"><div class="highlight"><pre id="rouge"><code><span class="k">def</span> <span class="nf">inspect</span><span class="p">(</span><span class="n">url</span><span class="p">:</span> <span class="nb">str</span><span class="p">)</span> <span class="o">-&gt;</span> <span class="nb">str</span><span class="p">:</span>\n    <span class="k">return</span> <span class="s2">"https://example.invalid/token_metadata_with_an_unbroken_segment_0123456789abcdef_0123456789abcdef"</span>\n\t<span class="c1"># indented comment  </span>\n</code></pre></div></div>
<pre id="empty"><code></code></pre><pre id="spaces">  \n</pre>
<pre id="long"><code>${'very_long_line_'.repeat(100)}\n${'    more lines\n'.repeat(70)}</code></pre>
<aside><pre>Excluded aside</pre></aside><div class="cmp"><pre>Excluded comparison</pre></div>`;
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });
const shots = process.env.CODE_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
await browser.defaultBrowserContext().overridePermissions(base.origin, ['clipboard-read', 'clipboard-sanitized-write']);

async function open(width, mode = 'real', js = true, fixturePage = true, height = 844, touch = width < 500) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width, height, hasTouch: touch, isMobile: touch });
  await page.setJavaScriptEnabled(js);
  await page.evaluateOnNewDocument(mode => {
    if (mode === 'absent') Object.defineProperty(navigator, 'clipboard', { value: undefined });
    if (mode === 'denied') Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } });
    if (mode === 'pending') Object.defineProperty(navigator, 'clipboard', { value: { writeText: text => {
      window.writes = (window.writes || 0) + 1;
      window.written = text;
      return new Promise(resolve => { window.finishCopy = resolve; });
    } } });
  }, mode);
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (request.url().endsWith('/code-fixture.html')) return request.respond({ status: 200, contentType: 'text/html', body: template.replace(/(<div class="prose wrap">)[\s\S]*?(?=<\/div>\s*<footer class="post-foot)/, '$1' + fixture) });
    if (request.url().startsWith('https://api.github.com/')) return request.respond({ status: 200, contentType: 'application/json', body: '[]' });
    request.continue();
  });
  await page.goto(fixturePage ? new URL('code-fixture.html', base).href : real, { waitUntil: 'networkidle2' });
  return { page, errors };
}

const copy = '#plain';
async function findBarButton(page, selector, cls) {
  const handle = await page.evaluateHandle((sel, c) => document.querySelector(sel)?.closest('.post-code')?.querySelector(c) || null, selector, cls);
  return handle.asElement();
}
async function clickCopy(page, selector, keyboard = false) {
  const button = await findBarButton(page, selector, '.post-code-copy');
  assert(button, `missing copy button for ${selector}`);
  await button.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await button.focus();
  if (keyboard) await page.keyboard.press('Enter');
  else await button.click();
}

async function toggleWrap(page, selector, input = 'click') {
  const button = await findBarButton(page, selector, '.post-code-wrap');
  assert(button, `missing wrap button for ${selector}`);
  if (input === 'keyboard-enter' || input === 'keyboard-space') {
    await button.focus();
    await page.keyboard.press(input === 'keyboard-enter' ? 'Enter' : 'Space');
  } else if (input === 'touch') {
    await button.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const target = await button.evaluate(el => {
      const r = el.getBoundingClientRect();
      const after = getComputedStyle(el, '::after');
      const h = after.content !== 'none' ? parseFloat(after.height) : r.height;
      const w = after.content !== 'none' ? parseFloat(after.width) : r.width;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w, h, hitEdge: document.elementFromPoint(r.left + r.width / 2, r.top - 4) === el };
    });
    assert(target.w >= 44 && target.h >= 44, `coarse target too small for ${selector}: ${JSON.stringify(target)}`);
    await page.touchscreen.tap(target.x, target.y);
  } else {
    await button.click();
  }
}

async function blockState(page, selector) {
  return page.$eval(selector, pre => {
    const host = pre.closest('.post-code');
    const code = pre.querySelector('code') || pre;
    const wrap = host.querySelector('.post-code-wrap');
    const copyBtn = host.querySelector('.post-code-copy');
    const style = getComputedStyle(pre);
    const pr = pre.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const cr = copyBtn.getBoundingClientRect();
    const spans = [...code.querySelectorAll('span')].map(s => [s.className, getComputedStyle(s).color, s.textContent]);
    return {
      wrapped: host.classList.contains('is-wrapped'),
      wrapHidden: wrap.hidden,
      wrapVisible: !wrap.hidden && wr.width > 0 && wr.height > 0,
      ariaPressed: wrap.getAttribute('aria-pressed'),
      wrapText: wrap.textContent,
      whiteSpace: style.whiteSpace,
      overflowWrap: style.overflowWrap,
      scrollWidth: pre.scrollWidth,
      clientWidth: pre.clientWidth,
      overflows: pre.scrollWidth > pre.clientWidth + 1,
      height: pr.height,
      tabindex: pre.getAttribute('tabindex'),
      scrollFocus: 'scrollFocus' in pre.dataset,
      text: code.textContent,
      spans,
      barAbovePre: (!wrap.hidden ? wr.bottom <= pr.top + 0.5 : true) && cr.bottom <= pr.top + 0.5,
      buttonsInViewport: (!wrap.hidden ? wr.left >= 0 && wr.right <= innerWidth : true) && cr.left >= 0 && cr.right <= innerWidth,
      buttonsOverlap: !wrap.hidden && !(wr.right <= cr.left + 0.5 || cr.right <= wr.left + 0.5 || wr.bottom <= cr.top + 0.5 || cr.bottom <= wr.top + 0.5),
      docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
}

async function blockMetrics(page, selector) {
  return page.$eval(selector, pre => {
    const host = pre.closest('.post-code');
    const bar = host.querySelector('.post-code-bar');
    const status = host.querySelector('.post-code-status');
    const wrap = host.querySelector('.post-code-wrap');
    const copyBtn = host.querySelector('.post-code-copy');
    const label = copyBtn.querySelector('.post-code-copy-label');
    const done = copyBtn.querySelector('.post-code-copy-done');
    const sy = window.scrollY;
    const rect = el => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top + sy, right: r.right, bottom: r.bottom + sy, width: r.width, height: r.height }; };
    return {
      preTop: pre.getBoundingClientRect().top + sy,
      barHeight: bar.offsetHeight,
      copyRect: rect(copyBtn),
      wrapRect: wrap.hidden ? null : rect(wrap),
      statusText: status.textContent,
      statusCopied: status.classList.contains('is-copied'),
      statusQuiet: status.classList.contains('is-quiet'),
      statusRect: rect(status),
      buttonCopied: copyBtn.classList.contains('is-copied'),
      labelVis: getComputedStyle(label).visibility,
      doneVis: getComputedStyle(done).visibility,
    };
  });
}

function assertNoCopyShift(before, after, context) {
  assert(Math.abs(after.preTop - before.preTop) <= 0.5, `${context}: pre jumped vertically (${before.preTop} -> ${after.preTop})`);
  assert(Math.abs(after.barHeight - before.barHeight) <= 0.5, `${context}: bar height changed (${before.barHeight} -> ${after.barHeight})`);
  for (const key of ['left', 'top', 'width', 'height']) {
    assert(Math.abs(after.copyRect[key] - before.copyRect[key]) <= 0.5, `${context}: copy button ${key} shifted (${before.copyRect[key]} -> ${after.copyRect[key]})`);
    if (before.wrapRect && after.wrapRect) {
      assert(Math.abs(after.wrapRect[key] - before.wrapRect[key]) <= 0.5, `${context}: wrap button ${key} shifted (${before.wrapRect[key]} -> ${after.wrapRect[key]})`);
    }
  }
  assert.equal(after.statusText, 'copied ✓', `${context}: live status text`);
  assert.equal(after.statusCopied, true, `${context}: status marked is-copied`);
  if (after.buttonCopied) {
    assert.equal(after.statusQuiet, true, `${context}: in-button receipt quiets inline status`);
    assert.equal(after.labelVis, 'hidden', `${context}: copy label hidden while ✓ shown`);
    assert.equal(after.doneVis, 'visible', `${context}: ✓ visible inside copy button`);
  } else {
    assert.equal(after.statusQuiet, false, `${context}: inline receipt visible`);
    assert.equal(after.labelVis, 'visible', `${context}: copy label stays visible with inline receipt`);
    assert.equal(after.doneVis, 'hidden', `${context}: ✓ hidden with inline receipt`);
    const statusMid = (after.statusRect.top + after.statusRect.bottom) / 2;
    const copyMid = (after.copyRect.top + after.copyRect.bottom) / 2;
    assert(Math.abs(statusMid - copyMid) <= 4, `${context}: inline status shares row with copy button`);
  }
}

async function verifyVerbatimCopy(page, selector, expectedText) {
  // 1. Copy button writes verbatim UTF-8 bytes without shifting code or buttons.
  const before = await blockMetrics(page, selector);
  await clickCopy(page, selector);
  await page.waitForFunction(sel => document.querySelector(sel).closest('.post-code').querySelector('[role=status]').textContent === 'copied ✓', {}, selector);
  const after = await blockMetrics(page, selector);
  assertNoCopyShift(before, after, `verifyVerbatimCopy ${selector}`);
  assert.deepEqual(Buffer.from(await page.evaluate(() => navigator.clipboard.readText())), Buffer.from(expectedText), `copy button bytes for ${selector}`);

  // 2. Manual selection + real Ctrl+C preserves indentation, internal line endings and unbroken lines (no soft-wrap newlines).
  // Blink's rendered selection omits a single final trailing newline inside <pre>; compare both Range and rendered Ctrl+C bytes.
  await page.evaluate(() => navigator.clipboard.writeText('sentinel'));
  const selected = await page.$eval(selector, pre => {
    const code = pre.querySelector('code') || pre;
    const range = document.createRange();
    range.selectNodeContents(code);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return { rangeText: range.toString(), selText: sel.toString() };
  });
  const expectedRendered = expectedText.replace(/\n$/, '');
  assert.deepEqual(Buffer.from(selected.rangeText), Buffer.from(expectedText), `manual range bytes for ${selector}`);
  assert.deepEqual(Buffer.from(selected.selText), Buffer.from(expectedRendered), `manual selection bytes for ${selector}`);
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyC');
  await page.keyboard.up('Control');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.deepEqual(Buffer.from(copied), Buffer.from(expectedRendered), `manual Ctrl+C bytes for ${selector}`);
  await page.evaluate(() => window.getSelection().removeAllRanges());
  return copied;
}

async function waitForResizeSettled(page) {
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

try {
  // 1. Core copy, toolbar bounds and short-block check at 320, 390, 1280px.
  for (const width of [320, 390, 1280]) {
    const { page, errors } = await open(width);
    assert.equal(await page.$$('.post-code-copy').then(x => x.length), 4);
    assert.equal(await page.$$('.post-code-wrap').then(x => x.length), 4);
    // Short block has no visible Wrap lines button.
    const shortState = await blockState(page, '#short');
    assert.equal(shortState.overflows, false, `${width}px #short fits`);
    assert.equal(shortState.wrapHidden, true, `${width}px #short hides Wrap lines`);
    assert.equal(shortState.wrapVisible, false, `${width}px #short Wrap lines not rendered`);
    assert.equal(shortState.tabindex, null, `${width}px #short has no scroll tabindex`);

    const beforePlain = await blockMetrics(page, copy);
    await clickCopy(page, copy, true);
    await page.waitForFunction(() => document.querySelector('.post-code-status').textContent === 'copied ✓', { timeout: 5000 }).catch(async error => {
      console.log(await page.evaluate(async () => ({ status: document.querySelector('.post-code-status').textContent, focused: document.activeElement.outerHTML, write: (await navigator.permissions.query({ name: 'clipboard-write' })).state })));
      throw error;
    });
    assertNoCopyShift(beforePlain, await blockMetrics(page, copy), `${width}px ${copy}`);
    assert.deepEqual(Buffer.from(await page.evaluate(() => navigator.clipboard.readText())), Buffer.from(expected));
    assert(await page.evaluate(() => document.activeElement.matches('.post-code-copy')));
    for (const selector of ['#short', '#rouge', '#long']) {
      const before = await blockMetrics(page, selector);
      await clickCopy(page, selector);
      await page.waitForFunction(sel => document.querySelector(sel).closest('.post-code').querySelector('[role=status]').textContent === 'copied ✓', {}, selector);
      const after = await blockMetrics(page, selector);
      assertNoCopyShift(before, after, `${width}px ${selector}`);
      if (selector === '#short') assert.equal(after.buttonCopied, false, `${width}px #short keeps inline copied ✓ receipt`);
      if (width === 320 && selector === '#rouge') assert.equal(after.buttonCopied, true, '320px #rouge uses in-button ✓ receipt without reflow');
      if (width === 1280) assert.equal(after.buttonCopied, false, `1280px ${selector} uses inline copied ✓ receipt`);
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await page.$eval(selector, el => el.textContent));
    }
    if (shots && width === 320) {
      await page.$eval('#rouge', el => el.closest('.post-code').scrollIntoView({ block: 'start', behavior: 'instant' }));
      await page.evaluate(() => document.activeElement?.blur());
      await page.screenshot({ path: `${shots}/320-rouge-copied-light.png` });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
      await page.screenshot({ path: `${shots}/320-rouge-copied-dark.png` });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    }
    assert(await page.$$eval('.post-code', hosts => hosts.every(host => {
      const pre = host.querySelector('pre');
      const p = pre.getBoundingClientRect();
      const buttons = [...host.querySelectorAll('.post-code-bar button:not([hidden])')];
      pre.scrollLeft = pre.scrollWidth;
      return buttons.length >= 1 && buttons.every(btn => {
        const b = btn.getBoundingClientRect();
        return b.bottom <= p.top + 0.5 && b.left >= 0 && b.right <= innerWidth;
      }) && p.right <= innerWidth && (pre.scrollLeft > 0) === (pre.scrollWidth > pre.clientWidth);
    })));
    if (shots) { await page.$eval('#long', el => el.closest('.post-code').scrollIntoView()); await page.screenshot({ path: `${shots}/${width}-long.png` }); }
    await page.waitForFunction(() => [...document.querySelectorAll('.post-code-status')].every(el => el.textContent === '') && [...document.querySelectorAll('.post-code-copy')].every(el => !el.classList.contains('is-copied')), { timeout: 5000 });
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px: exact UTF-8 bytes, zero copy jump, short inline receipt, tight in-button ✓, long scroll, keyboard, focus, local status`);
    await page.close();
  }

  // 2. Wrap lines toggle on #long and Rouge (two independent blocks), keyboard + touch, post-scroll.js focus, syntax colors, verbatim copy & manual selection.
  for (const [label, width, input] of [['keyboard 390px', 390, 'keyboard-enter'], ['touch 390px', 390, 'touch'], ['keyboard 1280px', 1280, 'keyboard-space']]) {
    const { page, errors } = await open(width);
    await waitForResizeSettled(page);

    const longBefore = await blockState(page, '#long');
    const rougeBefore = await blockState(page, '#rouge');
    const shortBefore = await blockState(page, '#short');

    assert.equal(shortBefore.wrapVisible, false, `${label}: #short hides wrap button`);
    assert.equal(longBefore.wrapped, false);
    assert.equal(longBefore.wrapVisible, true, `${label}: #long shows wrap button`);
    assert.equal(longBefore.wrapText, 'wrap lines');
    assert.equal(longBefore.ariaPressed, 'false');
    assert.equal(longBefore.overflows, true);
    assert.equal(longBefore.tabindex, '0', `${label}: post-scroll gives overflowing #long tabindex=0`);
    assert.equal(longBefore.scrollFocus, true);

    assert.equal(rougeBefore.wrapped, false);
    assert.equal(rougeBefore.wrapVisible, true, `${label}: #rouge shows wrap button`);
    assert.equal(rougeBefore.ariaPressed, 'false');
    assert.equal(rougeBefore.overflows, true);
    assert.equal(rougeBefore.tabindex, '0', `${label}: post-scroll gives overflowing #rouge tabindex=0`);
    assert.equal(rougeBefore.text, rougeCode);

    // Verbatim copy & manual selection in unwrapped mode.
    await verifyVerbatimCopy(page, '#long', longBefore.text);
    await verifyVerbatimCopy(page, '#rouge', rougeCode);

    // Toggle #long ON: #rouge must remain independent (unwrapped).
    await toggleWrap(page, '#long', input);
    await waitForResizeSettled(page);
    const longWrapped = await blockState(page, '#long');
    const rougeStillUnwrapped = await blockState(page, '#rouge');
    assert.equal(longWrapped.wrapped, true);
    assert.equal(longWrapped.ariaPressed, 'true');
    assert.equal(longWrapped.wrapVisible, true, `${label}: #long wrap button remains visible when wrapped`);
    assert.equal(longWrapped.whiteSpace, 'pre-wrap');
    assert.equal(longWrapped.overflowWrap, 'anywhere');
    assert.equal(longWrapped.overflows, false, `${label}: #long unbroken word wraps without horizontal scroll`);
    assert(longWrapped.height > longBefore.height, `${label}: #long grows taller when wrapped`);
    assert.equal(longWrapped.tabindex, null, `${label}: post-scroll removes tabindex when #long no longer scrolls`);
    assert.equal(longWrapped.scrollFocus, false);
    assert.equal(longWrapped.text, longBefore.text);
    assert.equal(longWrapped.barAbovePre, true);
    assert.equal(longWrapped.buttonsInViewport, true);
    assert.equal(longWrapped.buttonsOverlap, false);
    assert.equal(longWrapped.docOverflow, false);
    if (input.startsWith('keyboard')) {
      assert(await page.evaluate(() => document.activeElement.matches('.post-code:has(#long) .post-code-wrap')), `${label}: focus stays on #long wrap button`);
    }
    assert.equal(rougeStillUnwrapped.wrapped, false, `${label}: #rouge unaffected by #long wrap`);
    assert.equal(rougeStillUnwrapped.ariaPressed, 'false');
    assert.equal(rougeStillUnwrapped.overflows, true);
    assert.equal(rougeStillUnwrapped.tabindex, '0');

    // Toggle #rouge ON independently: verify syntax colors and verbatim copy/manual selection.
    await toggleWrap(page, '#rouge', input);
    await waitForResizeSettled(page);
    const rougeWrapped = await blockState(page, '#rouge');
    assert.equal(rougeWrapped.wrapped, true);
    assert.equal(rougeWrapped.ariaPressed, 'true');
    assert.equal(rougeWrapped.wrapVisible, true);
    assert.equal(rougeWrapped.overflows, false, `${label}: #rouge wraps without horizontal scroll`);
    assert(rougeWrapped.height > rougeBefore.height, `${label}: #rouge grows taller when wrapped`);
    assert.equal(rougeWrapped.tabindex, null, `${label}: post-scroll removes tabindex on wrapped #rouge`);
    assert.deepEqual(rougeWrapped.spans, rougeBefore.spans, `${label}: Rouge syntax colors and spans preserved`);
    assert.equal(rougeWrapped.buttonsOverlap, false);
    assert.equal(rougeWrapped.docOverflow, false);

    // Verbatim copy & manual selection in wrapped mode for both #long and #rouge.
    await verifyVerbatimCopy(page, '#long', longBefore.text);
    await verifyVerbatimCopy(page, '#rouge', rougeCode);

    if (shots && label === 'touch 390px') {
      await page.$eval('#rouge', el => el.closest('.post-code').scrollIntoView({ block: 'start', behavior: 'instant' }));
      await page.screenshot({ path: `${shots}/390-rouge-wrapped.png` });
    }

    // Toggle #long OFF: #rouge stays wrapped; #long restores horizontal scrolling and tabindex=0.
    await toggleWrap(page, '#long', input);
    await waitForResizeSettled(page);
    const longRestored = await blockState(page, '#long');
    const rougeStillWrapped = await blockState(page, '#rouge');
    assert.equal(longRestored.wrapped, false);
    assert.equal(longRestored.ariaPressed, 'false');
    assert.equal(longRestored.wrapVisible, true);
    assert.equal(longRestored.whiteSpace, 'pre');
    assert.equal(longRestored.overflows, true);
    assert.equal(longRestored.tabindex, '0', `${label}: post-scroll restores tabindex=0 after unwrap`);
    assert.equal(longRestored.scrollFocus, true);
    assert.equal(rougeStillWrapped.wrapped, true, `${label}: #rouge stays wrapped when #long unwraps`);
    assert.equal(rougeStillWrapped.ariaPressed, 'true');

    // Touch tap ON -> OFF must not leave sticky hover colour or border from post.css's `.prose button:hover:not(:disabled)`.
    if (input === 'touch') {
      for (const scheme of ['light', 'dark']) {
        await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
        await waitForResizeSettled(page);
        const readLook = sel => page.$eval(sel, el => {
          const s = getComputedStyle(el);
          return { color: s.color, border: s.borderTopColor, bg: s.backgroundColor };
        });
        const wrapSel = '.post-code:has(#long) .post-code-wrap';
        const copySel = '.post-code:has(#long) .post-code-copy';
        await page.mouse.move(0, 0);
        const beforeWrap = await readLook(wrapSel);
        const beforeCopy = await readLook(copySel);
        await toggleWrap(page, '#long', 'touch');
        await waitForResizeSettled(page);
        const onWrap = await readLook(wrapSel);
        assert.notDeepEqual(onWrap, beforeWrap, `touch ${scheme}: pressed Wrap lines looks distinct`);
        await toggleWrap(page, '#long', 'touch');
        await waitForResizeSettled(page);
        const offWrap = await readLook(wrapSel);
        assert.deepEqual(offWrap, beforeWrap, `touch ${scheme}: Wrap lines returns to unpressed look after tap off`);
        const copyBtn = await findBarButton(page, '#long', '.post-code-copy');
        const cbox = await copyBtn.boundingBox();
        await page.touchscreen.tap(cbox.x + cbox.width / 2, cbox.y + cbox.height / 2);
        await waitForResizeSettled(page);
        assert.deepEqual(await readLook(copySel), beforeCopy, `touch ${scheme}: copy keeps unpressed look after tap`);
      }
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    }

    await verifyVerbatimCopy(page, '#long', longBefore.text);
    assert.deepEqual(errors, []);
    console.log(`PASS wrap (${label}): #long + Rouge independent, syntax colors, post-scroll tabindex, verbatim copy & manual Ctrl+C`);
    await page.close();
  }

  // 3. 320px at 200% browser text size (Page.setFontSizes): reflow, toolbar bounds, short block, wrap & verbatim copy.
  {
    const { page, errors } = await open(320, 'real', true, true, 844, true);
    const client = await page.createCDPSession();
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await waitForResizeSettled(page);
    assert.equal(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)), 32);

    const short200 = await blockState(page, '#short');
    assert.equal(short200.overflows, false, '320px 200%: #short still fits');
    assert.equal(short200.wrapVisible, false, '320px 200%: #short keeps wrap button hidden');

    for (const sel of ['#rouge', '#long']) {
      const before = await blockState(page, sel);
      const beforeBar = await blockMetrics(page, sel);
      assert(beforeBar.barHeight <= 150, `320px 200% ${sel}: bar stays compact (${beforeBar.barHeight}px <= 150px)`);
      assert.equal(before.docOverflow, false, `320px 200% ${sel}: no page overflow before wrap`);
      assert.equal(before.wrapVisible, true, `320px 200% ${sel}: wrap button visible`);
      assert.equal(before.barAbovePre, true);
      assert.equal(before.buttonsInViewport, true);
      assert.equal(before.buttonsOverlap, false);
      await toggleWrap(page, sel, 'touch');
      await waitForResizeSettled(page);
      const after = await blockState(page, sel);
      assert.equal(after.wrapped, true);
      assert.equal(after.ariaPressed, 'true');
      assert.equal(after.wrapVisible, true);
      assert.equal(after.overflows, false, `320px 200% ${sel}: wraps cleanly`);
      assert.equal(after.barAbovePre, true);
      assert.equal(after.buttonsInViewport, true);
      assert.equal(after.buttonsOverlap, false);
      assert.equal(after.docOverflow, false, `320px 200% ${sel}: no page overflow after wrap`);
      await verifyVerbatimCopy(page, sel, before.text);
    }
    if (shots) {
      await page.$eval('#rouge', el => el.closest('.post-code').scrollIntoView({ block: 'start', behavior: 'instant' }));
      await page.screenshot({ path: `${shots}/320-200pct-wrapped.png` });
    }
    assert.deepEqual(errors, []);
    console.log('PASS 320px 200% text: short block hidden, toolbar wraps cleanly inside viewport, no doc overflow, verbatim copy');
    await page.close();
  }

  // 4. Phone orientation rotation (portrait 390x844 <-> landscape 844x390) on real Python and Solana article.
  {
    const { page, errors } = await open(390, 'real', true, false, 844, true);
    await waitForResizeSettled(page);
    const count = await page.$$eval('.prose .post-code', els => els.length);
    assert(count >= 4, 'expected 4 Python Rouge code blocks on python-and-solana');
    const first = '.prose .highlighter-rouge:nth-of-type(1) pre';
    const fourth = '.prose .highlighter-rouge:nth-of-type(4) pre';

    // Portrait 390x844: block 1 overflows -> button shown; block 4 overflows -> button shown.
    const b1Portrait = await blockState(page, first);
    const b4Portrait = await blockState(page, fourth);
    assert.equal(b1Portrait.overflows, true, 'portrait: block 1 overflows');
    assert.equal(b1Portrait.wrapVisible, true, 'portrait: block 1 shows Wrap lines');
    assert.equal(b4Portrait.overflows, true, 'portrait: block 4 overflows');
    assert.equal(b4Portrait.wrapVisible, true, 'portrait: block 4 shows Wrap lines');

    // Rotate to landscape 844x390 while unwrapped: block 1 now fits -> Wrap lines hides; block 4 still overflows -> stays visible.
    await page.setViewport({ width: 844, height: 390, hasTouch: true, isMobile: true });
    await waitForResizeSettled(page);
    const b1Landscape = await blockState(page, first);
    const b4Landscape = await blockState(page, fourth);
    assert.equal(b1Landscape.overflows, false, 'landscape: block 1 fits');
    assert.equal(b1Landscape.wrapVisible, false, 'landscape: block 1 hides Wrap lines');
    assert.equal(b4Landscape.overflows, true, 'landscape: block 4 still overflows');
    assert.equal(b4Landscape.wrapVisible, true, 'landscape: block 4 keeps Wrap lines');

    // Rotate back to portrait 390x844: block 1 overflows again -> Wrap lines reappears.
    await page.setViewport({ width: 390, height: 844, hasTouch: true, isMobile: true });
    await waitForResizeSettled(page);
    assert.equal((await blockState(page, first)).wrapVisible, true, 'back to portrait: block 1 shows Wrap lines again');

    // Wrap block 1 in portrait, rotate to landscape: button stays visible while wrapped; keyboard unwrap hides it and moves focus to copy.
    await toggleWrap(page, first, 'touch');
    await waitForResizeSettled(page);
    assert.equal((await blockState(page, first)).ariaPressed, 'true');
    await page.setViewport({ width: 844, height: 390, hasTouch: true, isMobile: true });
    await waitForResizeSettled(page);
    const b1WrappedLandscape = await blockState(page, first);
    assert.equal(b1WrappedLandscape.wrapped, true);
    assert.equal(b1WrappedLandscape.wrapVisible, true, 'landscape while wrapped: button remains visible so user can unwrap');
    await toggleWrap(page, first, 'keyboard-enter');
    await waitForResizeSettled(page);
    const b1UnwrappedLandscape = await blockState(page, first);
    assert.equal(b1UnwrappedLandscape.wrapped, false);
    assert.equal(b1UnwrappedLandscape.wrapVisible, false, 'landscape after unwrap: button hides once block fits');
    assert(await page.evaluate(sel => document.activeElement === document.querySelector(sel).closest('.post-code').querySelector('.post-code-copy'), first), 'focus moves to copy when wrap button hides');

    // Real Rouge block 4 (long URLs & indentation): wrap, verify syntax colors + verbatim copy & manual selection in both modes.
    await page.setViewport({ width: 390, height: 844, hasTouch: true, isMobile: true });
    await waitForResizeSettled(page);
    const b4Before = await blockState(page, fourth);
    await verifyVerbatimCopy(page, fourth, b4Before.text);
    await toggleWrap(page, fourth, 'touch');
    await waitForResizeSettled(page);
    const b4After = await blockState(page, fourth);
    assert.equal(b4After.wrapped, true);
    assert.equal(b4After.overflows, false, 'real Rouge block 4 wraps long URLs without overflow');
    assert.deepEqual(b4After.spans, b4Before.spans, 'real Rouge block 4 syntax colors preserved');
    assert.equal(b4After.tabindex, null, 'real Rouge block 4 drops scroll tabindex when wrapped');
    await verifyVerbatimCopy(page, fourth, b4Before.text);
    if (shots) {
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      await page.$eval(fourth, el => el.closest('.post-code').scrollIntoView({ block: 'start', behavior: 'instant' }));
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.activeElement?.blur());
      await page.screenshot({ path: `${shots}/390-real-wrapped-light.png` });
      await clickCopy(page, fourth);
      await page.waitForFunction(sel => document.querySelector(sel).closest('.post-code').querySelector('[role=status]').textContent === 'copied ✓', {}, fourth);
      await page.evaluate(() => document.activeElement?.blur());
      await page.screenshot({ path: `${shots}/390-real-copied-light.png` });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
      await waitForResizeSettled(page);
      await page.screenshot({ path: `${shots}/390-real-wrapped-dark.png` });
      const desktop = await open(1440, 'real', true, false, 900, false);
      await desktop.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      await waitForResizeSettled(desktop.page);
      await toggleWrap(desktop.page, fourth, 'click');
      await waitForResizeSettled(desktop.page);
      await desktop.page.mouse.move(0, 0);
      await desktop.page.evaluate(() => document.activeElement?.blur());
      await desktop.page.$eval(fourth, el => el.closest('.post-code').scrollIntoView({ block: 'start', behavior: 'instant' }));
      await desktop.page.screenshot({ path: `${shots}/1440-real-wrapped-light.png` });
      await desktop.page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
      await waitForResizeSettled(desktop.page);
      await desktop.page.screenshot({ path: `${shots}/1440-real-wrapped-dark.png` });
      await desktop.page.close();
    }
    assert.deepEqual(errors, []);
    console.log('PASS phone rotation & real Rouge (python-and-solana): portrait/landscape visibility, focus handoff, long URL wrap, syntax colors, verbatim copy');
    await page.close();
  }

  // 5. Clipboard absent / denied fallback.
  for (const mode of ['absent', 'denied']) {
    const { page, errors } = await open(390, mode);
    await clickCopy(page, copy, true);
    await page.waitForFunction(() => document.activeElement.id === 'plain');
    assert.equal(await page.evaluate(() => getSelection().getRangeAt(0).toString()), expected);
    assert.match(await page.$eval('.post-code-status', el => el.textContent), /Code selected.*Copy command/);
    await page.keyboard.press('Tab');
    assert(await page.evaluate(() => document.activeElement.matches('.post-code-bar button')));
    // Wrapping, falling back to selectCode() (temporary tabindex=-1), then unwrapping must let post-scroll.js restore tabindex=0.
    await toggleWrap(page, '#long', 'click');
    await waitForResizeSettled(page);
    assert.equal((await blockState(page, '#long')).tabindex, null, `${mode}: wrapped #long drops scroll tabindex`);
    await clickCopy(page, '#long');
    await page.waitForFunction(() => document.activeElement.id === 'long');
    assert.equal(await page.$eval('#long', el => el.getAttribute('tabindex')), '-1');
    await toggleWrap(page, '#long', 'click');
    await waitForResizeSettled(page);
    const restoredLong = await blockState(page, '#long');
    assert.equal(restoredLong.wrapped, false);
    assert.equal(restoredLong.overflows, true);
    assert.equal(restoredLong.tabindex, '0', `${mode}: post-scroll restores tabindex=0 after denied copy + unwrap`);
    assert.equal(restoredLong.scrollFocus, true);
    assert.deepEqual(errors, []);
    console.log(`PASS ${mode}: selection contains only code, manual instructions, focus and onward Tab`);
    await page.close();
  }

  // 6. Pending duplicate clicks.
  {
    const { page } = await open(390, 'pending');
    await clickCopy(page, copy);
    await clickCopy(page, copy);
    assert.equal(await page.evaluate(() => window.writes), 1);
    await page.evaluate(() => window.finishCopy());
    await clickCopy(page, copy);
    assert.equal(await page.evaluate(() => window.writes), 2);
    assert.equal(await page.evaluate(() => window.written), expected);
    console.log('PASS repeated pending clicks and retry after completion');
    await page.close();
  }

  // 7. Real Rouge article with JS on and JS off.
  for (const js of [true, false]) {
    const { page, errors } = await open(390, 'real', js, false);
    const raw = await page.$$eval('.prose pre code', els => els.map(el => el.textContent));
    assert(raw.length > 1, 'real Rouge code blocks');
    if (js) {
      const buttons = await page.$$('.post-code-copy');
      assert.equal(buttons.length, raw.length);
      for (let i = 0; i < buttons.length; i++) {
        await buttons[i].click();
        await page.waitForFunction(index => document.querySelectorAll('.post-code-status')[index].textContent === 'copied ✓', {}, i);
        assert.deepEqual(Buffer.from(await page.evaluate(() => navigator.clipboard.readText())), Buffer.from(raw[i]));
      }
    } else {
      assert.equal((await page.$$('.post-code-bar')).length, 0);
      assert(raw.every(text => text.length > 0));
      await page.$eval('.prose pre code', el => { const r = document.createRange(); r.selectNodeContents(el); getSelection().removeAllRanges(); getSelection().addRange(r); });
      assert.equal(await page.evaluate(() => getSelection().getRangeAt(0).toString()), raw[0]);
    }
    assert.deepEqual(errors, []);
    console.log(`PASS real Rouge ${js ? 'clipboard bytes for every block' : 'no-JS readability and selection'}`);
    await page.close();
  }
} finally { await browser.close(); }
