import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
const base = new URL(process.argv[2] || 'http://127.0.0.1:18772/log/');
// Every registered series with its published parts in reading order.
const series = {
  'Iron Tide': ['2026/07/19/one-week-at-full-sail.html', '2026/07/20/the-long-watch.html', '2026/07/21/the-deep-end.html', '2026/07/22/the-shallows.html', '2026/07/24/the-glass-falls.html', '2026/07/27/the-engine-room.html', '2026/07/28/the-agent-points-the-camera.html', '2026/07/29/the-wind-has-an-opinion.html', '2026/08/15/the-sea-gets-its-close-up.html'],
  'Noatun Neural': ['2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html', '2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html', '2026/12/10/one-engine-four-worlds.html'],
  'Building an AI Avatar': ['2026/12/20/local-open-source-ai-avatar.html', '2026/12/23/sir-avatar.html'],
  'Games inside Armada': ['2026/12/23/twenty-games-for-a-decided-battle.html', '2026/12/24/two-games-i-dont-understand.html']
};
const chain = series['Iron Tide'];
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });
const shots = process.env.SERIES_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
try {
  for (const [name, chain] of Object.entries(series)) {
    for (let index = 0; index < chain.length; index++) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.setViewport({ width: index % 2 ? 1280 : 390, height: 844 });
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      await page.goto(new URL(chain[index], base).href, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.post-series');
      assert.match(await page.$eval('.series-heading', el => el.textContent), new RegExp(`${name}.*Part ${index + 1} of ${chain.length}`));
      assert.equal(await page.$eval('.post-series details', el => el.open), false);
      const links = await page.$$eval('.post-series ol a', els => els.map(el => el.href));
      assert.deepEqual(links, chain.map(path => new URL(path, base).href));
      assert.equal(await page.$eval('.post-series [aria-current="page"]', el => el.href), page.url());
      for (const [rel, target] of [['prev', chain[index - 1]], ['next', chain[index + 1]]]) {
        assert.deepEqual(await page.$$eval(`.post-series [rel="${rel}"]`, els => els.map(el => el.href)), target ? [new URL(target, base).href] : []);
      }
      // The global pager keeps only Older/Newer links that the series does not already offer.
      const seriesTargets = await page.$$eval('.post-series [rel]', els => els.map(el => el.href));
      const pagerTargets = await page.$$eval('.post-foot > .pager[aria-label="More posts"] a', els => els.map(el => el.href));
      assert(pagerTargets.every(href => !seriesTargets.includes(href)), `pager repeats series: ${pagerTargets}`);
      const cards = await page.$$eval('.read-next a.card', els => els.map(el => el.href));
      assert(cards.every(href => !links.includes(href) && !pagerTargets.includes(href)), `Read next repeats the series or pager: ${cards}`);
      assert.equal(await page.$$eval('.post-foot > .pager', els => els.every(el => el.querySelector('a'))), true, 'no empty pager');
      assert.match(await page.$eval('.post-head .meta .series-pos', el => el.textContent), new RegExp(`${name}, part ${index + 1} of ${chain.length}`));
      assert.equal(await page.$eval('.post-head .series-pos a', el => el.getAttribute('href')), '#post-series');
      assert.equal(await page.$eval('#post-series', el => el.matches('nav.post-series')), true);
      assert(await page.$$eval('.post-toc a', links => links.every(el => document.querySelector('.prose').contains(document.getElementById(decodeURIComponent(el.hash.slice(1)))))));
      await page.focus('.post-series summary');
      await page.keyboard.press('Enter');
      assert(await page.$eval('.post-series details', el => el.open));
      await page.keyboard.press('Tab');
      assert(await page.evaluate(() => document.activeElement.matches('.post-series ol a')));
      assert(await page.$$eval('.post-series a, .post-series summary', els => els.every(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })));
      if (shots && (chain.length < 9 || [0, 3, 8].includes(index))) {
        await page.$eval('.post-series', el => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
        await page.waitForFunction(() => { const r = document.querySelector('.post-series summary').getBoundingClientRect(); return r.top >= 50 && r.bottom <= innerHeight; });
        await page.screenshot({ path: `${shots}/${name.toLowerCase().replaceAll(' ', '-')}-${index + 1}.png` });
      }
      assert.deepEqual(errors, []);
      console.log(`PASS ${name} part ${index + 1}: real title/URL chain, deduplicated pager, head position, TOC exclusion, keyboard and bounds`);
      await page.close();
    }
  }
  const page = await browser.newPage();
  await page.setViewport({ width: 320, height: 700 });
  await page.setJavaScriptEnabled(false);
  await page.goto(new URL(chain[0], base).href, { waitUntil: 'domcontentloaded' });
  await page.focus('.post-series summary'); await page.keyboard.press('Space');
  assert(await page.$eval('.post-series details', el => el.open));
  // log.css scrolls smoothly unless reduced motion is asked for, and this no-JS view keeps
  // that default. Puppeteer's click scrolls the far-down Next link into view and then clicks
  // a point the still-moving page has left: under load the click missed in 4 of 20 runs (t361).
  // Bring the link into view instantly first, then wait for the navigation itself.
  await page.$eval('.post-series [rel="next"]', el => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.click('.post-series [rel="next"]')]);
  assert.equal(page.url(), new URL(chain[1], base).href);
  assert.match(await page.$eval('.series-heading', el => el.textContent), new RegExp(`Part 2 of ${chain.length}`));
  await page.goto(new URL('2026/11/24/image-forge.html', base).href, { waitUntil: 'domcontentloaded' });
  assert.equal((await page.$$('.post-series')).length, 0);
  console.log('PASS 320px no-JS native details and following Next; unrelated article has no series');
  await page.close();

  // .series-links and .pager stack by text size (35rem = 560px at 100% text, t894).
  for (const [name, path, selector] of [
    ['series-links', chain[6], '.series-links'],
    ['pager', '2026/12/03/corecad.html', '.post-foot > .pager']
  ]) {
    const p = await browser.newPage();
    const client = await p.createCDPSession();
    await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await p.goto(new URL(path, base).href, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector(selector);
    for (const [width, percent, columns] of [[560, 100, 1], [561, 100, 2], [768, 100, 2], [768, 200, 1], [840, 150, 1], [841, 150, 2], [1120, 200, 1], [1121, 200, 2]]) {
      const standard = 16 * percent / 100;
      await client.send('Page.setFontSizes', { fontSizes: { standard, fixed: Math.round(13 * percent / 100) } });
      await p.setViewport({ width, height: 900 });
      await p.$eval(selector, el => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
      const boxes = await p.$$eval(`${selector} a`, els => els.map(el => {
        const r = el.getBoundingClientRect();
        return { left: Math.round(r.left), right: r.right, top: r.top, bottom: r.bottom };
      }));
      assert.equal(boxes.length, 2, `${name} ${width}px ${percent}%: expected prev and next links`);
      assert.equal(new Set(boxes.map(b => b.left)).size, columns, `${name} ${width}px ${percent}%: expected ${columns} column(s)`);
      if (columns === 1) assert(boxes[1].top >= boxes[0].bottom - 1, `${name} ${width}px ${percent}%: links should stack`);
      else assert(Math.abs(boxes[0].top - boxes[1].top) < 2, `${name} ${width}px ${percent}%: links should share a row`);
      assert(boxes.every(b => b.left >= 0 && b.right <= width + 1), `${name} ${width}px ${percent}%: links within viewport`);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${name} ${width}px ${percent}%: no horizontal scroll`);
      if (shots && width === 768 && percent === 200) await (await p.$(selector)).screenshot({ path: `${shots}/${name}-768-text-200.png` });
    }
    console.log(`PASS ${name}: stacks at <=35rem (560px at 100%, 768/1120px at 200%, 840px at 150%)`);
    await p.close();
  }
} finally { await browser.close(); }
