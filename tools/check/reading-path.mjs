// Browser checks for a reader's path through the site (t1500): the home page's figures lead
// down the page, wide tables are read as rows on a phone, the Top button stays off the text
// while reading down, the search page takes typing and shows its answer, and the phone's Back
// closes an enlarged image instead of leaving the article.
//
//   node tools/check/reading-path.mjs [base-URL]
//   READING_PATH_SCREENSHOT_DIR   optional directory for phone screenshots
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const at = path => new URL(path, base).href;
const avatarURL = at('2026/12/20/local-open-source-ai-avatar.html');
const worldsURL = at('2026/12/10/one-engine-four-worlds.html');
const engineURL = at('2026/07/27/the-engine-room.html');
const searchURL = at('search.html');
const shots = process.env.READING_PATH_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--no-sandbox', '--disable-audio-output'],
});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function setupPage({ width = 390, height = 844, touch = true, js = true, reduced = true } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
  await page.setViewport({ width, height, hasTouch: touch, isMobile: touch });
  await page.setJavaScriptEnabled(js);
  await page.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: 'dark' },
    { name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' },
  ]);
  await page.setRequestInterception(true);
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.hostname === 'api.github.com') {
      return req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
        body: '{"total_count":0,"incomplete_results":false,"items":[]}' });
    }
    if (url.hostname === 'gc.zgo.at') return req.respond({ status: 200, contentType: 'text/javascript', body: '' });
    if (url.origin !== base.origin) return req.abort();
    return req.continue();
  });
  return { page, errors };
}
const frames = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
async function scrollBy(page, top) {
  await page.evaluate(top => window.scrollBy({ top, behavior: 'instant' }), top);
  await frames(page);
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
// External failures of aborted third-party requests are not the page's own errors.
const own = errors => errors.filter(text => !/net::ERR_FAILED|ERR_BLOCKED_BY_CLIENT/.test(text));

// What every table of the article looks like to the reader right now.
const tables = page => page.evaluate(() => [...document.querySelectorAll('.prose table')].map(table => {
  const rows = table.classList.contains('as-rows');
  const head = table.tHead?.rows[0] ? [...table.tHead.rows[0].cells].map(cell => cell.textContent.trim()) : null;
  const box = table.getBoundingClientRect();
  // Would it overflow as an ordinary table? Measured with the class taken away for a moment.
  table.classList.remove('as-rows');
  const wide = table.scrollWidth > table.clientWidth + 1;
  table.classList.toggle('as-rows', rows);
  const cells = [...table.tBodies].flatMap(body => [...body.rows]).flatMap(row => [...row.cells].map((cell, i) => ({
    i, last: i === row.cells.length - 1, label: cell.dataset.label ?? null, role: cell.getAttribute('role'),
    before: getComputedStyle(cell, '::before').content, display: getComputedStyle(cell).display,
    left: cell.getBoundingClientRect().left, right: cell.getBoundingClientRect().right,
  })));
  return {
    rows, head, wide, cells, columns: head?.length ?? 0, role: table.getAttribute('role'),
    rowRoles: [...table.rows].map(row => row.getAttribute('role')),
    headShown: table.tHead ? getComputedStyle(table.tHead).display !== 'none' : null,
    headBox: table.tHead ? table.tHead.getBoundingClientRect().width * table.tHead.getBoundingClientRect().height : null,
    left: box.left, right: box.right, overflow: table.scrollWidth - table.clientWidth, tabindex: table.getAttribute('tabindex'),
  };
}));
const pageOverflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

try {
  // 1. Wide tables on a phone are read as rows; tables that fit, wider screens, print and no-JS keep the table.
  for (const url of [avatarURL, worldsURL]) {
    const { page, errors } = await setupPage();
    await page.goto(url, { waitUntil: 'networkidle2' });
    const found = await tables(page);
    assert(found.length >= 2, `${url}: has tables`);
    assert(found.some(table => table.rows), `${url}: at least one table is too wide for 390 px and is read as rows`);
    for (const [n, table] of found.entries()) {
      const name = `${url} table ${n + 1}`;
      assert.equal(table.rows, table.wide && !!table.head, `${name}: rows exactly when the table with a header row would overflow`);
      if (!table.rows) { assert.equal(table.role, null, `${name}: a table that fits is left alone`); continue; }
      assert(table.overflow <= 1, `${name}: nothing to scroll sideways (${table.overflow}px)`);
      assert.equal(table.tabindex, null, `${name}: no Tab stop for a table that no longer scrolls`);
      assert.equal(table.role, 'table', `${name}: still a table to a screen reader`);
      assert(table.rowRoles.every(role => role === 'row'), `${name}: every row has its role`);
      assert.equal(table.headShown, true, `${name}: the header row stays in the accessibility tree`);
      assert(table.headBox <= 1, `${name}: the header row takes no room (${table.headBox}px²)`);
      for (const cell of table.cells) {
        assert.equal(cell.role, 'cell', `${name}: cell role`);
        assert.equal(cell.display, 'block', `${name}: cells stand under each other`);
        assert.equal(cell.label, table.head[cell.i] || null, `${name}: column ${cell.i + 1} carries its header as label`);
        assert(cell.left >= table.left - 1 && cell.right <= table.right + 1, `${name}: cell inside the table`);
        const named = cell.i > 0 && !(table.columns === 2 && cell.i === 1) && !!table.head[cell.i];
        assert.equal(cell.before, named ? JSON.stringify(table.head[cell.i]) : 'none',
          `${name}: column ${cell.i + 1} ${named ? 'shows' : 'does not show'} its name`);
      }
    }
    assert(await pageOverflow(page) <= 0, `${url}: the page does not scroll sideways`);
    if (url === avatarURL) {
      await page.evaluate(() => { document.querySelector('#the-numbers').scrollIntoView({ block: 'start', behavior: 'instant' }); });
      await frames(page);
      await shot(page, 'table-as-rows-390');
      // Turned on its side the phone is wide enough for the table (844 px is above 35rem), and back again.
      const before = found.map(table => table.rows);
      await page.setViewport({ width: 844, height: 390, hasTouch: true, isMobile: true });
      await page.waitForFunction(() => !document.querySelector('.prose table.as-rows'), { timeout: 5000 });
      for (const table of await tables(page)) {
        assert(table.cells.every(cell => cell.display === 'table-cell'), 'landscape: an ordinary table again');
      }
      await page.setViewport({ width: 390, height: 844, hasTouch: true, isMobile: true });
      await page.waitForFunction(n => document.querySelectorAll('.prose table.as-rows').length === n, { timeout: 5000 }, before.filter(Boolean).length);
      assert.deepEqual((await tables(page)).map(table => table.rows), before, 'portrait again: the same tables as rows');
      // Print keeps the table whatever the screen did.
      await page.emulateMediaType('print');
      for (const table of await tables(page)) {
        assert(table.cells.every(cell => cell.display === 'table-cell'), 'print: table cells');
        assert(table.cells.every(cell => cell.before === 'none'), 'print: no column names before cells');
      }
      await page.emulateMediaType('screen');
    }
    assert.deepEqual(own(errors), [], url);
    await page.close();
  }
  for (const [name, options] of [['desktop', { width: 1440, height: 900, touch: false }], ['no JavaScript', { js: false }]]) {
    const { page, errors } = await setupPage(options);
    await page.goto(avatarURL, { waitUntil: 'networkidle2' });
    for (const table of await tables(page)) {
      assert.equal(table.rows, false, `${name}: no table as rows`);
      assert.equal(table.role, null, `${name}: no roles added`);
      assert(table.cells.every(cell => cell.label === null && cell.display === 'table-cell'), `${name}: untouched cells`);
    }
    assert(await pageOverflow(page) <= 0, `${name}: the page does not scroll sideways`);
    assert.deepEqual(own(errors), [], name);
    await page.close();
  }
  {
    // A formula with |k| in running text must stay a paragraph: Kramdown reads a line with pipes as a table row.
    const { page, errors } = await setupPage();
    await page.goto(engineURL, { waitUntil: 'networkidle2' });
    const formula = await page.evaluate(() => {
      const holder = [...document.querySelectorAll('.prose p, .prose td')].find(el => el.textContent.includes('√(g·|k|)'));
      return holder ? holder.tagName : null;
    });
    assert.equal(formula, 'P', 'The Engine Room: the dispersion formula is in a paragraph, not a table cell');
    assert.deepEqual(own(errors), [], 'engine room');
    await page.close();
  }
  console.log('PASS tables: too wide ones are labelled rows at 390 px; fitting, landscape, desktop, print and no-JS keep the table');

  // 2. The Top button waits for the reader to turn back up where it would lie over the text.
  {
    const { page, errors } = await setupPage();
    await page.goto(avatarURL, { waitUntil: 'networkidle2' });
    const hidden = () => page.evaluate(() => document.querySelector('.back-to-top').hidden);
    for (let i = 0; i < 12; i++) await scrollBy(page, 260);
    assert(await page.evaluate(() => scrollY > innerHeight * 1.2), 'phone: well past the threshold');
    assert.equal(await hidden(), true, 'phone: hidden while reading down');
    await shot(page, 'top-reading-down-390');
    await scrollBy(page, -20);
    assert.equal(await hidden(), true, 'phone: a small correction upwards does not bring it');
    await scrollBy(page, -30);
    assert.equal(await hidden(), false, 'phone: shown after turning back up');
    await shot(page, 'top-turned-up-390');
    await scrollBy(page, -200);
    assert.equal(await hidden(), false, 'phone: stays while going up');
    await scrollBy(page, 4);
    assert.equal(await hidden(), false, 'phone: a few pixels down do not take it away');
    await scrollBy(page, 60);
    assert.equal(await hidden(), true, 'phone: gone again when reading on');
    // With keyboard focus it stays, whichever way the page moves.
    await scrollBy(page, -60);
    await page.focus('.back-to-top');
    await scrollBy(page, 300);
    assert.equal(await hidden(), false, 'phone: stays while it has focus');
    await page.evaluate(() => document.activeElement.blur());
    await scrollBy(page, 60);
    assert.equal(await hidden(), true, 'phone: gone after focus left and the reader went on');
    // The end of the page has nothing left to cover.
    // (again once lazy parts such as the comments have settled and made the page longer)
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await sleep(120);
    }
    await frames(page);
    assert.equal(await hidden(), false, 'phone: shown at the end of the page');
    await scrollBy(page, -10);
    assert.equal(await hidden(), false, 'phone: still there when leaving the end upwards');
    // Activating it still goes to the top and hides it.
    await page.evaluate(() => document.querySelector('.back-to-top').click());
    await page.waitForFunction(() => scrollY === 0 && document.querySelector('.back-to-top').hidden, { timeout: 5000 });
    assert.deepEqual(own(errors), [], 'top button, phone');
    await page.close();
  }
  {
    // A wide window has a margin for it: there it shows as before, also while reading down.
    const { page, errors } = await setupPage({ width: 1440, height: 900, touch: false });
    await page.goto(avatarURL, { waitUntil: 'networkidle2' });
    for (let i = 0; i < 6; i++) await scrollBy(page, 260);
    assert.equal(await page.evaluate(() => document.querySelector('.back-to-top').hidden), false, 'desktop: shown while reading down');
    const clear = await page.evaluate(() => {
      const button = document.querySelector('.back-to-top').getBoundingClientRect();
      const text = document.querySelector('.prose').getBoundingClientRect();
      return button.left - text.right;
    });
    assert(clear >= 0, `desktop: the button stands beside the text column (${clear}px)`);
    assert.deepEqual(own(errors), [], 'top button, desktop');
    await page.close();
  }
  console.log('PASS top button: off the text while reading down on a phone, back on the way up, at the end and with focus; unchanged on desktop');

  // 3. Search: a keyboard can type on arrival, a phone sees the answer, and the player's label stays out of the excerpts.
  {
    const { page, errors } = await setupPage({ width: 1440, height: 900, touch: false });
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.click('.site-head nav a[data-key="4"]')]);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'search-query', 'desktop: the field has focus on arrival');
    await page.keyboard.type('solana react', { delay: 20 });
    await sleep(400);
    assert.equal(page.url(), searchURL, 'desktop: typing r, n and p stays on the search page');
    assert.equal(await page.evaluate(() => document.querySelector('#search-query').value), 'solana react', 'desktop: the words are in the field');
    const before = await page.evaluate(() => scrollY);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /“solana react”/.test(document.querySelector('#search-status').textContent), { timeout: 5000 });
    assert.equal(await page.evaluate(() => scrollY), before, 'desktop: the form stays in view when the answer already shows');
    // A link straight to a section of the page keeps the browser's own focus handling.
    await page.goto(`${searchURL}?q=noatun#search-results`, { waitUntil: 'networkidle2' });
    assert.equal(await page.evaluate(() => document.querySelector('#search-query').value), 'noatun', 'desktop: shared search restored');
    assert.deepEqual(own(errors), [], 'search, desktop');
    await page.close();
  }
  {
    const { page, errors } = await setupPage();
    await page.goto(searchURL, { waitUntil: 'networkidle2' });
    assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'search-query', 'phone: no focus on arrival, so no keyboard over the page');
    await page.tap('#search-query');
    await page.keyboard.type('avatar', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /“avatar”/.test(document.querySelector('#search-status').textContent), { timeout: 5000 });
    await page.waitForFunction(() => {
      const top = document.querySelector('#search-status').getBoundingClientRect().top;
      return top >= 0 && top < innerHeight / 3;
    }, { timeout: 5000 });
    const answer = await page.evaluate(() => {
      const head = document.querySelector('.site-head').getBoundingClientRect();
      const status = document.querySelector('#search-status').getBoundingClientRect();
      const first = document.querySelector('#search-projects:not([hidden]) h3, #search-results h2').getBoundingClientRect();
      return { head: head.bottom, status: status.top, first: first.top, height: innerHeight, focus: document.activeElement?.id || null };
    });
    assert(answer.status >= answer.head, `phone: the count is below the header (${answer.status} vs ${answer.head})`);
    assert(answer.first < answer.height * .6, `phone: the first hit is on screen (${answer.first})`);
    assert.notEqual(answer.focus, 'search-query', 'phone: the field let go of the keyboard');
    await shot(page, 'search-answer-390');
    // Choosing in a list moves nothing: the reader often chooses in the next list right after.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.select('#search-year', '2026');
    await page.waitForFunction(() => /2026/.test(document.querySelector('#search-status').textContent), { timeout: 5000 });
    await frames(page);
    assert.equal(await page.evaluate(() => scrollY), 0, 'phone: a chosen year leaves the form where it is');
    const index = await page.evaluate(async url => (await fetch(url)).json(), at('search-index.json'));
    const labelled = index.posts.filter(post => /Watch on YouTube/.test(post.text)).map(post => post.url);
    assert.deepEqual(labelled, [], 'index: no post text carries the player\'s «Watch on YouTube» label');
    assert(index.posts.some(post => /How We Built a Local Open-Source AI Avatar \(And Every Weird Failure/.test(post.text)),
      'index: the film\'s own title is still searchable');
    assert.deepEqual(own(errors), [], 'search, phone');
    await page.close();
  }
  console.log('PASS search: typing works on arrival with a keyboard, a phone gets the answer on screen, no player labels in the index');

  // 4. The home page's three figures are the way down the page.
  for (const options of [{}, { width: 1440, height: 900, touch: false }, { js: false }]) {
    const name = `home ${options.width || 390}px${options.js === false ? ' no JS' : ''}`;
    const { page, errors } = await setupPage(options);
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    const links = await page.evaluate(() => [...document.querySelectorAll('.hero .stats li')].map(li => {
      const a = li.querySelector('a');
      const target = a && document.getElementById(a.hash.slice(1));
      const box = a?.getBoundingClientRect();
      const hit = a ? document.elementFromPoint(box.left + box.width / 2, box.top - 8) : null;
      return { text: li.textContent.replace(/\s+/g, ' ').trim(), hash: a?.hash ?? null, target: !!target,
        underline: a ? getComputedStyle(a).textDecorationLine : null, roomy: !!hit && a.contains(hit) };
    }));
    assert.equal(links.length, 3, `${name}: three figures`);
    assert.deepEqual(links.map(link => link.hash?.replace(/\d+$/, 'N')), ['#posts', '#projects', '#year-N'], `${name}: where they lead`);
    assert(links.every(link => link.target), `${name}: every target is on the page`);
    assert(links.every(link => link.underline === 'underline'), `${name}: they look like links`);
    if (options.touch !== false) assert(links.every(link => link.roomy), `${name}: a finger 8 px above the words still hits the link`);
    if (options.js === false) { await page.close(); continue; }
    const first = await page.$('.hero .stats a');
    if (options.touch === false) await first.click(); else await first.tap();
    await page.waitForFunction(() => location.hash === '#posts', { timeout: 5000 });
    await page.waitForFunction(() => {
      const top = document.querySelector('#posts .section-title').getBoundingClientRect().top;
      return top > 0 && top < innerHeight / 2;
    }, { timeout: 5000 });
    const landed = await page.evaluate(() => ({
      head: document.querySelector('.site-head').getBoundingClientRect().bottom,
      title: document.querySelector('#posts .section-title').getBoundingClientRect().top,
      card: document.querySelector('#posts .card').getBoundingClientRect().top, height: innerHeight,
    }));
    assert(landed.title >= landed.head, `${name}: the heading of the newest posts is clear of the header`);
    assert(landed.card < landed.height, `${name}: the first post card is on screen`);
    if (!options.width) await shot(page, 'home-posts-390');
    assert.deepEqual(own(errors), [], name);
    await page.close();
  }
  console.log('PASS home: «N posts», «N live» and «since YYYY» are links to the newest posts, the projects and the first year');

  // 5. An enlarged image is an entry in the tab's history: Back closes it and the reader stays in the article.
  for (const options of [{}, { width: 1440, height: 900, touch: false }]) {
    const name = `viewer ${options.width || 390}px`;
    const { page, errors } = await setupPage(options);
    await page.goto(base.href, { waitUntil: 'networkidle2' });
    await page.goto(worldsURL, { waitUntil: 'networkidle2' });
    const state = () => page.evaluate(() => ({
      open: !!document.querySelector('dialog.post-image-viewer[open]'), path: location.pathname, y: Math.round(scrollY),
      entry: history.state?.postImageViewer ?? null, count: document.querySelector('.post-image-count')?.textContent.trim() || null,
      focus: document.activeElement?.getAttribute('aria-label')?.slice(0, 13) || document.activeElement?.tagName,
    }));
    const images = await page.$$('.prose img[role="button"]');
    assert(images.length >= 2, `${name}: the article has two enlargeable images`);
    await page.evaluate(() => document.querySelector('.prose img[role="button"]').scrollIntoView({ block: 'center', behavior: 'instant' }));
    await frames(page);
    const article = await state();
    if (options.touch === false) await images[0].click(); else await images[0].tap();
    await page.waitForSelector('dialog.post-image-viewer[open]', { timeout: 5000 });
    assert.equal((await state()).entry, 0, `${name}: the open viewer has its own history entry`);

    await page.goBack();
    await page.waitForFunction(() => !document.querySelector('dialog.post-image-viewer[open]'), { timeout: 5000 });
    let now = await state();
    assert.equal(now.path, article.path, `${name}: Back stays in the article`);
    assert.equal(now.y, article.y, `${name}: Back keeps the reading position`);
    assert.equal(now.entry, null, `${name}: back on the article's own entry`);
    assert.equal(now.focus, 'Enlarge image', `${name}: focus is back on the image`);

    await page.goForward();
    await page.waitForSelector('dialog.post-image-viewer[open]', { timeout: 5000 });
    now = await state();
    assert.equal(now.path, article.path, `${name}: Forward opens it again in the same article`);
    assert.equal(now.count, `1 of ${images.length}`, `${name}: Forward shows the same image`);

    // Browsing inside the viewer changes which image the entry holds, without new entries.
    const length = await page.evaluate(() => history.length);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => history.state?.postImageViewer === 1, { timeout: 5000 });
    assert.equal(await page.evaluate(() => history.length), length, `${name}: the next image adds no entry`);

    // Closing with its own controls leaves the entry too, so the next Back leaves the article as usual.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog.post-image-viewer[open]') && history.state?.postImageViewer == null, { timeout: 5000 });
    now = await state();
    assert.equal(now.path, article.path, `${name}: Escape stays in the article`);
    assert.equal(now.y, article.y, `${name}: Escape keeps the reading position`);
    await page.goForward();
    await page.waitForSelector('dialog.post-image-viewer[open]', { timeout: 5000 });
    assert.equal((await state()).count, `2 of ${images.length}`, `${name}: Forward returns to the image that was shown last`);
    await page.click('dialog.post-image-viewer [data-action="close"]');
    await page.waitForFunction(() => !document.querySelector('dialog.post-image-viewer[open]') && history.state?.postImageViewer == null, { timeout: 5000 });

    // Loaded anew on the viewer's entry, the page steps out of it by itself.
    await page.goForward();
    await page.waitForSelector('dialog.post-image-viewer[open]', { timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForFunction(() => history.state?.postImageViewer == null, { timeout: 5000 });
    now = await state();
    assert.equal(now.open, false, `${name}: closed after a reload`);
    assert.equal(now.path, article.path, `${name}: a reload stays in the article`);

    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.goBack()]);
    assert.equal(page.url(), base.href, `${name}: the next Back leaves the article for the page before it`);
    assert.deepEqual(own(errors), [], name);
    await page.close();
  }
  console.log('PASS image viewer: Back closes it in place, Forward reopens it, its own Close leaves no entry behind');
} finally {
  await browser.close();
}
