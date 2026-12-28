import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
const base = new URL(process.argv[2] || 'http://127.0.0.1:18772/log/');
const output = process.env.PRINT_ARTIFACT_DIR || '/tmp/log-post-print';
await mkdir(output, { recursive: true });
const posts = [
  ['code', '2024/07/31/python-and-solana.html'],
  ['table', '2026/11/24/image-forge.html'],
  ['comparison', '2026/12/10/one-engine-four-worlds.html']
];
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });
const manifest = [];
async function open(path, width = 1280, js = true) {
  const page = await browser.newPage();
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (/^https?:/.test(r.url())) requests.push({ url: r.url(), type: r.resourceType() }); });
  await page.setViewport({ width, height: 900 });
  await page.setJavaScriptEnabled(js);
  await page.evaluateOnNewDocument(() => {
    window.printPlayCalls = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) { window.printPlayCalls++; return play.apply(this, args); };
  });
  await page.goto(new URL(path, base).href, { waitUntil: 'networkidle2' });
  return { page, errors, requests };
}
async function screenState(page) {
  return page.evaluate(() => {
    const title = document.querySelector('.post-head h1').getBoundingClientRect();
    const prose = document.querySelector('.prose').getBoundingClientRect();
    return { title: [title.x, title.y, title.width, title.height], prose: [prose.x, prose.y, prose.width, prose.height],
      posters: [...document.querySelectorAll('.print-media')].map(el => getComputedStyle(el).display),
      pre: [...document.querySelectorAll('.prose pre')].map(el => getComputedStyle(el).whiteSpace) };
  });
}
try {
  for (const [name, path] of posts) {
    const { page, errors, requests } = await open(path);
    const before = await screenState(page);
    assert(before.posters.every(value => value === 'none'));
    // Read next thumbnails (t282) are the page's own images too; only comparison alternatives are foreign.
    const originalImages = await page.$$eval('.prose img:not(.print-poster), .read-next img', imgs => imgs.map(img => img.src));
    const permittedPosters = await page.$$eval('.print-poster', imgs => imgs.map(img => img.src));
    const mediaBefore = requests.filter(r => r.type === 'media').length;
    const playsBefore = await page.evaluate(() => window.printPlayCalls);
    await page.emulateMediaType('print');
    assert(await page.$$eval('.site-head, .progress, .post-foot, .post-code-bar, .cmp-bar, .cmp-knob, .youtube-player, video, iframe', els => els.every(el => getComputedStyle(el).display === 'none')));
    assert(await page.$$eval('.prose pre', els => els.every(el => getComputedStyle(el).whiteSpace === 'pre-wrap' && el.scrollWidth <= el.clientWidth + 1)), 'code wraps without horizontal clipping');
    assert(await page.$$eval('.prose table', els => els.every(el => getComputedStyle(el).display === 'table' && el.scrollWidth <= el.clientWidth + 1 && getComputedStyle(el).backgroundImage === 'none')), 'tables fit, without scroll shadows');
    assert(await page.$$eval('.cmp-stage', stages => stages.every(stage => {
      const before = stage.querySelector('.cmp-before').getBoundingClientRect();
      const after = stage.querySelector('img:not(.cmp-before)').getBoundingClientRect();
      return before.height > 0 && after.height > 0 && before.bottom <= after.top && getComputedStyle(stage.querySelector('.cmp-before')).clipPath === 'none';
    })), 'both comparison images survive, in label order');
    const expected = await page.evaluate(() => {
      const result = [];
      for (const root of document.querySelectorAll('.post-head h1, .post-head time, .post-head .dek, .prose')) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode, parent = node.parentElement;
          if (!node.textContent.trim() || parent.closest('script, style, button')) continue;
          let visible = true;
          for (let el = parent; el; el = el.parentElement) if (getComputedStyle(el).display === 'none') visible = false;
          if (visible) result.push(node.textContent);
        }
      }
      return { text: result, labels: [...document.querySelectorAll('.cmp-tag')].map(el => el.textContent),
        images: [...document.querySelectorAll('.prose img')].filter(img => img.getClientRects().length && getComputedStyle(img).display !== 'none').map(img => img.src) };
    });
    for (const format of ['A4', 'Letter']) {
      const filename = `${name}-${format}.pdf`;
      await page.pdf({ path: `${output}/${filename}`, format, printBackground: true, displayHeaderFooter: false });
      manifest.push({ file: filename, ...expected });
    }
    assert.equal(await page.evaluate(() => window.printPlayCalls), playsBefore, 'printing never starts a video');
    assert.equal(requests.filter(r => r.type === 'media').length, mediaBefore, 'no print-triggered video downloads');
    assert(requests.filter(r => r.type === 'image' && new URL(r.url).pathname.includes('/assets/img/')).every(r => originalImages.includes(r.url) || permittedPosters.includes(r.url)), 'no alternative comparison candidates fetched');
    await page.emulateMediaType('screen');
    assert.deepEqual(await screenState(page), before, 'screen geometry and code scrolling restored');
    await page.screenshot({ path: `${output}/${name}-desktop.png` });
    await page.setViewport({ width: 390, height: 844 });
    assert((await screenState(page)).posters.every(value => value === 'none'));
    await page.screenshot({ path: `${output}/${name}-mobile.png` });
    assert.deepEqual(errors, []);
    console.log(`PASS ${name}: A4/Letter PDF, code/table/comparison geometry, media requests, unchanged desktop/mobile`);
    await page.close();
  }
  // The old iframe markup and native video remain usable on screen. Print
  // uses authored/local posters and links even with JavaScript disabled.
  for (const path of ['2026/07/19/one-week-at-full-sail.html', '2026/11/22/noatun-sunken-gardens.html', '2026/12/03/corecad.html']) {
    const { page } = await open(path, 390, false);
    await page.emulateMediaType('print');
    assert((await page.$$('.print-media')).length > 0);
    assert(await page.$$eval('.print-media', blocks => blocks.every(el => getComputedStyle(el).display === 'block' && el.querySelector('img') && /^https:\/\//.test(el.querySelector('a').href))));
    assert(await page.$$eval('.print-video-frame', els => els.every(el => el.getBoundingClientRect().height > 0 && getComputedStyle(el).paddingBottom === '0px')));
    console.log(`PASS no-JS posters/links: ${path}`);
    await page.close();
  }
  await writeFile(`${output}/manifest.json`, JSON.stringify(manifest, null, 2));
} finally { await browser.close(); }
