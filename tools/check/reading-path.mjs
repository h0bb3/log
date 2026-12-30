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
    // the room each header cell takes, in px²
    headRoom: head ? [...table.tHead.rows[0].cells].map(cell => Math.round(cell.getBoundingClientRect().width * cell.getBoundingClientRect().height)) : null,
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
      assert(table.headRoom[0] > 100, `${name}: the first column's name stands above the rows`);
      assert(table.headRoom.slice(1).every(room => room <= 1), `${name}: the other names take no room up there (${table.headRoom})`);
      for (const cell of table.cells) {
        assert.equal(cell.role, 'cell', `${name}: cell role`);
        assert.equal(cell.display, 'block', `${name}: cells stand under each other`);
        assert.equal(cell.label, table.head[cell.i] || null, `${name}: column ${cell.i + 1} carries its header as label`);
        assert(cell.left >= table.left - 1 && cell.right <= table.right + 1, `${name}: cell inside the table`);
        const named = cell.i > 0 && !(table.columns === 2 && cell.i === 1) && !!table.head[cell.i];
        // Shown with an empty spoken alternative: the real header cell already names the column to a screen reader.
        assert.equal(cell.before, named ? `${JSON.stringify(table.head[cell.i])} / ""` : 'none',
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
    // The reader's text size changes what fits while the table keeps its width: decided again without a reload.
    const { page, errors } = await setupPage({ width: 320, height: 568 });
    const client = await page.createCDPSession();
    await page.goto(at('2026/12/23/twenty-games-for-a-decided-battle.html'), { waitUntil: 'networkidle2' });
    const consistent = async label => {
      await page.waitForFunction(() => [...document.querySelectorAll('.prose table')].every(table => {
        if (!table.tHead?.rows[0]) return true;
        const rows = table.classList.contains('as-rows');
        table.classList.remove('as-rows');
        const wide = table.scrollWidth > table.clientWidth + 1;
        table.classList.toggle('as-rows', rows);
        return rows === wide;
      }), { timeout: 5000 }).catch(() => assert.fail(`${label}: a table is in the wrong mode for its width`));
      return (await tables(page)).filter(table => table.rows).length;
    };
    const small = await consistent('100% text');
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    const large = await consistent('200% text, changed in place');
    assert(large > small, `200% text: more tables are read as rows (${small} → ${large})`);
    assert(await pageOverflow(page) <= 0, '200% text: the page does not scroll sideways');
    await client.send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
    assert.equal(await consistent('back at 100% text'), small, 'back at 100% text: the same tables as rows as at first');
    assert.deepEqual(own(errors), [], 'text size');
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
    // In a low window the answer is below the fold: the form goes to the top, and the field keeps focus in view.
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(searchURL, { waitUntil: 'networkidle2' });
    await page.keyboard.type('solana', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /“solana”/.test(document.querySelector('#search-status').textContent), { timeout: 5000 });
    await frames(page);
    const low = await page.evaluate(() => {
      const field = document.querySelector('#search-query').getBoundingClientRect();
      return { focus: document.activeElement?.id, top: field.top, bottom: field.bottom, head: document.querySelector('.site-head').getBoundingClientRect().bottom,
        answer: innerHeight - document.querySelector('#search-status').getBoundingClientRect().top };
    });
    assert.equal(low.focus, 'search-query', 'low window: the field keeps focus');
    assert(low.top >= low.head && low.bottom <= 720, `low window: the focused field is on screen (${low.top}–${low.bottom})`);
    assert(low.answer >= 160, `low window: the answer shows (${low.answer}px of it)`);
    await page.keyboard.type(' react', { delay: 20 });
    assert.equal(await page.evaluate(() => document.querySelector('#search-query').value), 'solana react', 'low window: typing goes on in the field');
    // At 200% text the form is taller than the window. Search pressed with the keyboard must stay
    // on screen itself, with the answer under it.
    for (const [width, height] of [[1280, 720], [320, 568]]) {
      await page.setViewport({ width, height });
      await (await page.createCDPSession()).send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
      await page.goto(searchURL, { waitUntil: 'networkidle2' });
      await page.keyboard.type('solana', { delay: 20 });
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => /“solana”/.test(document.querySelector('#search-status').textContent), { timeout: 5000 });
      await page.focus('#search-form [type=submit]');
      await page.evaluate(() => document.activeElement.scrollIntoView({ block: 'end', behavior: 'instant' }));
      await page.keyboard.press('Enter');
      await frames(page);
      const pressed = await page.evaluate(() => {
        const button = document.activeElement.getBoundingClientRect();
        return { type: document.activeElement.type, top: button.top, bottom: button.bottom, height: innerHeight,
          head: document.querySelector('.site-head').getBoundingClientRect().bottom, count: document.querySelector('#search-status').getBoundingClientRect().top };
      });
      assert.equal(pressed.type, 'submit', `${width}px, 200% text: Search keeps focus`);
      assert(pressed.top >= pressed.head - 1 && pressed.bottom <= pressed.height, `${width}px, 200% text: the focused Search button is on screen (${pressed.top}–${pressed.bottom} of ${pressed.height})`);
      assert(pressed.count < pressed.height, `${width}px, 200% text: the count is on screen (${pressed.count} of ${pressed.height})`);
    }
    await (await page.createCDPSession()).send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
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
    assert.equal(answer.focus, 'search-status', 'phone: focus is on the count, so the keyboard closes');
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none',
      'phone with a keyboard: the focused count shows where focus is');
    await shot(page, 'search-answer-390');
    await page.keyboard.press('Tab');
    assert(await page.evaluate(() => !!document.activeElement.closest('#search-projects a, #search-results a')), 'phone: Tab goes on to the first hit');
    // Zoomed in, the visible part of the page is smaller than the window: the answer must be inside that part.
    await page.goto(searchURL, { waitUntil: 'networkidle2' });
    await page.evaluate(() => window.scrollTo({ top: 125, behavior: 'instant' }));
    await page.tap('#search-query');
    await page.keyboard.type('solana', { delay: 20 });
    const zoom = await page.createCDPSession();
    await zoom.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.6 });
    await page.waitForFunction(() => visualViewport.scale > 1.5, { timeout: 5000 });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /“solana”/.test(document.querySelector('#search-status').textContent), { timeout: 5000 });
    await page.waitForFunction(() => {
      const top = document.querySelector('#search-status').getBoundingClientRect().top;
      return top >= visualViewport.offsetTop && top < visualViewport.offsetTop + visualViewport.height - 100;
    }, { timeout: 5000 }).catch(() => assert.fail('zoomed phone: the count is not inside the visible part of the page'));
    await zoom.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    await page.goto(searchURL, { waitUntil: 'networkidle2' });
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
    if (options.touch !== false && options.js !== false) {
      // At 200% text the figures wrap onto rows: a finger on the edge of one must not land on its neighbour.
      for (const width of [390, 320]) {
        const large = await setupPage({ width, height: width === 320 ? 568 : 844 });
        await (await large.page.createCDPSession()).send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
        await large.page.goto(base.href, { waitUntil: 'networkidle2' });
        const stray = await large.page.evaluate(() => {
          document.querySelector('.hero .stats').scrollIntoView({ block: 'center', behavior: 'instant' });
          const out = [];
          for (const a of document.querySelectorAll('.hero .stats a')) {
            const box = a.getBoundingClientRect();
            for (const [x, y, where] of [[box.left + box.width / 2, box.bottom - 4, 'bottom edge'], [box.left + box.width / 2, box.top + 4, 'top edge'],
              [box.left + 4, box.top + box.height / 2, 'left edge'], [box.right - 4, box.top + box.height / 2, 'right edge']]) {
              const hit = document.elementFromPoint(x, y);
              if (!a.contains(hit)) out.push(`${a.hash} ${where} → ${hit?.closest('a')?.hash || hit?.tagName}`);
            }
          }
          return out;
        });
        assert.deepEqual(stray, [], `${width}px, 200% text: every edge of a figure belongs to that figure`);
        const target = await large.page.evaluate(() => {
          const box = document.querySelector('.hero .stats a').getBoundingClientRect();
          return [box.left + box.width / 2, box.bottom - 4];
        });
        await large.page.touchscreen.tap(...target);
        await large.page.waitForFunction(() => location.hash !== '', { timeout: 5000 });
        assert.equal(await large.page.evaluate(() => location.hash), '#posts', `${width}px, 200% text: a tap low on «N posts» opens the posts`);
        assert.deepEqual(own(large.errors), [], `${name} at ${width}px, 200% text`);
        await large.page.close();
      }
    }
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
  // Also from an address with a fragment, where the browser goes to that heading after a step in the history.
  for (const options of [{}, { width: 1440, height: 900, touch: false }]) {
    for (const fragment of ['', '#scorecard--exact-compute-ledger']) {
      const name = `viewer ${options.width || 390}px${fragment && ' at a section link'}`;
      const { page, errors } = await setupPage({ ...options, reduced: !fragment });
      await page.goto(base.href, { waitUntil: 'networkidle2' });
      await page.goto(worldsURL + fragment, { waitUntil: 'networkidle2' });
      const state = () => page.evaluate(() => ({
        open: !!document.querySelector('dialog.post-image-viewer[open]'), path: location.pathname + location.hash, y: Math.round(scrollY),
        entry: history.state?.postImageViewer ?? null, count: document.querySelector('.post-image-count')?.textContent.trim() || null,
        focus: [...document.querySelectorAll('.prose img[role="button"]')].indexOf(document.activeElement),
      }));
      const closed = () => page.waitForFunction(() => !document.querySelector('dialog.post-image-viewer[open]') && history.state?.postImageViewer == null, { timeout: 5000 });
      const opened = () => page.waitForSelector('dialog.post-image-viewer[open]', { timeout: 5000 });
      // The browser's jump to the heading comes after the step itself, and runs for a second when it scrolls smoothly.
      const settled = async () => { await frames(page); await sleep(fragment ? 700 : 100); return state(); };
      const images = await page.$$('.prose img[role="button"]');
      assert(images.length >= 2, `${name}: the article has two enlargeable images`);
      await page.evaluate(() => document.querySelector('.prose img[role="button"]').scrollIntoView({ block: 'center', behavior: 'instant' }));
      await sleep(fragment ? 400 : 0);
      await frames(page);
      const article = await state();
      const stays = (now, how) => {
        assert.equal(now.open, false, `${name}: closed after ${how}`);
        assert.equal(now.path, article.path, `${name}: ${how} stays in the article`);
        assert.equal(now.y, article.y, `${name}: ${how} keeps the reading position`);
        assert.equal(now.focus, 0, `${name}: after ${how} focus is on the image that was opened`);
        assert.equal(now.entry, null, `${name}: after ${how} the article's own entry is current`);
      };
      const tap = image => options.touch === false ? image.click() : image.tap();
      await tap(images[0]);
      await opened();
      assert.deepEqual((await state()).entry, [0, 0], `${name}: the open viewer has its own history entry`);

      await page.goBack();
      await closed();
      stays(await settled(), 'Back');

      await page.goForward();
      await opened();
      let now = await settled();
      assert.equal(now.path, article.path, `${name}: Forward opens it again in the same article`);
      assert.equal(now.count, `1 of ${images.length}`, `${name}: Forward shows the same image`);
      assert.equal(now.y, article.y, `${name}: Forward leaves the page behind the viewer where it was`);

      // Browsing inside the viewer changes which image the entry holds, without new entries.
      const length = await page.evaluate(() => history.length);
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => history.state?.postImageViewer?.[1] === 1, { timeout: 5000 });
      assert.equal(await page.evaluate(() => history.length), length, `${name}: the next image adds no entry`);

      // Closing with its own controls leaves the entry too. Focus returns to the image that opened
      // the viewer, not to the one shown last, which may be screens away.
      await page.keyboard.press('Escape');
      await closed();
      stays(await settled(), 'Escape');
      await page.goForward();
      await opened();
      assert.equal((await state()).count, `2 of ${images.length}`, `${name}: Forward returns to the image that was shown last`);
      await page.click('dialog.post-image-viewer [data-action="close"]');
      await closed();
      stays(await settled(), 'Forward and Close');

      // Opened again before the Back of Close has arrived: the viewer stays open, with one entry of its own.
      await tap(images[0]);
      await opened();
      await page.evaluate(() => {
        document.querySelector('dialog.post-image-viewer [data-action="close"]').click();
        document.querySelectorAll('.prose img[role="button"]')[1].click();
      });
      await page.waitForFunction(() => history.state?.postImageViewer?.[0] === 1, { timeout: 5000 });
      now = await settled();
      assert.equal(now.open, true, `${name}: a quick reopen stays open`);
      assert.equal(now.count, `2 of ${images.length}`, `${name}: a quick reopen shows the image that was chosen`);
      assert.deepEqual(now.entry, [1, 1], `${name}: a quick reopen has its entry`);
      await page.goBack();
      await closed();
      now = await settled();
      assert.equal(now.path, article.path, `${name}: Back after a quick reopen stays in the article`);
      assert.equal(now.focus, 1, `${name}: Back after a quick reopen returns focus to the image that was opened`);
      // Forward after reading on: focus returns to where the reader was, not to an image screens away.
      const far = await page.evaluate(() => {
        const control = [...document.querySelectorAll('.prose a[href]')].at(-1);
        control.scrollIntoView({ block: 'center', behavior: 'instant' });
        control.focus({ preventScroll: true });
        return Math.round(scrollY);
      });
      await sleep(fragment ? 400 : 0);
      await page.goForward();
      await opened();
      await page.keyboard.press('Escape');
      await closed();
      now = await settled();
      assert.equal(now.y, far, `${name}: Forward and Escape after reading on keep the place`);
      assert(await page.evaluate(() => document.activeElement === [...document.querySelectorAll('.prose a[href]')].at(-1)),
        `${name}: Forward and Escape after reading on return focus to where it was`);

      // The Back of a close arrives a moment later. A reader who has scrolled on by then stays there.
      await page.evaluate(() => document.querySelector('.prose img[role="button"]').scrollIntoView({ block: 'center', behavior: 'instant' }));
      await sleep(fragment ? 400 : 0);
      await tap(images[0]);
      await opened();
      const onward = await page.evaluate(() => {
        document.querySelector('dialog.post-image-viewer [data-action="close"]').click();
        window.scrollBy({ top: 600, behavior: 'instant' });
        return Math.round(scrollY);
      });
      await closed();
      now = await settled();
      assert.equal(now.y, onward, `${name}: scrolling on right after Close is not pulled back`);

      // Nor does focus that the reader has moved on come back: Enter on the next image opens that one.
      if (images.length > 1) {
        await page.evaluate(() => document.querySelector('.prose img[role="button"]').scrollIntoView({ block: 'center', behavior: 'instant' }));
        await sleep(fragment ? 400 : 0);
        await tap(images[0]);
        await opened();
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('dialog.post-image-viewer[open]'), { timeout: 5000 });
        await images[1].evaluate(image => image.focus({ preventScroll: true }));
        await frames(page);
        await page.keyboard.press('Enter');
        await opened();
        assert.equal(await page.evaluate(() => document.querySelector('.post-image-count')?.textContent.trim().split(' ')[0]), '2',
          `${name}: Enter on the next image right after Escape opens that image`);
        await page.keyboard.press('Escape');
        await closed();
        await settled();
      }

      // A frame in the page can take the Back of a close (a film that added a step of its own).
      // The entry is then put right without a second Back, and the next image gets its own again.
      await page.evaluate(() => document.querySelector('.prose img[role="button"]').scrollIntoView({ block: 'center', behavior: 'instant' }));
      await sleep(fragment ? 400 : 0);
      await tap(images[0]);
      await opened();
      await page.evaluate(() => { history.realBack = history.back; history.back = () => {}; });
      await page.click('dialog.post-image-viewer [data-action="close"]');
      await page.waitForFunction(() => history.state?.postImageViewer == null, { timeout: 5000 });
      await page.evaluate(() => { history.back = history.realBack; });
      now = await settled();
      assert.equal(now.open, false, `${name}: closed although its Back never arrived`);
      assert.equal(now.path, article.path, `${name}: no second Back was sent`);
      await tap(images[0]);
      await opened();
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => history.state?.postImageViewer?.[1] === 1, { timeout: 5000 })
        .catch(() => assert.fail(`${name}: after a lost Back the viewer's entry no longer follows the image shown`));
      await page.goBack();
      await closed();
      await page.goBack(); // the entry that the lost Back left behind: same article, nothing changes
      await frames(page);
      assert.equal((await state()).path, article.path, `${name}: the entry left by a lost Back is the article itself`);
      await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.goBack()]);
      assert.equal(page.url(), base.href, `${name}: the next Back leaves the article for the page before it`);

      // Loaded anew on the viewer's entry, the viewer is closed and the entry an ordinary one.
      await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.goForward()]);
      await page.evaluate(() => document.querySelector('.prose img[role="button"]').scrollIntoView({ block: 'center', behavior: 'instant' }));
      await tap(images.length && (await page.$$('.prose img[role="button"]'))[0]);
      await opened();
      await page.reload({ waitUntil: 'networkidle2' });
      now = await state();
      assert.equal(now.open, false, `${name}: closed after a reload`);
      assert.equal(now.entry, null, `${name}: no viewer entry after a reload`);
      assert.equal(now.path, article.path, `${name}: a reload stays in the article`);
      // The price of not stepping back during the load: one Back that changes nothing, then out.
      // The browser restores the place smoothly after a reload: wait until the page stands still.
      let reloaded = -1;
      for (let last = -2; last !== reloaded;) {
        last = reloaded;
        await sleep(300);
        reloaded = await page.evaluate(() => Math.round(scrollY));
      }
      await page.goBack();
      now = await settled();
      assert.equal(now.path, article.path, `${name}: the first Back after a reload stays on the article`);
      assert.equal(now.open, false, `${name}: and opens nothing`);
      assert.equal(now.y, reloaded, `${name}: and does not move the reader`);
      await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.goBack()]);
      assert.equal(page.url(), base.href, `${name}: the second Back after a reload leaves it`);
      assert.deepEqual(own(errors), [], name);
      await page.close();
    }
  }
  // The viewer's care for its own steps must not reach the reader's. Choosing the section the
  // address already names is a step at the same address too, and it must still go there.
  {
    const { page, errors } = await setupPage({ width: 1440, height: 900, touch: false, reduced: true });
    await page.goto(worldsURL, { waitUntil: 'networkidle2' });
    const link = '[data-post-toc] a[href="#honest-trade-offs--what-comes-next"]';
    const heading = () => page.evaluate(() => Math.round(document.getElementById('honest-trade-offs--what-comes-next').getBoundingClientRect().top));
    await page.click(link);
    await frames(page);
    const landed = await heading();
    assert(landed >= 0 && landed < 400, `contents link: the heading is at the top (${landed})`);
    await page.evaluate(() => document.querySelector('.prose img[role="button"]').scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.click(link);
    await frames(page);
    await sleep(200);
    assert.equal(await heading(), landed, 'contents link: choosing the same section again goes there again');
    // With an image opened and closed in between as well.
    await page.evaluate(() => document.querySelector('.prose img[role="button"]').scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.click('.prose img[role="button"]');
    await page.waitForSelector('dialog.post-image-viewer[open]');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog.post-image-viewer[open]') && history.state?.postImageViewer == null);
    await frames(page);
    await page.click(link);
    await frames(page);
    await sleep(200);
    assert.equal(await heading(), landed, 'contents link: and after an image has been opened and closed');
    assert.deepEqual(own(errors), []);
    await page.close();
  }
  // The entry under the viewer's restores its scroll again once the reader is back on it, also
  // when a section's # has put a fragment in the address without a step: a return from another
  // page must find the place.
  {
    const { page, errors } = await setupPage({ reduced: true });
    await page.goto(worldsURL, { waitUntil: 'networkidle2' });
    await page.evaluate(() => {
      const mark = document.querySelector('.post-heading a');
      mark.scrollIntoView({ block: 'center', behavior: 'instant' });
      mark.click();
    });
    assert.notEqual(await page.evaluate(() => location.hash), '', 'section #: the address names the section');
    await page.evaluate(() => document.querySelector('.prose img[role="button"]').scrollIntoView({ block: 'center', behavior: 'instant' }));
    for (const how of ['close', 'back']) {
      await (await page.$('.prose img[role="button"]')).tap();
      await page.waitForSelector('dialog.post-image-viewer[open]');
      assert.equal(await page.evaluate(() => history.scrollRestoration), 'auto', `${how}: the viewer's entry restores its scroll (a reload)`);
      if (how === 'close') await page.click('dialog.post-image-viewer [data-action="close"]');
      else await page.goBack();
      await page.waitForFunction(() => !document.querySelector('dialog.post-image-viewer[open]') && history.state?.postImageViewer == null);
      await frames(page);
      await sleep(100);
      assert.equal(await page.evaluate(() => history.scrollRestoration), 'auto', `${how}: the article's entry restores its scroll again after the viewer`);
    }
    const place = await page.evaluate(() => Math.round(scrollY));
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.goto(base.href)]);
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.goBack()]);
    await page.waitForFunction(y => Math.abs(scrollY - y) < 2, { timeout: 5000 }, place)
      .catch(async () => assert.fail(`back from another page: at ${await page.evaluate(() => Math.round(scrollY))}, was at ${place}`));
    assert.deepEqual(own(errors), []);
    await page.close();
  }
  // Two visits to the viewer leave two pairs of entries. A step from one pair's entry to the
  // other's is the reader's own, between two sections here, and goes where the browser takes it.
  {
    const { page, errors } = await setupPage({ width: 1440, height: 900, touch: false, reduced: true });
    await page.goto(worldsURL + '#how-one-geometry-stream-feeds-four-worlds', { waitUntil: 'networkidle2' });
    const shut = () => page.waitForFunction(() => !document.querySelector('dialog.post-image-viewer[open]') && history.state?.postImageViewer == null);
    const images = await page.$$('.prose img[role="button"]');
    await images[0].evaluate(image => image.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await images[0].click();
    await page.waitForSelector('dialog.post-image-viewer[open]');
    await page.reload({ waitUntil: 'networkidle2' });
    await page.click('[data-post-toc] a[href="#honest-trade-offs--what-comes-next"]');
    await frames(page);
    const second = (await page.$$('.prose img[role="button"]'))[1];
    await second.evaluate(image => image.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const there = await page.evaluate(() => Math.round(scrollY));
    await second.click();
    await page.waitForSelector('dialog.post-image-viewer[open]');
    await page.click('dialog.post-image-viewer [data-action="close"]');
    await shut();
    await frames(page);
    await page.goBack();
    await page.waitForFunction(() => location.hash === '#how-one-geometry-stream-feeds-four-worlds');
    await frames(page);
    await sleep(300);
    await page.goForward();
    await page.waitForFunction(() => location.hash === '#honest-trade-offs--what-comes-next');
    await page.waitForFunction(y => Math.abs(scrollY - y) < 2, { timeout: 5000 }, there)
      .catch(async () => assert.fail(`Forward between two sections after two viewer visits: at ${await page.evaluate(() => Math.round(scrollY))}, the place there was ${there}`));
    assert.deepEqual(own(errors), []);
    await page.close();
  }
  console.log('PASS image viewer: Back closes it in place (also at a section link), Forward reopens it, Close leaves no entry, focus returns to the opener');
} finally {
  await browser.close();
}
