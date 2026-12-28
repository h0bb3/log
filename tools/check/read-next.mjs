// Browser check of "Read next" on real articles: 1-3 cards before the comments,
// never the article itself or a part of its own series, images load, no
// horizontal scroll at 390 px, one column with whole titles at 768 px and
// 200% text, light and dark, hidden in print, no-JS identical,
// and an article without tags has no section at all.
//
//   node tools/check/read-next.mjs [base-URL]     READ_NEXT_SCREENSHOT_DIR saves views
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const shots = process.env.READ_NEXT_SCREENSHOT_DIR;
const articles = [
  ['four-worlds', '2026/12/10/one-engine-four-worlds.html'],
  ['deep-end', '2026/07/21/the-deep-end.html'],  // Iron Tide part: its series is excluded
  ['two-games', '2026/12/24/two-games-i-dont-understand.html'],  // its series neighbour shares every tag
  ['plasma', '2025/09/15/plasma.html'],
];
const untagged = '2026/01/24/ralph-wiggum-loops.html';
if (shots) await mkdir(shots, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });

async function open(path, { width, scheme = 'light', js = true }) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setJavaScriptEnabled(js);
  await page.setViewport({ width, height: 900 });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.goto(new URL(path, base).href, { waitUntil: 'domcontentloaded' });
  return { page, errors };
}

const facts = () => {
  const section = document.querySelector('.read-next');
  if (!section) return null;
  const cards = [...section.querySelectorAll('a.card')];
  const box = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top + scrollY, bottom: r.bottom + scrollY, height: r.height }; };
  return {
    inFooter: section.parentElement.matches('article.post > footer.post-foot'),
    beforeComments: !!(section.compareDocumentPosition(document.getElementById('comments')) & Node.DOCUMENT_POSITION_FOLLOWING),
    afterSeries: !document.getElementById('post-series') || !!(document.getElementById('post-series').compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING),
    heading: section.querySelector('h2')?.textContent.trim(),
    label: document.getElementById(section.getAttribute('aria-labelledby'))?.textContent.trim(),
    hrefs: cards.map(a => a.href),
    titles: cards.map(a => a.querySelector('h3')?.textContent.trim()),
    series: [...document.querySelectorAll('#post-series a[href]')].map(a => a.href).filter(h => !h.includes('#')),
    pager: [...document.querySelectorAll('.pager a')].map(a => a.href),
    canonical: document.querySelector('link[rel=canonical]')?.href,
    boxes: cards.map(box),
    thumbs: cards.map(a => { const img = a.querySelector('.thumb img'); return img ? { src: img.currentSrc || img.src, ok: img.complete && img.naturalWidth > 0, lazy: img.loading } : null; }),
    overflow: document.scrollingElement.scrollWidth - innerWidth,
    tocHasIt: !!document.querySelector('.post-toc a[href="#read-next-title"]'),
    colors: { text: getComputedStyle(cards[0]).color, card: getComputedStyle(cards[0]).backgroundColor },
  };
};

try {
  const seen = {};
  for (const [name, path] of articles) {
    for (const width of [390, 1440]) {
      for (const scheme of ['light', 'dark']) {
        const { page, errors } = await open(path, { width, scheme });
        await page.waitForSelector('.read-next');
        await page.$eval('.read-next', el => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
        await page.waitForFunction(() => [...document.querySelectorAll('.read-next .thumb img')].every(img => img.complete), { timeout: 20000 });
        const f = await page.evaluate(facts);
        const self = new URL(path, base).href;
        assert(f.inFooter && f.beforeComments && f.afterSeries, `${name}: placed after the series box, before comments`);
        assert.equal(f.label, 'Read next');
        assert(f.hrefs.length >= 1 && f.hrefs.length <= 3, `${name}: ${f.hrefs.length} cards`);
        assert.equal(new Set(f.hrefs).size, f.hrefs.length, `${name}: duplicate card`);
        assert(!f.hrefs.includes(self) && !f.hrefs.includes(f.canonical), `${name}: links to itself`);
        assert(f.hrefs.every(h => !f.series.includes(h)), `${name}: repeats its own series`);
        assert(f.pager.every(h => !f.hrefs.includes(h)), `${name}: pager repeats a card`);
        assert(f.titles.every(Boolean));
        assert(f.thumbs.every(t => !t || (t.ok && t.lazy === 'lazy')), `${name}: card image failed ${JSON.stringify(f.thumbs)}`);
        assert(f.overflow <= 0, `${name} ${width}: horizontal scroll ${f.overflow}px`);
        assert(f.boxes.every(b => b.left >= 0 && b.right <= width), `${name} ${width}: card outside viewport`);
        if (width === 1440 && f.boxes.length > 1) assert(f.boxes.every(b => Math.abs(b.top - f.boxes[0].top) < 1), `${name}: desktop cards in one row`);
        if (width === 390) {
          assert(f.boxes.every(b => b.height < 180), `${name}: phone cards stay compact ${f.boxes.map(b => b.height)}`);
          assert(await page.$$eval('.read-next .card h3', els => els.every(el => el.scrollHeight <= el.clientHeight + 1)), `${name}: phone title cut off`);
        }
        assert(!f.tocHasIt, `${name}: Read next entered the TOC`);
        seen[name] ??= {};
        seen[name][scheme] = f.colors;
        if (seen[name].light && seen[name].dark) assert.notDeepEqual(seen[name].light, seen[name].dark, `${name}: dark mode unchanged`);
        if (seen[name].hrefs) assert.deepEqual(f.hrefs, seen[name].hrefs, `${name}: cards differ by viewport/scheme`);
        seen[name].hrefs = f.hrefs;
        if (shots) {
          await page.$eval('.read-next', el => window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 120, behavior: 'instant' }));
          await page.screenshot({ path: `${shots}/${name}-${width}-${scheme}.png` });
        }
        // Print: the section is not part of the printed article.
        await page.emulateMediaType('print');
        assert.equal(await page.$eval('.read-next', el => getComputedStyle(el).display), 'none', `${name}: shown in print`);
        assert.deepEqual(errors, []);
        console.log(`PASS ${name} ${width}px ${scheme}: ${f.hrefs.length} cards (${f.titles.join(' | ')}), no self/series/pager repeat, images, bounds, print hidden`);
        await page.close();
      }
    }
    const { page } = await open(path, { width: 390, js: false });
    assert.deepEqual(await page.$$eval('.read-next a.card', els => els.map(el => el.href)), seen[name].hrefs, `${name}: no-JS differs`);
    await page.close();
    console.log(`PASS ${name}: same cards without JavaScript`);
  }
  // The cards stack by the room for text, not by pixels alone (t835).
  for (const [width, percent, columns] of [[600, 100, 1], [601, 100, 3], [768, 100, 3], [768, 200, 1], [900, 150, 1], [960, 200, 1]]) {
    const { page } = await open(articles[1][1], { width });
    const client = await page.createCDPSession();
    await client.send('Page.setFontSizes', { fontSizes: { standard: 16 * percent / 100, fixed: Math.round(13 * percent / 100) } });
    await page.$eval('.read-next', el => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    const lefts = await page.$$eval('.read-next a.card', els => els.map(el => el.getBoundingClientRect().left));
    assert.equal(lefts.length, 3);
    assert.equal(new Set(lefts).size, columns, `${width}px ${percent}%: ${columns} column(s) of cards`);
    if (columns === 1) assert(await page.$$eval('.read-next .card h3', els => els.every(el => el.scrollHeight <= el.clientHeight + 1)), `${width}px ${percent}%: title cut off`);
    if (shots) await (await page.$('.read-next')).screenshot({ path: `${shots}/deep-end-${width}-text-${percent}.png` });
    await page.close();
    console.log(`PASS deep-end ${width}px ${percent}% text: ${columns === 1 ? 'one column with whole titles' : 'three columns'}`);
  }
  const { page } = await open(untagged, { width: 390 });
  assert.equal((await page.$$('.read-next')).length, 0, 'untagged article shows an empty Read next');
  await page.close();
  console.log('PASS untagged article: no Read next section at all');
} finally {
  await browser.close();
}
