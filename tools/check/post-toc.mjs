import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18769/log/');
const real = new URL('2026/12/10/one-engine-four-worlds.html', base).href;
const template = await (await fetch(real)).text();
const fixture = `<div id="section-räksmörgås"></div>
<h2 id="old-anchor">Old anchor</h2><p>First section.</p>
<h3>Räksmörgås</h3><p>Some text.</p><h3>Räksmörgås</h3>
<h2>Återblick <a href="#old-anchor">länken</a> <code>foo()</code></h2>
<p style="min-height:1100px">Room to scroll.</p>
<h2>最後の節</h2><p>Last section.</p><p style="min-height:900px">Tail.</p>
<aside><h2>Aside excluded</h2></aside><h2 hidden>Hidden excluded</h2>
<ul><li>First item.</li><li>Last line.</li></ul><script></script>`;
const short = '<h2 id="short-anchor">Short article</h2><p>Text.</p><h3>Only two headings</h3>';
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });
const shots = process.env.TOC_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
async function newPage(width, js = true, reduced = false) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width, height: 844 });
  await page.setJavaScriptEnabled(js);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }]);
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.hostname === 'gc.zgo.at') return request.respond({ status: 200, contentType: 'application/javascript', body: '' });
    if (url.hostname === 'api.github.com') {
      const body = url.pathname === '/search/issues' ? { items: [], total_count: 0, incomplete_results: false } : [];
      return request.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
    }
    if (url.pathname.endsWith('/toc-fixture.html') || url.pathname.endsWith('/toc-short.html')) {
      const body = url.pathname.endsWith('/toc-short.html') ? short : fixture;
      return request.respond({ status: 200, contentType: 'text/html', body: template.replace(/(<div class="prose wrap">)[\s\S]*?(?=<\/div>\s*<footer class="post-foot)/, '$1' + body) });
    }
    request.continue();
  });
  return { page, errors };
}
async function checkTarget(page, id, nearTop = true) {
  await page.waitForFunction((id, nearTop) => {
    const target = document.getElementById(id)?.getBoundingClientRect();
    const header = document.querySelector('.site-head').getBoundingClientRect();
    return target && target.top >= header.bottom && (nearTop ? target.top < header.bottom + 110 : target.bottom <= innerHeight);
  }, { timeout: 5000 }, id, nearTop);
  if (!nearTop) return;
  // Let any smooth scroll settle (polling from Node so no-JS pages never stall on rAF).
  let last = await page.evaluate(() => scrollY);
  let stable = 0;
  for (let i = 0; i < 60 && stable < 3; i++) {
    await new Promise(resolve => setTimeout(resolve, 40));
    const y = await page.evaluate(() => scrollY);
    if (Math.abs(y - last) < 0.5) stable++;
    else { last = y; stable = 0; }
  }
  const pos = await page.evaluate(id => {
    const target = document.getElementById(id)?.getBoundingClientRect();
    const header = document.querySelector('.site-head').getBoundingClientRect();
    return { top: target?.top, headerBottom: header.bottom };
  }, id);
  assert(pos.top >= pos.headerBottom && pos.top < pos.headerBottom + 110,
    `target #${id} settled outside expected band: ${JSON.stringify(pos)}`);
}
// Measure the painted line after scroll/resize and layout callbacks have run.
async function reading(page) {
  return page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const bar = document.querySelector('.progress');
    const prose = document.querySelector('article.post > .prose').getBoundingClientRect();
    const header = document.querySelector('.site-head').getBoundingClientRect();
    return { start: scrollY + prose.top - header.bottom, end: scrollY + prose.bottom - innerHeight,
      y: scrollY, width: bar.getBoundingClientRect().width, full: document.documentElement.clientWidth };
  });
}
async function scrollToY(page, top) {
  await page.evaluate(top => scrollTo({ top, behavior: 'instant' }), top);
  return reading(page);
}
function checkLine(state, fraction) {
  const tolerance = fraction === 0 || fraction === 1 ? 0 : 1; // Scrolling can round a midpoint to a whole pixel.
  assert(Math.abs(state.width - state.full * fraction) <= tolerance, `expected ${fraction * 100}%: ${JSON.stringify(state)}`);
}
async function checkLastLine(page, selector) {
  const end = await page.$eval(selector, el => scrollY + el.getBoundingClientRect().bottom - innerHeight);
  checkLine(await scrollToY(page, Math.ceil(end)), 1);
}
try {
  for (const width of [390, 1440]) {
    const { page, errors } = await newPage(width);
    await page.goto(new URL('toc-fixture.html', base).href, { waitUntil: 'networkidle2' });
    const initial = await reading(page);
    const { start, end } = initial;
    assert(start > 0 && end > start);
    checkLine(initial, 0);
    checkLine(await scrollToY(page, Math.floor(start)), 0);
    const middle = await scrollToY(page, (start + end) / 2);
    checkLine(middle, .5);
    if (shots) await page.screenshot({ path: `${shots}/${width}-halfway.png` });
    await page.$eval('.comments-body', el => { el.style.height = '200vh'; });
    const after = await reading(page);
    assert.equal(after.y, middle.y);
    assert.equal(after.width, middle.width, 'loading comments must not move the line');
    await checkLastLine(page, '.prose > ul > li:last-child');
    const footer = await scrollToY(page, await page.evaluate(() => document.documentElement.scrollHeight));
    assert(footer.y > end + 2 * page.viewport().height);
    checkLine(footer, 1);
    checkLine(await scrollToY(page, middle.y), .5);
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px reading progress: start, halfway, +2 screens of comments, end, footer, back up`);
    await page.close();
  }
  for (const width of [390, 1440]) {
    const { page, errors } = await newPage(width, true, true);
    const id = 'warm-starting-three-new-worlds-in-1800-steps-each';
    await page.goto(real + '#' + id, { waitUntil: 'networkidle2' });
    await checkTarget(page, id);
    const linked = await reading(page);
    assert(linked.y > linked.start && linked.y < linked.end);
    checkLine(linked, (linked.y - linked.start) / (linked.end - linked.start));
    assert(await page.$eval('.progress', el => el.getAttribute('aria-hidden') === 'true' && !el.getAnimations().length));
    if (shots) await page.screenshot({ path: `${shots}/${width}-fragment.png` });
    await page.setViewport({ width, height: 520 });
    const resized = await reading(page);
    checkLine(resized, (resized.y - resized.start) / (resized.end - resized.start));
    assert(resized.width < linked.width, 'a shorter viewport leaves more to read');
    await checkLastLine(page, '.prose > p:last-of-type');
    if (shots) await page.screenshot({ path: `${shots}/${width}-last-line.png` });
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px One Engine, Four Worlds: fragment, reduced motion, resize, last line`);
    await page.close();
  }
  for (const width of [390, 1280]) {
    for (const path of [real, new URL('toc-fixture.html', base).href]) {
      const { page, errors } = await newPage(width);
      await page.goto(path, { waitUntil: 'networkidle2' });
      const state = await page.evaluate(() => {
        const host = document.querySelector('[data-post-toc]');
        const links = [...host.querySelectorAll('a')];
        const ids = [...document.querySelectorAll('[id]')].map(el => el.id);
        return { hidden: host.hidden, open: host.querySelector('details').open, ids,
          links: links.map(a => ({ label: a.textContent, id: decodeURIComponent(a.hash.slice(1)), nested: a.querySelector('a, code') !== null })),
          height: host.getBoundingClientRect().height };
      });
      assert.equal(state.hidden, false);
      assert.equal(state.open, false);
      assert(state.height < 65, 'compact collapsed navigation');
      assert.equal(new Set(state.ids).size, state.ids.length, 'no duplicate IDs');
      assert(state.links.length >= 4);
      assert(state.links.every(link => !link.nested));
      assert(!state.links.some(link => /Comments|More posts|excluded/.test(link.label)));
      if (path.includes('toc-fixture')) {
        assert.deepEqual(state.links.map(link => link.id), ['old-anchor', 'section-räksmörgås-2', 'section-räksmörgås-3', 'section-återblick-länken-foo', 'section-最後の節']);
        assert.equal(state.links[3].label, 'Återblick länken foo()');
      }
      await page.focus('.post-toc summary');
      await page.keyboard.press('Enter');
      assert(await page.$eval('.post-toc details', el => el.open));
      await page.keyboard.press('Space');
      assert.equal(await page.$eval('.post-toc details', el => el.open), false);
      await page.keyboard.press('Enter');
      assert(await page.$eval('.post-toc details', el => el.open));
      await page.keyboard.press('Tab');
      assert(await page.evaluate(() => document.activeElement.matches('.post-toc a')));
      assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
      assert(await page.$$eval('.post-toc a', links => links.every(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })));
      if (shots) await page.screenshot({ path: `${shots}/${width}-${path.includes('toc-fixture') ? 'fixture' : 'real'}.png` });
      await page.keyboard.press('Enter');
      const first = state.links[0].id;
      assert.equal(await page.$eval('.post-toc details', el => el.open), false, 'activating a mobile/narrow TOC link closes details');
      assert.equal(await page.evaluate(() => decodeURIComponent(location.hash.slice(1))), first);
      assert.equal(await page.evaluate(() => document.activeElement.id), first);
      await checkTarget(page, first);
      // Mouse click on a later heading, then re-clicking the same heading after scrolling back up.
      const later = state.links[Math.min(3, state.links.length - 1)].id;
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.click('.post-toc summary');
      assert.equal(await page.$eval('.post-toc details', el => el.open), true);
      // Modified click keeps the browser's own handling and leaves details open.
      const laterSel = `.post-toc a[href="#${encodeURIComponent(later)}"]`;
      const modified = await page.$eval(laterSel, a => {
        let handledByToc = false;
        const stop = event => { handledByToc = event.defaultPrevented; event.preventDefault(); };
        document.addEventListener('click', stop, { once: true });
        a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
        return { handledByToc, open: document.querySelector('.post-toc details').open };
      });
      assert.deepEqual(modified, { handledByToc: false, open: true }, 'modified click leaves details open');
      await page.click(laterSel);
      assert.equal(await page.$eval('.post-toc details', el => el.open), false, 'clicking a TOC link closes details');
      assert.equal(await page.evaluate(() => decodeURIComponent(location.hash.slice(1))), later);
      assert.equal(await page.evaluate(() => document.activeElement.id), later);
      await checkTarget(page, later);
      if (shots && width === 390 && !path.includes('toc-fixture')) {
        await page.screenshot({ path: `${shots}/390-after-click.png` });
      }
      // Same-hash click after scrolling back up (and partially into the open TOC) still closes and scrolls cleanly.
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.click('.post-toc summary');
      assert.equal(await page.$eval('.post-toc details', el => el.open), true);
      await page.evaluate(() => scrollTo({ top: 120, behavior: 'instant' }));
      await page.click(laterSel);
      assert.equal(await page.$eval('.post-toc details', el => el.open), false, 're-clicking same hash closes details');
      assert.equal(await page.evaluate(() => document.activeElement.id), later);
      await checkTarget(page, later);
      // Clicking the first heading while scrolled into the open TOC must not overshoot past the sticky header.
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.click('.post-toc summary');
      await page.evaluate(() => scrollTo({ top: 120, behavior: 'instant' }));
      await page.click(`.post-toc a[href="#${encodeURIComponent(first)}"]`);
      assert.equal(await page.$eval('.post-toc details', el => el.open), false);
      assert.equal(await page.evaluate(() => decodeURIComponent(location.hash.slice(1))), first);
      assert.equal(await page.evaluate(() => document.activeElement.id), first);
      await checkTarget(page, first);
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}px ${path.includes('toc-fixture') ? 'fixture IDs/labels' : 'real long article'}: folding, auto-collapse, keyboard, focus, bounds`);
      await page.close();
    }
  }
  {
    // Wide screens: open, sticky contents in the left margin with the current section marked.
    const { page, errors } = await newPage(1440);
    await page.goto(real, { waitUntil: 'networkidle2' });
    const layout = await page.evaluate(() => {
      const toc = document.querySelector('.post-toc'), prose = document.querySelector('.prose');
      const figures = [...prose.querySelectorAll('img, video, .cmp')].map(el => el.getBoundingClientRect()).filter(r => r.width > 0).map(r => r.left);
      return { open: toc.querySelector('details').open, position: getComputedStyle(toc).position,
        right: toc.getBoundingClientRect().right, media: Math.min(prose.getBoundingClientRect().left, ...figures) };
    });
    assert.equal(layout.open, true);
    assert.equal(layout.position, 'sticky');
    assert(layout.right <= layout.media, `contents clear of wide media: ${JSON.stringify(layout)}`);
    const target = await page.evaluate(() => { const h = document.querySelectorAll('.prose h2')[2]; scrollTo(0, h.getBoundingClientRect().top + scrollY - 120); return h.id; });
    await page.waitForFunction(id => decodeURIComponent(document.querySelector('.post-toc a[aria-current]')?.hash.slice(1) || '') === id, { timeout: 5000 }, target);
    assert(await page.$eval('.post-toc', el => { const r = el.getBoundingClientRect(); return r.top >= document.querySelector('.site-head').getBoundingClientRect().bottom && r.bottom <= innerHeight; }), 'sticky contents stay in view');
    // Wide margin mode stays open when clicking a TOC link.
    const clickedId = await page.evaluate(() => document.querySelectorAll('.prose h2')[1].id);
    await page.click(`.post-toc a[href="#${encodeURIComponent(clickedId)}"]`);
    assert.equal(await page.$eval('.post-toc details', el => el.open), true, 'wide margin TOC stays open after click');
    assert.equal(await page.evaluate(() => decodeURIComponent(location.hash.slice(1))), clickedId);
    assert.equal(await page.evaluate(() => document.activeElement.id), clickedId);
    await checkTarget(page, clickedId);
    if (shots) await page.screenshot({ path: `${shots}/1440-sidebar.png` });
    await page.setViewport({ width: 1280, height: 844 });
    await page.waitForFunction(() => !document.querySelector('.post-toc details').open && !document.querySelector('.post-toc a[aria-current]'));
    assert.deepEqual(errors, []);
    console.log('PASS 1440px sticky open contents in the margin, stays open on click, active section; collapses again at 1280px');
    await page.close();
  }
  for (const [id, reduced] of [['old-anchor', false], ['section-最後の節', true], ['section-räksmörgås-3', false]]) {
    const { page, errors } = await newPage(390, true, reduced);
    await page.goto(new URL('toc-fixture.html#' + encodeURIComponent(id), base).href, { waitUntil: 'networkidle2' });
    await checkTarget(page, id);
    if (reduced) assert.equal(await page.$eval('html', el => getComputedStyle(el).scrollBehavior), 'auto');
    assert.deepEqual(errors, []);
    console.log(`PASS initial fragment ${id}, reduced motion ${reduced}`);
    await page.close();
  }
  for (const [width, js] of [[390, true], [1440, true], [390, false]]) {
    const { page, errors } = await newPage(width, js);
    await page.goto(new URL('toc-short.html#short-anchor', base).href, { waitUntil: 'networkidle2' });
    assert(await page.$eval('[data-post-toc]', el => el.hidden && !el.children.length));
    assert.equal(await page.$eval('.prose h3', el => el.id), '');
    assert(await page.$eval('.progress', el => getComputedStyle(el).display === 'none'), 'short article hides the line');
    if (js) {
      // Changing only the text height must work even without a contents list or a scroll event.
      const available = await page.$eval('.site-head', el => innerHeight - el.getBoundingClientRect().bottom);
      for (const extra of [1, 0]) {
        await page.$eval('article.post > .prose', (el, height) => { el.style.height = height + 'px'; }, available + extra);
        await page.waitForFunction(hidden => (getComputedStyle(document.querySelector('.progress')).display === 'none') === hidden,
          { timeout: 5000 }, extra === 0);
      }
    } else {
      await page.goto(real + '#how-one-geometry-stream-feeds-four-worlds', { waitUntil: 'networkidle2' });
      assert(await page.$eval('[data-post-toc]', el => el.hidden));
      await checkTarget(page, 'how-one-geometry-stream-feeds-four-worlds', false);
      assert.equal(await page.$$eval('.prose h2, .prose h3', els => els.length), 7);
      assert(await page.$eval('.progress', el => getComputedStyle(el).display === 'none'));
    }
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px short article${js ? ', exact fit below the header' : ', no-JS real article and old anchor'}`);
    await page.close();
  }
} finally { await browser.close(); }
