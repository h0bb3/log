// Section links (t343): the "#" beside article h2/h3 headings.
//
//   node tools/check/post-anchors.mjs [base-URL]
//   ANCHOR_SCREENSHOT_DIR   saves 390/1440 px views, light and dark, before and after copying
//
// Checks click and Enter copy the exact page URL with the heading's fragment
// (never the heading text or the link's "#"), that the receipt comes and goes,
// the address bar changes without the page moving, focus is visible, phone vs
// desktop visibility, contrast (axe) where the link is shown, refused/missing
// clipboard, no IDs invented for short articles, contents-named IDs, no-JS and print (no link,
// same heading geometry), unchanged heading names, contents list and search
// index, and that pages other than articles do not load it.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const require = createRequire(import.meta.url);
const axeSource = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const article = new URL('2025/09/15/plasma.html', base).href;      // long: TOC, code, many h2/h3
const series = new URL('2026/07/21/the-deep-end.html', base).href; // series part, footer h2s outside prose
const shots = process.env.ANCHOR_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const template = await (await fetch(article)).text();
const fixture = `<p>Intro.</p><h2>Räksmörgås &amp; co</h2><p>a</p><h2 id="kept">Kept</h2><p>b</p><h3>Räksmörgås &amp; co</h3><p>c</p>
<aside><h2>Aside heading</h2></aside><figure><h3>Figure heading</h3></figure>`;

const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });
await browser.defaultBrowserContext().overridePermissions(base.origin, ['clipboard-read', 'clipboard-sanitized-write']);
let passed = 0;
const pass = name => { passed++; console.log(`PASS ${name}`); };

async function open(url, { width = 1440, touch = false, js = true, scheme = 'light', clipboard = 'real', post = true, body = fixture } = {}) {
  const page = await browser.newPage();
  const errors = [], scripts = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/api\.github\.com|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.setViewport({ width, height: 900, hasTouch: touch, isMobile: touch });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setJavaScriptEnabled(js);
  await page.evaluateOnNewDocument(mode => {
    if (mode === 'absent') Object.defineProperty(navigator, 'clipboard', { value: undefined });
    if (mode === 'denied') Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } });
  }, clipboard);
  await page.setRequestInterception(true);
  page.on('request', request => {
    const u = request.url();
    if (u.includes('post-anchors.js')) scripts.push(u);
    if (u.endsWith('/anchor-fixture.html')) return request.respond({ status: 200, contentType: 'text/html',
      body: template.replace(/(<div class="prose wrap">)[\s\S]*?(?=<\/div>\s*<footer class="post-foot)/, '$1' + body) });
    if (u.startsWith('https://api.github.com/')) return request.respond({ status: 200, contentType: 'application/json', body: '{"total_count":0,"incomplete_results":false,"items":[]}' });
    request.continue();
  });
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
  if (js && post) await page.waitForSelector('.post-heading', { timeout: 10000 });
  return { page, errors, scripts };
}

// Heading facts that must not change with the enhancement.
// With the enhancement the heading's block is its .post-heading wrapper on screen (the heading runs inline in it).
const headingFacts = page => page.evaluate(() => [...document.querySelectorAll('article.post > .prose h2, article.post > .prose h3')].map(h => {
  const box = h.parentElement.matches('.post-heading') && getComputedStyle(h).display === 'inline' ? h.parentElement : h;
  const r = box.getBoundingClientRect(), outer = h.parentElement.matches('.post-heading') ? h.parentElement : h;
  const prev = outer.previousElementSibling, next = outer.nextElementSibling;
  return { tag: h.tagName, id: h.id, text: h.textContent, top: Math.round(r.top + scrollY), height: Math.round(r.height),
    gapAbove: prev ? Math.round(r.top - prev.getBoundingClientRect().bottom) : null,
    gapBelow: next ? Math.round(next.getBoundingClientRect().top - r.bottom) : null };
}));
const tocTexts = page => page.evaluate(() => [...document.querySelectorAll('.post-toc a')].map(a => [a.textContent, a.getAttribute('href')]));
const headingNames = async page => {
  const tree = await page.accessibility.snapshot({ interestingOnly: true });
  const out = [];
  (function walk(n) { if (n.role === 'heading' && n.level >= 2 && n.level <= 3) out.push(n.name); (n.children || []).forEach(walk); })(tree);
  return out;
};
const chipBox = (page, i) => page.evaluate(i => { const r = document.querySelectorAll('.post-anchor-status')[i].getBoundingClientRect();
  return { w: r.width, left: r.left, right: r.right, vw: document.documentElement.clientWidth }; }, i);
// A receipt beside the "#" must not touch the heading or the text after it (a quiet one is visually hidden).
const coversHeading = (page, i) => page.evaluate(i => { const st = document.querySelectorAll('.post-anchor-status')[i], c = st.getBoundingClientRect();
  if (st.classList.contains('is-quiet')) return c.width > 1 || c.height > 1;
  const wrap = st.closest('.post-heading'), boxes = [...wrap.firstElementChild.getClientRects(), ...(wrap.nextElementSibling?.getClientRects() || [])];
  return boxes.some(r => r.left < c.right - 1 && c.left < r.right - 1 && r.top < c.bottom - 1 && c.top < r.bottom - 1); }, i);
const gapToText = anchor => anchor.evaluate(a => { const h = a.closest('.post-heading').firstElementChild, rects = h.getClientRects(), last = rects[rects.length - 1];
  // The glyph's own box: a touch target is wider than the "#" it shows.
  const range = document.createRange(); range.selectNodeContents(a); const r = range.getBoundingClientRect();
  return { dx: r.left - last.right, dy: Math.abs((r.top + r.bottom) / 2 - (last.top + last.bottom) / 2) }; });
const glyph = (page, i) => page.evaluate(i => { const a = document.querySelectorAll('.post-anchor')[i]; return { text: a.textContent, copied: a.classList.contains('is-copied'), color: getComputedStyle(a).color }; }, i);
const status = (page, i) => page.evaluate(i => document.querySelectorAll('.post-anchor-status')[i].textContent, i);

try {
  // Baseline without JavaScript: the authored headings, untouched.
  const nojs = await open(article, { js: false });
  const plain = await headingFacts(nojs.page);
  assert(plain.length >= 6, `expected a long article, got ${plain.length} headings`);
  assert(plain.every(h => h.id), 'kramdown gives every heading an ID');
  assert.equal(await nojs.page.$$eval('.post-anchor, .post-heading', x => x.length), 0);
  const plainNames = await headingNames(nojs.page);
  await nojs.page.emulateMediaType('print');
  const plainPrint = await headingFacts(nojs.page);
  if (shots) { await nojs.page.emulateMediaType('screen'); await nojs.page.screenshot({ path: join(shots, 'nojs-1440.png') }); }
  await nojs.page.close();
  pass('no JavaScript: ordinary headings with IDs, no link');

  for (const width of [390, 1440]) {
    for (const scheme of ['light', 'dark']) {
      const touch = width < 500, run = `${width}-${scheme}`;
      const { page, errors } = await open(article, { width, touch, scheme });
      const facts = await headingFacts(page);
      assert.deepEqual(facts.map(({ tag, id, text }) => ({ tag, id, text })), plain.map(({ tag, id, text }) => ({ tag, id, text })), `${run}: heading IDs/text`);
      if (width === 1440) {
        // Same width as the no-JS baseline: spacing around every heading is unchanged
        // (a long heading may wrap one word earlier, since the "#" follows it).
        assert.deepEqual(facts.map(f => [f.gapAbove, f.gapBelow]), plain.map(f => [f.gapAbove, f.gapBelow]), `${run}: heading spacing`);
      }
      assert.deepEqual(await headingNames(page), plainNames, `${run}: heading accessible names`);
      const links = await page.$$eval('.post-anchor', as => as.map(a => ({ href: a.getAttribute('href'), text: a.textContent,
        label: a.getAttribute('aria-label'), inHeading: !!a.closest('h1, h2, h3, h4'), heading: a.closest('.post-heading').firstElementChild.id })));
      assert.equal(links.length, plain.length, `${run}: one link per heading`);
      links.forEach((l, i) => {
        assert.equal(l.href, '#' + encodeURIComponent(plain[i].id));
        assert.equal(l.heading, plain[i].id);
        assert.equal(l.text, '#');
        assert.equal(l.label, `Link to section: ${plain[i].text.replace(/\s+/g, ' ').trim()}`);
        assert(!l.inHeading, 'link is beside the heading, not inside it');
      });
      // TOC lists the same headings once each, with unchanged labels.
      const toc = await tocTexts(page);
      assert.deepEqual(toc.map(([t]) => t), plain.map(h => h.text.replace(/\s+/g, ' ').trim()), `${run}: contents list`);
      assert(!toc.some(([t]) => t.includes('#') || /link to section/i.test(t)));

      // Visibility: always (faint) on touch; hidden on desktop until hover/focus.
      // A heading whose last line leaves room for the chip inside the text column (others get the quiet receipt, tested below).
      const i = await page.evaluate(() => { const p = document.querySelector('article.post > .prose'), edge = p.getBoundingClientRect().right - parseFloat(getComputedStyle(p).paddingRight);
        return [...document.querySelectorAll('.post-anchor-tools')].findIndex((t, n) => n >= 1 && t.getBoundingClientRect().right < edge - 130); });
      assert(i >= 1, `${run}: expected a heading with room for the chip`);
      const anchor = (await page.$$('.post-anchor'))[i];
      await anchor.evaluate(a => a.closest('.post-heading').scrollIntoView({ block: 'center' }));
      await page.mouse.move(2, 2);
      const look = () => anchor.evaluate(a => { const s = getComputedStyle(a); return { opacity: +s.opacity, color: s.color, outline: s.outlineStyle, w: a.getBoundingClientRect().width, h: a.getBoundingClientRect().height }; });
      if (touch) {
        const l = await look();
        assert.equal(l.opacity, 1, `${run}: visible on touch`);
        const target = await anchor.evaluate(a => { const s = getComputedStyle(a, '::after'); return { w: parseFloat(s.width), h: parseFloat(s.height), pos: s.position }; });
        assert(target.pos === 'absolute' && target.w >= 44 && target.h >= 44, `${run}: 44 px touch target ${JSON.stringify(target)}`);
        assert(l.w < 30 && l.h < 34, `${run}: the link box (focus ring, chip anchor) is the glyph's size, not the target's (t364) ${l.w}×${l.h}`);
        const hit = await anchor.evaluate(a => { const r = a.getBoundingClientRect(); const el = document.elementFromPoint(r.left + 38, r.top + r.height / 2); return el === a; });
        assert(hit, `${run}: a tap 38 px right of the glyph's left edge still hits the link`);
        const gap = await gapToText(anchor);
        assert(gap.dx >= 0 && gap.dx < 16 && gap.dy < 12, `${run}: # close to the last word on touch too (t359) ${JSON.stringify(gap)}`);
        await page.evaluate(axeSource);
        const axe = await page.evaluate(() => axe.run({ include: [['.post-heading']] }, { runOnly: ['color-contrast', 'link-name', 'empty-heading'] }));
        assert.deepEqual(axe.violations.map(v => v.id), [], `${run}: axe ${JSON.stringify(axe.violations.map(v => v.nodes.map(n => n.failureSummary)))}`);
      } else {
        assert.equal((await look()).opacity, 0, `${run}: hidden until hover`);
        await (await anchor.evaluateHandle(a => a.closest('.post-heading').firstElementChild)).hover();
        await new Promise(r => setTimeout(r, 300));
        assert.equal((await look()).opacity, 1, `${run}: shown on heading hover`);
        // The "#" follows the heading's last word on its last line, not the far edge of the column.
        const gap = await gapToText(anchor);
        assert(gap.dx >= 0 && gap.dx < 16 && gap.dy < 12, `${run}: # beside the last word ${JSON.stringify(gap)}`);
        await page.mouse.move(2, 2);
        await new Promise(r => setTimeout(r, 300));
        await page.evaluate(axeSource);
      }
      if (shots) await page.screenshot({ path: join(shots, `before-${run}.png`) });

      // Click: exact URL, no page movement, address bar updated, receipt comes and goes.
      const y0 = await page.evaluate(() => scrollY);
      const restColor = (await glyph(page, i)).color;
      if (touch) await anchor.tap(); else await anchor.click();
      await page.waitForFunction(i => document.querySelectorAll('.post-anchor-status')[i].textContent === 'link copied', { timeout: 5000 }, i);
      const ticked = await glyph(page, i);
      assert(ticked.text === '✓' && ticked.copied, `${run}: the # turns into ✓ where the reader acted (t357)`);
      assert(!(await status(page, i)).includes('✓'), `${run}: one tick only — the chip says just "link copied"`);
      const expected = article + '#' + encodeURIComponent(plain[i].id);
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(copied, expected, `${run}: copied URL`);
      assert(!copied.includes(plain[i].text.trim()) && !copied.endsWith('#') && copied.split('#').length === 2, `${run}: only the URL is copied`);
      assert.equal(await page.evaluate(() => location.href), expected, `${run}: address bar`);
      assert(Math.abs(await page.evaluate(() => scrollY) - y0) <= 1, `${run}: page did not move`);
      const chip = await chipBox(page, i);
      assert(chip.w > 40 && chip.left >= 0 && chip.right <= chip.vw, `${run}: receipt on screen ${JSON.stringify(chip)}`);
      const near = await page.evaluate(i => { const a = document.querySelectorAll('.post-anchor')[i], range = document.createRange(); range.selectNodeContents(a);
        const g = range.getBoundingClientRect(), c = document.querySelectorAll('.post-anchor-status')[i].getBoundingClientRect(), p = document.querySelector('article.post > .prose');
        return { gap: c.left - g.right, column: p.getBoundingClientRect().right - parseFloat(getComputedStyle(p).paddingRight) - c.right }; }, i);
      assert(near.gap >= 0 && near.gap < 20 && near.column >= 0, `${run}: chip close to the ✓ and inside the text column (t364) ${JSON.stringify(near)}`);
      assert(!await coversHeading(page, i), `${run}: the receipt does not cover heading text`);
      for (const sel of ['.post-anchor-status', '.post-anchor']) {
        const axe = await page.evaluate((sel, i) => axe.run(document.querySelectorAll(sel)[i], { runOnly: ['color-contrast'] }), sel, i);
        assert.deepEqual(axe.violations.map(v => v.id), [], `${run}: receipt contrast ${sel}`);
      }
      if (shots) await page.screenshot({ path: join(shots, `copied-${run}.png`) });
      await page.waitForFunction(i => document.querySelectorAll('.post-anchor-status')[i].textContent === '', { timeout: 5000 }, i);
      await new Promise(r => setTimeout(r, 300));
      const rest = await glyph(page, i);
      assert(rest.text === '#' && !rest.copied, `${run}: back to # after the receipt`);
      if (touch) assert.equal(rest.color, restColor, `${run}: no hover colour left behind by a tap (t358)`);

      // Touch: a heading whose last line has no room beside the "#" keeps the receipt at the ✓, nowhere else.
      if (touch) {
        const k = await page.evaluate(() => [...document.querySelectorAll('.post-anchor-tools')].findIndex(t => t.getBoundingClientRect().right > document.documentElement.clientWidth - 130));
        assert(k >= 0, `${run}: expected a heading ending near the right edge`);
        const tight = (await page.$$('.post-anchor'))[k];
        await tight.evaluate(a => a.closest('.post-heading').scrollIntoView({ block: 'center' }));
        await tight.tap();
        await page.waitForFunction(k => document.querySelectorAll('.post-anchor-status')[k].textContent === 'link copied', { timeout: 5000 }, k);
        assert.equal((await glyph(page, k)).text, '✓');
        assert.equal(await tight.evaluate(a => getComputedStyle(a).webkitTapHighlightColor), 'rgba(0, 0, 0, 0)', `${run}: no tap highlight box behind the ✓`);
        assert(await page.evaluate(k => document.querySelectorAll('.post-anchor-status')[k].classList.contains('is-quiet'), k), `${run}: no room: words for screen readers only`);
        assert(!await coversHeading(page, k), `${run}: quiet receipt is visually hidden`);
        if (shots) await page.screenshot({ path: join(shots, `copied-tight-${run}.png`) });
        await page.waitForFunction(k => document.querySelectorAll('.post-anchor')[k].textContent === '#', { timeout: 5000 }, k);
      }

      // Keyboard: Tab reaches the link with a visible focus ring; Enter copies.
      await page.evaluate(() => navigator.clipboard.writeText('reset'));
      const j = 3;
      const next = (await page.$$('.post-anchor'))[j];
      await next.evaluate(a => { a.closest('.post-heading').scrollIntoView({ block: 'center' }); a.closest('.post-heading').firstElementChild.focus(); });
      await page.keyboard.press('Tab');
      assert(await next.evaluate(a => document.activeElement === a), `${run}: Tab from heading reaches its link`);
      await new Promise(r => setTimeout(r, 300));  // past the .2s fade
      const focused = await next.evaluate(a => { const s = getComputedStyle(a); return { opacity: +s.opacity, outline: s.outlineStyle, width: parseFloat(s.outlineWidth) }; });
      assert(focused.opacity === 1 && focused.outline === 'solid' && focused.width >= 2, `${run}: focus visible ${JSON.stringify(focused)}`);
      const y1 = await page.evaluate(() => scrollY);
      await page.keyboard.press('Enter');
      await page.waitForFunction(j => document.querySelectorAll('.post-anchor-status')[j].textContent === 'link copied', { timeout: 5000 }, j);
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), article + '#' + encodeURIComponent(plain[j].id), `${run}: Enter copies`);
      assert(await next.evaluate(a => document.activeElement === a), `${run}: focus stays on the link`);
      assert(Math.abs(await page.evaluate(() => scrollY) - y1) <= 1, `${run}: Enter does not move the page`);
      if (shots && scheme === 'dark') await page.screenshot({ path: join(shots, `focus-${run}.png`) });

      // Print: no link, headings in the same places as the no-JS print.
      await page.emulateMediaType('print');
      assert.equal(await page.$$eval('.post-anchor', as => as.filter(a => a.getClientRects().length).length), 0, `${run}: hidden in print`);
      if (width === 1440) assert.deepEqual((await headingFacts(page)).map(f => [f.gapAbove, f.gapBelow]), plainPrint.map(f => [f.gapAbove, f.gapBelow]), `${run}: print heading spacing`);
      assert.deepEqual(errors, [], `${run}: page errors`);
      await page.close();
      pass(`${run}: click/tap and Enter copy, receipt, focus, visibility, contents, print`);
    }
  }

  // A heading whose fragment opens the page still lands on that heading.
  {
    const target = plain[4];
    const { page, errors } = await open(article + '#' + encodeURIComponent(target.id), { width: 390, touch: true });
    await new Promise(r => setTimeout(r, 500));
    const top = await page.evaluate(id => document.getElementById(id).getBoundingClientRect().top, target.id);
    assert(top >= 0 && top < 200, `fragment landing at ${top}`);
    assert.deepEqual(errors, []);
    await page.close();
    pass('opening a copied link lands on the section');
  }

  // Refused or missing clipboard: the address bar holds the link and says so.
  for (const clipboard of ['denied', 'absent']) {
    const { page } = await open(article, { width: 390, touch: true, clipboard });
    const anchor = (await page.$$('.post-anchor'))[1];
    await anchor.evaluate(a => a.scrollIntoView({ block: 'center' }));
    const before = await anchor.evaluate(a => a.getBoundingClientRect().toJSON());
    await anchor.tap();
    await page.waitForSelector('.post-anchor-manual:not([hidden]) input', { timeout: 5000 });
    const manual = await page.evaluate(() => { const m = document.querySelector('.post-anchor-manual'), f = m.querySelector('input'), r = f.getBoundingClientRect();
      return { after: m.previousElementSibling.querySelector('.post-anchor') === document.querySelectorAll('.post-anchor')[1], label: m.textContent, value: f.value,
        focused: document.activeElement === f, selected: f.selectionStart === 0 && f.selectionEnd === f.value.length, readOnly: f.readOnly, left: r.left, right: r.right, vw: document.documentElement.clientWidth }; });
    const want = article + '#' + encodeURIComponent(plain[1].id);
    assert(manual.after && manual.label === 'copy this link:' && manual.value === want && manual.focused && manual.selected && manual.readOnly, `${clipboard}: selected link field under the heading (t360) ${JSON.stringify(manual)}`);
    assert(manual.left >= 0 && manual.right <= manual.vw, `${clipboard}: field on screen`);
    assert.deepEqual(await anchor.evaluate(a => a.getBoundingClientRect().toJSON()), before, `${clipboard}: the # stays put`);
    assert.equal(await status(page, 1), '', `${clipboard}: no copied receipt`);
    assert.equal((await glyph(page, 1)).text, '#');
    assert.equal(await page.evaluate(() => location.hash), '#' + encodeURIComponent(plain[1].id));
    await page.evaluate(axeSource);
    const axe = await page.evaluate(() => axe.run(document.querySelector('.post-anchor-manual'), { runOnly: ['color-contrast', 'label'] }));
    assert.deepEqual(axe.violations.map(v => v.id), [], `${clipboard}: field accessibility`);
    if (shots) await page.screenshot({ path: join(shots, `${clipboard}-390.png`) });
    // A second heading: still one field in the article (t365); Escape closes it and returns to the "#".
    const other = (await page.$$('.post-anchor'))[3];
    await other.evaluate(a => a.scrollIntoView({ block: 'center' }));
    await other.tap();
    // Closing a field that is on screen above the pressed "#" must not move that "#" (t373).
    // Chromium's scroll anchoring may hide this, so turn it off and press with the old field in view.
    await page.addStyleTag({ content: 'html { overflow-anchor: none; }' });
    const third = (await page.$$('.post-anchor'))[4];
    await page.evaluate(() => document.querySelector('.post-anchor-manual:not([hidden])').scrollIntoView({ block: 'start', behavior: 'instant' }));
    const pressedTop = await third.evaluate(a => a.getBoundingClientRect().top);
    await third.evaluate(a => a.click());
    await page.waitForFunction(() => document.querySelectorAll('.post-anchor-manual:not([hidden])').length === 1 && document.activeElement?.closest('.post-anchor-manual'), { timeout: 5000 });
    assert(Math.abs(await third.evaluate(a => a.getBoundingClientRect().top) - pressedTop) <= 1, `${clipboard}: the pressed # stays under the finger when the old field closes`);
    await other.evaluate(a => a.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await other.tap();
    await page.waitForFunction(() => document.activeElement?.closest('.post-anchor-manual'), { timeout: 5000 });
    const openFields = await page.$$eval('.post-anchor-manual', ms => ms.filter(m => !m.hidden).map(m => m.previousElementSibling.querySelector('h2, h3').id));
    assert.deepEqual(openFields, [plain[3].id], `${clipboard}: one field at a time ${JSON.stringify(openFields)}`);
    await page.keyboard.press('Escape');
    assert.equal(await page.$$eval('.post-anchor-manual', ms => ms.filter(m => !m.hidden).length), 0, `${clipboard}: Escape closes the field`);
    assert(await other.evaluate(a => document.activeElement === a), `${clipboard}: Escape returns focus to the #`);
    await page.close();
    pass(`${clipboard} clipboard: selected link field under the heading, the # stays put`);
  }

  // A short article's headings without IDs stay as authored (no ID, no link), as the contents leave them.
  {
    const { page, errors } = await open(new URL('anchor-fixture.html', base).href);
    assert.deepEqual(await page.$$eval('.post-anchor', as => as.map(a => a.getAttribute('href'))), ['#kept']);
    assert.deepEqual(await page.$$eval('.prose h2, .prose h3', hs => hs.map(h => h.id)), ['', 'kept', '', '', '']);
    assert.equal(await page.$$eval('aside .post-anchor, figure .post-anchor', x => x.length), 0);
    assert.deepEqual(errors, []);
    await page.close();
    pass('headings without IDs and aside/figure headings get no link');
  }
  // In a long article the contents name unnamed headings first; those get links to the same IDs.
  {
    const many = '<h2>Räksmörgås &amp; co</h2><p>a</p><h2>Räksmörgås &amp; co</h2><p>b</p><h3>Third</h3><p>c</p><h2>Fourth</h2><p>d</p>';
    const { page, errors } = await open(new URL('anchor-fixture.html', base).href, { body: many });
    const want = ['section-räksmörgås-co', 'section-räksmörgås-co-2', 'section-third', 'section-fourth'].map(id => '#' + encodeURIComponent(id));
    assert.deepEqual(await page.$$eval('.post-anchor', as => as.map(a => a.getAttribute('href'))), want);
    assert.deepEqual(await page.$$eval('.post-toc a', as => as.map(a => a.getAttribute('href'))), want);
    assert.deepEqual(errors, []);
    await page.close();
    pass('contents-named headings: links and contents share the IDs');
  }

  // Footer headings (series, read next, comments) are not article sections.
  {
    const { page } = await open(series, { width: 1440 });
    assert.equal(await page.$$eval('.post-foot .post-anchor, .post-head .post-anchor', x => x.length), 0);
    await page.close();
    pass('article head and footer headings get no link');
  }

  // Only articles load it.
  for (const path of ['', 'tags.html', 'search.html', 'does-not-exist/']) {
    const { page, scripts } = await open(new URL(path, base).href, { post: false });
    assert.equal(scripts.length, 0, `${path || 'home'} loads post-anchors.js`);
    assert.equal(await page.$$eval('.post-anchor', x => x.length), 0);
    await page.close();
  }
  pass('home, tags, search and 404 have no section links');

  // The search index is built from the source: no link labels or "#" marks in it.
  {
    const index = await (await fetch(new URL('search-index.json', base))).text();
    assert(!/Link to section/.test(index), 'search index mentions the link label');
    pass('search index unchanged by section links');
  }
} finally {
  await browser.close();
}
console.log(`${passed} checks passed`);
