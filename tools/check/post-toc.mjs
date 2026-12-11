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
<aside><h2>Aside excluded</h2></aside><h2 hidden>Hidden excluded</h2>`;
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
}
try {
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
      await page.keyboard.press('Tab');
      assert(await page.evaluate(() => document.activeElement.matches('.post-toc a')));
      assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
      assert(await page.$$eval('.post-toc a', links => links.every(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })));
      if (shots) await page.screenshot({ path: `${shots}/${width}-${path.includes('toc-fixture') ? 'fixture' : 'real'}.png` });
      await page.keyboard.press('Enter');
      const first = state.links[0].id;
      assert.equal(await page.evaluate(() => document.activeElement.id), first);
      await checkTarget(page, first);
      await page.focus('.post-toc summary');
      await page.keyboard.press('Space');
      assert.equal(await page.$eval('.post-toc details', el => el.open), false);
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}px ${path.includes('toc-fixture') ? 'fixture IDs/labels' : 'real long article'}: folding, keyboard, focus, bounds`);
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
    if (shots) await page.screenshot({ path: `${shots}/1440-sidebar.png` });
    await page.setViewport({ width: 1280, height: 844 });
    await page.waitForFunction(() => !document.querySelector('.post-toc details').open && !document.querySelector('.post-toc a[aria-current]'));
    assert.deepEqual(errors, []);
    console.log('PASS 1440px sticky open contents in the margin, active section; collapses again at 1280px');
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
  for (const js of [true, false]) {
    const { page } = await newPage(390, js);
    await page.goto(new URL('toc-short.html#short-anchor', base).href, { waitUntil: 'networkidle2' });
    assert(await page.$eval('[data-post-toc]', el => el.hidden && !el.children.length));
    assert.equal(await page.$eval('.prose h3', el => el.id), '');
    if (!js) {
      await page.goto(real + '#how-one-geometry-stream-feeds-four-worlds', { waitUntil: 'networkidle2' });
      assert(await page.$eval('[data-post-toc]', el => el.hidden));
      await checkTarget(page, 'how-one-geometry-stream-feeds-four-worlds', false);
      assert.equal(await page.$$eval('.prose h2, .prose h3', els => els.length), 7);
    }
    console.log(`PASS short article${js ? '' : ', no-JS real article and old anchor'}`);
    await page.close();
  }
} finally { await browser.close(); }
