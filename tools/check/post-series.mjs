import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
const base = new URL(process.argv[2] || 'http://127.0.0.1:18772/log/');
// Every registered series with its published parts in reading order.
const series = {
  'Iron Tide': ['2026/07/19/one-week-at-full-sail.html', '2026/07/20/the-long-watch.html', '2026/07/21/the-deep-end.html', '2026/07/22/the-shallows.html', '2026/07/24/the-glass-falls.html', '2026/07/27/the-engine-room.html', '2026/07/28/the-agent-points-the-camera.html', '2026/07/29/the-wind-has-an-opinion.html', '2026/08/15/the-sea-gets-its-close-up.html'],
  'Noatun Neural': ['2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html', '2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html', '2026/12/10/one-engine-four-worlds.html'],
  'Building an AI Avatar': ['2026/12/20/local-open-source-ai-avatar.html', '2026/12/23/sir-avatar.html'],
  'Games inside Armada': ['2026/12/23/twenty-games-for-a-decided-battle.html', '2026/12/24/two-games-i-dont-understand.html', '2026/12/30/armada-fleet-pure-grind.html']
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
      // Two parts have each other as their one link, and no list of all parts (t1509).
      const listed = chain.length > 2;
      assert.equal((await page.$$('.post-series details')).length, listed ? 1 : 0);
      if (listed) assert.equal(await page.$eval('.post-series details', el => el.open), false);
      const listLinks = await page.$$eval('.post-series ol a', els => els.map(el => el.href));
      assert.deepEqual(listLinks, listed ? chain.map(path => new URL(path, base).href) : []);
      // What the box offers in all: the list, or for two parts the article and its one neighbour (checked by rel below).
      const links = chain.map(path => new URL(path, base).href);
      if (listed) assert.equal(await page.$eval('.post-series [aria-current="page"]', el => el.href), page.url());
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
      if (listed) {
        await page.focus('.post-series summary');
        await page.keyboard.press('Enter');
        assert(await page.$eval('.post-series details', el => el.open));
        await page.keyboard.press('Tab');
        assert(await page.evaluate(() => document.activeElement.matches('.post-series ol a')));
      } else {
        await page.focus('.post-series [rel]');
        assert(await page.evaluate(() => document.activeElement.matches('.post-series .series-links a')));
      }
      assert(await page.$$eval('.post-series a, .post-series summary', els => els.every(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })));
      if (shots && (chain.length < 9 || [0, 3, 8].includes(index))) {
        await page.$eval('.post-series', el => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
        await page.waitForFunction(() => { const r = (document.querySelector('.post-series summary') || document.querySelector('.post-series [rel]')).getBoundingClientRect(); return r.top >= 50 && r.bottom <= innerHeight; });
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

  // Home: the archive's series links and the label on the recent cards (t1465).
  const keys = { 'Iron Tide': 'iron-tide', 'Noatun Neural': 'noatun-neural', 'Building an AI Avatar': 'ai-avatar', 'Games inside Armada': 'armada-games' };
  const labels = new Map(Object.entries(series).flatMap(([name, chain]) => chain.map((path, index) =>
    [new URL(path, base).href, `${name}, part ${index + 1} of ${chain.length}`])));
  for (const js of [true, false]) for (const [width, standard] of [[1440, 16], [1024, 16], [390, 16], [320, 16], [320, 32]]) {
    const p = await browser.newPage();
    const run = `home ${width}px ${standard * 100 / 16}% ${js ? 'JS' : 'no JS'}`;
    await p.setJavaScriptEnabled(js);
    await p.setViewport({ width, height: 844 });
    await (await p.createCDPSession()).send('Page.setFontSizes', { fontSizes: { standard, fixed: standard === 32 ? 26 : 13 } });
    await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await p.goto(base.href, { waitUntil: 'domcontentloaded' });
    const links = await p.$$eval('#archive .series a', els => els.map(el => [el.textContent, el.ariaLabel, el.href]));
    assert.deepEqual(links, Object.entries(series).map(([name, chain]) =>
      [`${name} ${chain.length}`, `${name}, ${chain.length} parts`, new URL(`search.html?series=${keys[name]}`, base).href]), run);
    const problems = await p.evaluate(() => {
      const box = el => el.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      const issues = [];
      for (const el of document.querySelectorAll('.series a')) {
        const link = box(el), count = box(el.querySelector('small'));
        if (link.height < 44 || link.left < 0 || link.right > width || el.scrollWidth > el.clientWidth) issues.push(`link ${el.textContent}`);
        const text = document.createRange();
        text.selectNodeContents(el.firstChild);
        const name = box(text);
        if (count.left < name.right || count.bottom < name.top || count.top > name.bottom) issues.push(`count not beside ${el.textContent}`);
      }
      for (const card of document.querySelectorAll('.latest .card')) {
        const body = box(card.querySelector('.card-body')), date = box(card.querySelector('time')), title = box(card.querySelector('h3'));
        const label = card.querySelector('.card-meta span');
        // The date starts every card at the same place, with or without a label.
        const place = [date.left - body.left, date.top - body.top].map(Math.round).join();
        const first = document.querySelector('.latest .card'), at = [box(first.querySelector('time')), box(first.querySelector('.card-body'))];
        if (place !== [at[0].left - at[1].left, at[0].top - at[1].top].map(Math.round).join()) issues.push(`date moved to ${place}`);
        if (label && (box(label).right > body.right || box(label).bottom > title.top)) issues.push(`label ${label.textContent}`);
      }
      return issues;
    });
    assert.deepEqual(problems, [], run);
    const cards = await p.$$eval('.latest .card', els => els.map(el => [el.href, el.querySelector('.card-meta span')?.textContent ?? '']));
    assert.equal(cards.length, 3);
    for (const [url, label] of cards) assert.equal(label, labels.get(url) ?? '', `${run}: ${url}`);
    await p.close();
  }
  console.log('PASS home: four series links and card labels, 320-1440px and 200% text, with and without JavaScript');
  // The third recent card lies across both columns when there are two: no hole, and no picture over the words (t1492).
  const latest = await browser.newPage();
  const latestClient = await latest.createCDPSession();
  for (const [percent, widths] of [[100, [390, 659, 660, 661, 700, 746, 768, 975, 976, 977, 1000, 1440]], [200, [768, 1307, 1308, 1314, 1320, 1500, 1927, 1928, 1929]]]) {
    await latestClient.send('Page.setFontSizes', { fontSizes: { standard: 16 * percent / 100, fixed: 13 * percent / 100 } });
    for (const width of widths) {
      await latest.setViewport({ width, height: 900 });
      await latest.goto(base.href, { waitUntil: 'domcontentloaded' });
      const issues = await latest.$eval('.latest', el => {
        const box = node => node.getBoundingClientRect(), cards = [...el.children], grid = box(el), out = [];
        for (const card of cards) {
          const a = box(card.querySelector('.thumb')), b = box(card.querySelector('.card-body')), c = box(card);
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push('picture over the words');
          if (a.right > c.right + 1 || a.bottom > c.bottom + 1) out.push('picture outside its card');
        }
        if (Math.abs(box(cards.at(-1)).right - grid.right) > 1) out.push('hole after the last card');
        return out;
      });
      assert.deepEqual(issues, [], `recent cards at ${width}px, ${percent}% text`);
    }
  }
  await latest.close();
  console.log('PASS home: recent cards leave no hole and keep pictures off the words, at 100% and 200% text');
  const small = await browser.newPage();
  await small.setViewport({ width: 320, height: 568 });
  await (await small.createCDPSession()).send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  await small.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await small.goto(new URL('#archive', base).href, { waitUntil: 'load' });
  await small.focus('.archive-actions a');
  const jumps = await small.$$eval('.series a, .years a', els => els.length);
  let previous = '';
  for (let index = 0; index < jumps; index++) {
    do await small.keyboard.press('Tab'); while (await small.evaluate(() => document.activeElement.closest('.archive-filter')));
    await small.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const { text, covered, link } = await small.evaluate(() => {
      // Where Top stands when it shows: while tabbing down a narrow page it waits for the reader to turn back up (t1500).
      const button = document.querySelector('.back-to-top'), waits = button.hidden;
      button.hidden = false;
      const top = button.getBoundingClientRect(), el = document.activeElement, r = el.getBoundingClientRect();
      button.hidden = waits;
      return { text: el.textContent, link: el.matches('.series a, .years a'),
        covered: !top.width || (r.right > top.left && r.left < top.right && r.bottom > top.top && r.top < top.bottom) || r.bottom > innerHeight };
    });
    assert(link && text !== previous, `Tab ${index}: ${text}`);
    assert(!covered, `320px 200%: Top covers the focused ${text}`);
    previous = text;
  }
  await small.close();
  console.log('PASS home: focused series and year links stay clear of Top at 320px and 200% text');
  for (const [name, chain] of Object.entries(series)) {
    const p = await browser.newPage();
    await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await p.goto(base.href, { waitUntil: 'load' });
    const link = `.series a[href$="series=${keys[name]}"]`;
    await p.$eval(link, el => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await Promise.all([p.waitForNavigation(), p.tap(link)]);
    await p.waitForSelector('#search-results li');
    assert.equal(await p.$eval('#search-series', el => el.value), keys[name]);
    const results = await p.$$eval('#search-results h2 a', els => els.map(el => el.href));
    assert.deepEqual(results, chain.map(path => new URL(path, base).href), `${name}: reading order in search`);
    await p.close();
  }
  console.log('PASS home: every series link opens its parts in reading order in search');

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
