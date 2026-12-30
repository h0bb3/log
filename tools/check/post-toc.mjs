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
// Fixed widths, because the overflow of a real table depends on the installed fonts.
const tables = [0, 14, 300].map(extra => `<table data-extra="${extra}"><tbody><tr><td style="padding:0"><div style="width:calc(var(--box) + ${extra}px);height:80px">x</div></td></tr></tbody></table>`).join('') +
  '<script>const fit = () => document.querySelectorAll("table").forEach(t => t.style.setProperty("--box", t.clientWidth + "px")); fit(); addEventListener("resize", fit);</script>';
// Subsections close below their section, and enough entries to scroll the margin list.
const nested = Array.from({ length: 30 }, (_, i) => `<h2 id="part-${i}">Part ${i}</h2><p>One line.</p><h3 id="sub-${i}">Subsection ${i}</h3><p style="min-height:500px">Text.</p>`).join('');
const short = '<h2 id="short-anchor">Short article</h2><p>Text.</p><h3>Only two headings</h3>';
const ending = '<h2 id="end-0">Start</h2><p style="min-height:2500px">Text.</p>' + [1, 2, 3].map(i => `<h2 id="end-${i}">End ${i}</h2><p>Short.</p>`).join('');
const bodies = { 'toc-end': ending, 'toc-fixture': fixture, 'toc-short': short, 'toc-tables': tables, 'toc-nested': nested };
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
    const name = url.pathname.match(/\/(toc-\w+)\.html$/)?.[1];
    if (name in bodies) {
      const body = bodies[name];
      // As the layout does (t1509): the closed box from four headings on, counted in the markup, else the hidden host.
      const count = (body.match(/<h[23]\b/g) || []).length;
      const host = count >= 4
        ? `<div class="post-toc wrap" data-post-toc><details inert><summary>On this page<span class="post-toc-count"> · ${count} sections</span></summary></details></div>`
        : '<div class="post-toc wrap" data-post-toc hidden></div>';
      return request.respond({ status: 200, contentType: 'text/html', body: template
        .replace(/<div class="post-toc wrap" data-post-toc[\s\S]*?<\/div>(?=\s*<div class="prose wrap">)/, host)
        .replace(/(<div class="prose wrap">)[\s\S]*?(?=<\/div>\s*<footer class="post-foot)/, '$1' + body) });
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
// The marked section's ID, after pending scroll events and animation frames.
async function marked(page) {
  return page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const links = document.querySelectorAll('.post-toc a[aria-current]');
    if (links.length > 1 || (links[0] && links[0].getAttribute('aria-current') !== 'location')) return 'invalid marking';
    return links[0] ? decodeURIComponent(links[0].hash.slice(1)) : null;
  });
}
// A chosen section is marked when the scroll has settled, and then stays.
async function chosenIs(page, id, message) {
  await new Promise(resolve => setTimeout(resolve, 350));
  await page.waitForFunction(id => decodeURIComponent(document.querySelector('.post-toc a[aria-current]')?.hash.slice(1) || '') === id, { timeout: 5000 }, id)
    .catch(async () => assert.equal(await marked(page), id, message));
}
const setText = async (page, percent) => {
  const client = await page.createCDPSession();
  await client.send('Page.setFontSizes', { fontSizes: { standard: 16 * percent / 100, fixed: Math.round(13 * percent / 100) } });
};
const scheme = (page, value) => page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
// Colours at both edges of a table's painted background, with its content hidden.
// A capture right after a scroll can show the previous position, so a mismatch is captured again.
async function edges(page, table, left, expected) {
  let state;
  for (let i = 0; i < 6; i++) {
    state = await capture(page, table, left);
    if (expected(state)) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return state;
}
async function capture(page, table, left) {
  await table.evaluate((el, left) => { el.scrollLeft = left; el.scrollIntoView({ block: 'center', behavior: 'instant' }); }, left);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const data = await table.screenshot({ encoding: 'base64' });
  return page.evaluate(async data => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3).map(Number);
    const y = Math.floor(image.height / 2);
    // Most a channel differs from the page background, over the shadow's 12px.
    const differs = from => Math.max(...Array.from({ length: 12 }, (_, i) => {
      const pixel = context.getImageData(from + i, y, 1, 1).data;
      return Math.max(...bg.map((value, channel) => Math.abs(value - pixel[channel])));
    }));
    return { left: differs(1), right: differs(image.width - 13) };
  }, data);
}
try {
  for (const width of [390, 768, 1280]) {
    const { page, errors } = await newPage(width, true, true);
    await page.goto(real, { waitUntil: 'networkidle2' });
    const ids = await page.$$eval('.post-toc a', links => links.map(a => decodeURIComponent(a.hash.slice(1))));
    assert.equal(await page.$eval('.post-toc summary', el => el.textContent), `On this page · ${ids.length} sections`);
    assert.equal(await marked(page), null, 'nothing is marked before the first section');
    const y = await page.$$eval('.post-toc a', links => links.map(a => document.getElementById(decodeURIComponent(a.hash.slice(1))).getBoundingClientRect().top + scrollY));
    for (const i of [0, 2, 4, 3]) {
      await scrollToY(page, y[i] - 80);
      assert.equal(await marked(page), ids[i], `${width}px section ${i}`);
      assert.equal(await page.$eval('.post-toc details', el => el.open), false, 'reading never opens the list');
    }
    // Back up at the list, passing the earlier sections: it still shows where the reader was.
    await scrollToY(page, y[4] - 75);
    await new Promise(resolve => setTimeout(resolve, 400)); // images coming into view can change the page height
    await scrollToY(page, y[4] - 70);
    for (const i of [3, 2, 1, 0]) { await scrollToY(page, y[i] - 80); assert.equal(await marked(page), ids[i]); }
    await scrollToY(page, 0);
    assert.equal(await marked(page), ids[4], 'last read section at the list');
    await page.click('.post-toc summary');
    for (const value of ['light', 'dark']) {
      await scheme(page, value);
      const look = await page.evaluate(async () => {
        const link = document.querySelector('.post-toc a[aria-current]'), other = document.querySelector('.post-toc a:not([aria-current])');
        await Promise.all(link.getAnimations().map(animation => animation.finished));
        const luminance = color => {
          const c = color.match(/[\d.]+/g).slice(0, 3).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
          return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
        };
        const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + .05) / (lo + .05); };
        const style = getComputedStyle(link), card = getComputedStyle(document.querySelector('.post-toc details')).backgroundColor;
        const rect = link.getBoundingClientRect();
        return { text: contrast(style.color, card), bar: contrast(style.borderLeftColor, card), width: style.borderLeftWidth,
          weight: +style.fontWeight, otherWeight: +getComputedStyle(other).fontWeight, otherWidth: getComputedStyle(other).borderLeftWidth,
          visible: rect.height > 0 && rect.left >= 0 && rect.right <= innerWidth };
      });
      assert(look.text >= 4.5 && look.bar >= 3 && look.width === '3px' && look.otherWidth === '0px' && look.weight > look.otherWeight && look.visible, `${value} marking: ${JSON.stringify(look)}`);
      if (shots) await page.screenshot({ path: `${shots}/${width}-marked-${value}.png` });
    }
    // Moving the marking must not move the page or the open list's links.
    const boxes = () => page.$$eval('.post-toc details, .post-toc a', els => els.map(el => { const r = el.getBoundingClientRect(); return [r.top + scrollY, r.height]; }));
    const before = await boxes();
    const now = await page.$$eval('.post-toc a', links => links.map(a => document.getElementById(decodeURIComponent(a.hash.slice(1))).getBoundingClientRect().top + scrollY));
    const top = (await scrollToY(page, now[1] - 80)).y;
    assert.equal(await marked(page), ids[1]);
    assert.equal(await page.evaluate(() => scrollY), top, 'marking does not scroll the page');
    assert.deepEqual(await boxes(), before, 'marking does not move the list');
    await scrollToY(page, 0);
    await page.click(`.post-toc a[href="#${encodeURIComponent(ids[3])}"]`);
    assert.equal(await page.$eval('.post-toc details', el => el.open), false);
    await checkTarget(page, ids[3]);
    assert.equal(await marked(page), ids[3], 'a chosen section is marked');
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px active section below 87.5rem: follows reading, kept at the list, contrast, no shift, count`);
    await page.close();
  }
  {
    // Large text in a short window: the heading lands below 30% of the height and still counts.
    const { page, errors } = await newPage(844, true, true);
    await setText(page, 200);
    await page.setViewport({ width: 844, height: 390 });
    const id = 'warm-starting-three-new-worlds-in-1800-steps-each';
    await page.goto(real + '#' + id, { waitUntil: 'networkidle2' });
    assert(await page.evaluate(id => document.getElementById(id).getBoundingClientRect().top > innerHeight * .3, id), 'case reaches the short-window limit');
    assert.equal(await marked(page), id);
    assert.deepEqual(errors, []);
    console.log('PASS 844x390px at 200% text: a linked section is marked');
    await page.close();
  }
  {
    // A chosen section is marked even with a subsection just below, and a resize updates the marking.
    const { page, errors } = await newPage(390, true, true);
    await page.goto(new URL('toc-nested.html', base).href, { waitUntil: 'networkidle2' });
    await page.click('.post-toc summary');
    await page.click('.post-toc a[href="#part-3"]');
    await checkTarget(page, 'part-3');
    assert(await page.evaluate(() => document.getElementById('sub-3').getBoundingClientRect().top < innerHeight * .3), 'the subsection is close');
    assert.equal(await marked(page), 'part-3');
    await scrollToY(page, 0);
    assert.equal(await marked(page), 'part-3', 'the chosen section is kept at the list');
    // Entering the wide layout brings the marked link into the margin list, also when the section is the same.
    await page.setViewport({ width: 1280, height: 844 });
    await page.goto(new URL('toc-nested.html#part-25', base).href, { waitUntil: 'networkidle2' });
    await checkTarget(page, 'part-25');
    assert.equal(await marked(page), 'part-25');
    await page.setViewport({ width: 1440, height: 844 });
    await page.waitForFunction(() => document.querySelector('.post-toc details').open);
    await marked(page);
    assert(await page.evaluate(() => {
      const link = document.querySelector('.post-toc a[aria-current]').getBoundingClientRect(), box = document.querySelector('.post-toc').getBoundingClientRect();
      return link.top >= box.top && link.bottom <= box.bottom;
    }), 'marked link in view in the margin list');
    // Text that is laid out anew can move the chosen heading away; then the mark follows the text.
    await page.setViewport({ width: 1440, height: 844 });
    await page.goto(new URL('toc-nested.html#part-10', base).href, { waitUntil: 'networkidle2' });
    await chosenIs(page, 'part-10', 'chosen by the address');
    await page.evaluate(() => {
      document.documentElement.style.overflowAnchor = 'none';
      document.querySelectorAll('.prose p').forEach(p => { p.style.minHeight = '40px'; });
      dispatchEvent(new Event('resize'));
    });
    assert(await page.$eval('#part-10', el => el.getBoundingClientRect().bottom < 0), 'the chosen heading left the window');
    assert.notEqual(await marked(page), 'part-10', 'no mark on a section that is out of view');
    // The browser keeping the text in place after a layout change is not reading.
    await page.setViewport({ width: 390, height: 844 });
    await page.goto(new URL('toc-nested.html', base).href, { waitUntil: 'networkidle2' });
    await page.click('.post-toc summary');
    await page.click('.post-toc a[href="#part-10"]');
    await chosenIs(page, 'part-10', 'chosen');
    await page.evaluate(() => {
      document.documentElement.style.overflowAnchor = 'none';
      document.querySelector('.prose').style.paddingBottom = '61px';
      scrollBy({ top: document.getElementById('sub-10').getBoundingClientRect().top - 60, behavior: 'instant' });
    });
    assert.equal(await marked(page), 'sub-10');
    await scrollToY(page, 0);
    assert.equal(await marked(page), 'part-10', 'a layout adjustment is not remembered as reading');
    await page.setViewport({ width: 1440, height: 844 });
    await page.goto(new URL('toc-nested.html#part-25', base).href, { waitUntil: 'networkidle2' });
    // In the margin the line is 30% of the height: a lower window moves it past the subsection.
    await page.evaluate(() => scrollBy({ top: document.getElementById('sub-20').getBoundingClientRect().top - 200, behavior: 'instant' }));
    assert.equal(await marked(page), 'sub-20');
    await page.setViewport({ width: 1440, height: 450 });
    await page.waitForFunction(() => decodeURIComponent(document.querySelector('.post-toc a[aria-current]').hash) === '#part-20', { timeout: 5000 });
    assert.deepEqual(errors, []);
    console.log('PASS nested sections: chosen section, entering the wide layout, height-only resize');
    await page.close();
  }
  {
    // A tall screen cannot bring the last headings to the reading line. The chosen one is still marked.
    const { page, errors } = await newPage(1024, true, true);
    await page.setViewport({ width: 1024, height: 1366 });
    await page.goto(new URL('toc-end.html', base).href, { waitUntil: 'networkidle2' });
    await page.addStyleTag({ content: '.post-foot, .site-foot { display: none !important; }' });
    for (const id of ['end-2', 'end-3', 'end-1']) {
      await scrollToY(page, 0);
      await page.click('.post-toc summary');
      await page.click(`.post-toc a[href="#${id}"]`);
      await chosenIs(page, id, 'an unreachable chosen section');
      // Comments that load make the page longer without moving the text.
      await page.$eval('.prose', el => { el.style.paddingBottom = '300px'; });
      await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(await marked(page), id, 'a longer page keeps it');
      await page.$eval('.prose', el => { el.style.paddingBottom = ''; });
      assert(await page.evaluate(id => document.getElementById(id).getBoundingClientRect().top > innerHeight * .3, id), 'the case is unreachable');
      await scrollToY(page, 0);
      assert.equal(await marked(page), id, 'kept at the list');
    }
    // An interrupted jump is forgotten.
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await page.click('.post-toc summary');
    await page.click('.post-toc a[href="#end-2"]');
    await new Promise(resolve => setTimeout(resolve, 60));
    await page.keyboard.press('Home');
    await page.waitForFunction(() => scrollY === 0, { timeout: 5000 });
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.equal(await page.evaluate(() => scrollY), 0, 'the jump was interrupted');
    await scrollToY(page, await page.evaluate(() => document.documentElement.scrollHeight));
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.equal(await marked(page), 'end-3', 'reading to the end marks the last section');
    // In the margin list a choice goes before the end of the page too.
    await page.setViewport({ width: 1440, height: 1800 });
    for (const id of ['end-1', 'end-2', 'end-3']) {
      await page.click(`.post-toc a[href="#${id}"]`);
      await chosenIs(page, id, 'chosen in the margin list');
    }
    assert.deepEqual(errors, []);
    console.log('PASS 1024x1366px: sections too near the end of the page to reach the reading line');
    await page.close();
  }
  for (const [width, percent] of [[320, 100], [360, 100], [390, 100], [390, 125], [320, 200]]) {
    // The count never makes the box taller than the heading alone.
    const { page, errors } = await newPage(width, true, true);
    if (percent !== 100) await setText(page, percent);
    await page.goto(new URL('toc-nested.html', base).href, { waitUntil: 'networkidle2' });
    const height = () => page.$eval('.post-toc', el => el.getBoundingClientRect().height);
    const withCount = await height();
    await page.addStyleTag({ content: '.post-toc-count { display: none !important; }' });
    assert.equal(withCount, await height(), `${width}px ${percent}%: count on the same line`);
    assert.deepEqual(errors, []);
    await page.close();
  }
  for (const [width, percent] of [[390, 100], [320, 100], [390, 200], [320, 200], [768, 100], [1440, 100]]) {
    // Tables that scroll sideways have a shadow only where more columns wait.
    const { page, errors } = await newPage(width, true, true);
    if (percent !== 100) await setText(page, percent);
    let wide = 0, fits = 0;
    for (const path of [real, new URL('2026/12/23/sir-avatar.html', base).href, new URL('toc-tables.html', base).href]) {
      await page.goto(path, { waitUntil: 'networkidle2' });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'no sideways page scroll');
      await page.addStyleTag({ content: '.prose table * { visibility: hidden !important; border-color: transparent !important; } .site-head, .back-to-top { visibility: hidden !important; }' });
      for (const value of ['light', 'dark']) {
        await scheme(page, value);
        for (const table of await page.$$('.prose table')) {
          const extra = await table.evaluate(el => el.scrollWidth - el.clientWidth);
          const run = `${width}px ${percent}% ${value}, ${extra}px hidden`;
          const wanted = await table.evaluate(el => el.dataset.extra);
          if (wanted) assert(Math.abs(extra - wanted) <= 1, `${run}: fixture wanted ${wanted}`);
          const start = await edges(page, table, 0, state => state.left <= 1 && (extra <= 1 ? state.right <= 1 : state.right >= 8));
          assert(start.left <= 1, `${run}: no shadow at the start ${JSON.stringify(start)}`);
          if (extra <= 1) { assert(start.right <= 1, `${run}: a table that fits has no shadow ${JSON.stringify(start)}`); fits++; continue; }
          assert(start.right >= 8, `${run}: shadow towards more columns ${JSON.stringify(start)}`);
          // Each cover hides its 12px shadow until the table has moved that far from the end.
          const least = extra >= 24 ? 8 : 2;
          const middle = await edges(page, table, extra / 2, state => extra < 12 || (state.left >= least && state.right >= least));
          assert(extra < 12 || (middle.left >= least && middle.right >= least), `${run}: shadows on both sides ${JSON.stringify(middle)}`);
          const end = await edges(page, table, extra, state => state.right <= 1 && state.left >= 8);
          assert(end.right <= 1 && end.left >= 8, `${run}: shadow only back towards the start ${JSON.stringify(end)}`);
          wide++;
        }
      }
    }
    assert(fits >= 2 && wide >= 4, 'at least the fixture tables');
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px ${percent}% text: table edges, ${wide} scrolling and ${fits} fitting views, light and dark`);
    await page.close();
  }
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
    assert.equal(await page.$eval('.post-toc-count', el => getComputedStyle(el).display), 'none', 'no count beside the open list');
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
    await page.waitForFunction(() => !document.querySelector('.post-toc details').open);
    // The new width moves the text, so which section it is can differ.
    assert((await page.$$eval('.post-toc a', links => links.map(a => decodeURIComponent(a.hash.slice(1))))).includes(await marked(page)), 'a section is marked in the narrow layout');
    assert.deepEqual(errors, []);
    console.log('PASS 1440px sticky open contents in the margin, stays open on click, active section; collapses again at 1280px, still marked');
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
      // Without JavaScript the box that the layout renders is not shown (t1509).
      assert(await page.$eval('[data-post-toc]', el => !el.getClientRects().length));
      await checkTarget(page, 'how-one-geometry-stream-feeds-four-worlds', false);
      assert.equal(await page.$$eval('.prose h2, .prose h3', els => els.length), 7);
      assert(await page.$eval('.progress', el => getComputedStyle(el).display === 'none'));
    }
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px short article${js ? ', exact fit below the header' : ', no-JS real article and old anchor'}`);
    await page.close();
  }
} finally { await browser.close(); }
