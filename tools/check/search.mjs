import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18769/log/');
const indexURL = new URL('search-index.json', base).href;
const searchURL = new URL('search.html', base).href;
const tagsURL = new URL('tags.html', base).href;
const actual = await (await fetch(indexURL)).json();
assert.equal(actual.version, 1);
assert(actual.posts.length > 10);
for (const entry of actual.posts) {
  const url = new URL(entry.url, base);
  assert.equal(url.origin, base.origin);
  assert(url.pathname.startsWith(base.pathname));
  assert(!url.pathname.includes('/log/log/'));
  const response = await fetch(url);
  assert.equal(response.status, 200, url.href);
  await response.body?.cancel();
}
const fixture = process.env.SEARCH_FIXTURE_INDEX ? JSON.parse(await readFile(process.env.SEARCH_FIXTURE_INDEX, 'utf8')) : null;
const shots = process.env.SEARCH_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--disable-audio-output'] });
async function open({ width = 390, js = true, data = null, fault = null, url = searchURL, touch = false, scheme = null, reducedMotion = false } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  // Search brings its form or answer up when little of the answer shows (t1500). A full-page
  // capture of a scrolled page moves the page again when the window comes back, and the click
  // after it then missed every time: capture from the top, where these pages stood before.
  const capture = page.screenshot.bind(page);
  page.screenshot = async options => {
    if (options?.fullPage) await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    return capture(options);
  };
  const requests = [], errors = [];
  let indexRequests = 0;
  await page.setViewport({ width, height: 844, isMobile: touch, hasTouch: touch });
  const features = [];
  if (scheme) features.push({ name: 'prefers-color-scheme', value: scheme });
  if (reducedMotion) features.push({ name: 'prefers-reduced-motion', value: 'reduce' });
  if (features.length) await page.emulateMediaFeatures(features);
  await page.setJavaScriptEnabled(js);
  await page.setRequestInterception(true);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    requests.push(request.url());
    if (request.url() === indexURL) {
      indexRequests++;
      if (fault && indexRequests === 1) {
        if (fault === 'abort') return request.abort();
        return request.respond({ status: fault === 'http' ? 503 : 200, contentType: 'application/json', body: fault === 'schema' ? JSON.stringify({ version: 1, posts: [{ ...actual.posts[0], url: 'https://search-fixture.invalid/' }] }) : 'unavailable' });
      }
      if (data) return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    }
    request.continue();
  });
  await page.goto(url, { waitUntil: 'networkidle2' });
  const checkRequests = ({ external = true } = {}) => {
    const thirdParty = requests.filter(url => url.startsWith('http') && new URL(url).origin !== base.origin);
    if (external) assert(thirdParty.every(url => ['gc.zgo.at', 'h0bb3.goatcounter.com'].includes(new URL(url).hostname)), thirdParty.join('\n'));
    assert.deepEqual(errors, []);
  };
  return { page, context, checkRequests, count: () => indexRequests };
}
async function ready(page) {
  await page.waitForFunction(() => /^\d+ posts?/.test(document.querySelector('#search-status')?.textContent));
}
async function submitQuery(page, value) {
  await page.focus('#search-query');
  await page.keyboard.down('Control');
  await page.keyboard.press('A');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  if (value) await page.type('#search-query', value);
  await page.keyboard.press('Enter');
  await page.waitForFunction(value => (new URL(location.href).searchParams.get('q') || '') === value, {}, value);
  await ready(page);
}
const titles = page => page.$$eval('#search-results h2', nodes => nodes.map(node => node.textContent));
async function bounds(page) {
  const outside = await page.$$eval('.site-head a, [data-search] input, [data-search] select, [data-search] button', nodes => nodes.flatMap(node => {
    const r = node.getBoundingClientRect();
    return r.width && (r.left < 0 || r.right > innerWidth) ? [{ label: node.textContent || node.id, left: r.left, right: r.right, width: innerWidth }] : [];
  }));
  assert.deepEqual(outside, [], 'navigation and search controls fit the viewport');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'document fits the viewport width');
}
async function checkSorting() {
  const posts = [
    { title: 'Older body', date: '2020-01-01T12:00:00Z', tags: ['project'], description: 'Earlier entry.', text: 'An older body match for alpha here.', url: new URL('sort-older.html', base).pathname },
    { title: 'Alpha headline', date: '2020-02-01T12:00:00Z', tags: ['project'], description: 'Newer headline entry.', text: 'A newer title match.', url: new URL('sort-headline.html', base).pathname },
    { title: 'Tie Z', date: '2020-03-01T12:00:00Z', tags: ['project'], description: 'Shared date A.', text: 'Body match for alpha on the shared date.', url: new URL('sort-tie-a.html', base).pathname },
    { title: 'Tie A', date: '2020-03-01T12:00:00Z', tags: ['other'], description: 'Shared date B.', text: 'Body match for alpha on the shared date.', url: new URL('sort-tie-b.html', base).pathname },
  ];
  const data = { version: 1, posts };
  const snippets = page => page.$$eval('#search-results li', nodes => Object.fromEntries(nodes.map(node => [node.querySelector('h2').textContent, node.querySelector('p').textContent])));
  const statusText = page => page.$eval('#search-status', el => el.textContent);
  {
    const test = await open({ width: 390, data });
    const { page } = test;
    await ready(page);
    assert.deepEqual(await page.$$eval('#search-sort option', nodes => nodes.map(o => [o.value, o.textContent])), [
      ['', 'Relevance'],
      ['oldest', 'Oldest first'],
      ['newest', 'Newest first'],
    ]);
    // At 390 px Tag and Series have a row each, then Year and Order share one.
    const boxes = await page.evaluate(() => Object.fromEntries(['tag', 'series', 'year', 'sort'].map(name =>
      [name, document.querySelector(`#search-${name}`).getBoundingClientRect().toJSON()])));
    assert(boxes.series.top >= boxes.tag.bottom && boxes.year.top >= boxes.series.bottom, 'tag, series and year are stacked at 390px');
    assert(Math.abs(boxes.year.top - boxes.sort.top) < 2 && boxes.year.right < boxes.sort.left, 'order sits beside year at 390px');
    // A long tag must show in full on phones and just above the breakpoint, also in a wide font
    // where the fields no longer fit side by side.
    for (const [width, font] of [[544, ''], [390, ''], [360, ''], [390, 'monospace'], [360, 'monospace']]) {
      await page.setViewport({ width, height: 844 });
      const fit = await page.evaluate(font => {
        const tag = document.querySelector('#search-tag'), sort = document.querySelector('#search-sort');
        const option = new Option('neural-rendering');
        tag.add(option);
        tag.style.fontFamily = sort.style.fontFamily = font;
        const sizes = [tag, sort].map(select => {
          const probe = select.cloneNode(true);
          probe.removeAttribute('id');
          probe.style.cssText += ';position:absolute;width:max-content';
          document.querySelector('.search-page').append(probe);
          const needed = probe.getBoundingClientRect().width;
          probe.remove();
          return { needed, width: select.getBoundingClientRect().width };
        });
        const overflow = document.documentElement.scrollWidth > innerWidth;
        option.remove();
        tag.style.fontFamily = sort.style.fontFamily = '';
        return { sizes, overflow };
      }, font);
      assert(!fit.overflow && fit.sizes.every(size => size.width >= size.needed - .1),
        `long tag shows in full at ${width}px ${font}: ${JSON.stringify(fit)}`);
    }
    await page.setViewport({ width: 390, height: 844 });
    assert(await page.evaluate(() => getComputedStyle(document.querySelector('#search-query'), '::placeholder').color ===
      getComputedStyle(document.querySelector('#search-help')).color), 'placeholder uses the readable muted colour');
    // Empty search: default newest, oldest first, newest first, back to default.
    assert.deepEqual(await titles(page), ['Tie Z', 'Tie A', 'Alpha headline', 'Older body']);
    assert.equal(await statusText(page), '4 posts.');
    await page.select('#search-sort', 'oldest');
    assert.deepEqual(await titles(page), ['Older body', 'Alpha headline', 'Tie Z', 'Tie A']);
    assert.equal(await statusText(page), '4 posts.');
    assert.equal(new URL(page.url()).searchParams.get('sort'), 'oldest');
    await page.select('#search-sort', 'newest');
    assert.deepEqual(await titles(page), ['Tie Z', 'Tie A', 'Alpha headline', 'Older body']);
    assert.equal(await statusText(page), '4 posts.');
    assert.equal(new URL(page.url()).searchParams.get('sort'), 'newest');
    await page.select('#search-sort', '');
    assert.equal(new URL(page.url()).search, '');
    // Query with older body hit, newer title hit and same-date tie: all three orders differ.
    await submitQuery(page, 'alpha');
    const relevanceStatus = await statusText(page);
    const relevanceSnippets = await snippets(page);
    assert.equal(relevanceStatus, '4 posts matching “alpha”.');
    assert.deepEqual(await titles(page), ['Alpha headline', 'Tie Z', 'Tie A', 'Older body']);
    await page.select('#search-sort', 'oldest');
    assert.deepEqual(await titles(page), ['Older body', 'Alpha headline', 'Tie Z', 'Tie A']);
    assert.equal(await statusText(page), relevanceStatus);
    assert.deepEqual(await snippets(page), relevanceSnippets);
    await page.select('#search-sort', 'newest');
    assert.deepEqual(await titles(page), ['Tie Z', 'Tie A', 'Alpha headline', 'Older body']);
    assert.equal(await statusText(page), relevanceStatus);
    assert.deepEqual(await snippets(page), relevanceSnippets);
    // Tag filter + sort + Back/Forward history.
    await page.select('#search-tag', 'project');
    assert.deepEqual(await titles(page), ['Tie Z', 'Alpha headline', 'Older body']);
    assert.equal(await statusText(page), '3 posts matching “alpha” tagged “project”.');
    await page.select('#search-sort', 'oldest');
    assert.deepEqual(await titles(page), ['Older body', 'Alpha headline', 'Tie Z']);
    assert.equal(await statusText(page), '3 posts matching “alpha” tagged “project”.');
    assert.equal(new URL(page.url()).searchParams.get('q'), 'alpha');
    assert.equal(new URL(page.url()).searchParams.get('tag'), 'project');
    assert.equal(new URL(page.url()).searchParams.get('sort'), 'oldest');
    await page.goBack();
    assert.equal(await page.$eval('#search-sort', el => el.value), 'newest');
    assert.deepEqual(await titles(page), ['Tie Z', 'Alpha headline', 'Older body']);
    await page.goBack();
    assert.equal(await page.$eval('#search-tag', el => el.value), '');
    assert.equal(await page.$eval('#search-sort', el => el.value), 'newest');
    assert.deepEqual(await titles(page), ['Tie Z', 'Tie A', 'Alpha headline', 'Older body']);
    await page.goForward();
    await page.goForward();
    assert.equal(await page.$eval('#search-tag', el => el.value), 'project');
    assert.equal(await page.$eval('#search-sort', el => el.value), 'oldest');
    assert.deepEqual(await titles(page), ['Older body', 'Alpha headline', 'Tie Z']);
    // Tag-only search with sort.
    await submitQuery(page, '');
    assert.equal(await statusText(page), '3 posts tagged “project”.');
    assert.deepEqual(await titles(page), ['Older body', 'Alpha headline', 'Tie Z']);
    await page.select('#search-sort', 'newest');
    assert.equal(await statusText(page), '3 posts tagged “project”.');
    assert.deepEqual(await titles(page), ['Tie Z', 'Alpha headline', 'Older body']);
    assert.equal(test.count(), 1, 'sorting, filtering and history reuse one index fetch');
    // Controls fit at 320 px and 200% browser text without overlap or horizontal overflow.
    const client = await page.createCDPSession();
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await page.setViewport({ width: 320, height: 844 });
    await bounds(page);
    const controlErrors = await page.evaluate(() => {
      const ids = ['search-query', 'search-tag', 'search-series', 'search-year', 'search-sort'];
      const nodes = [...ids.map(id => document.getElementById(id)), document.querySelector('#search-form button[type=submit]')];
      const rects = nodes.map(node => ({ id: node.id || 'submit', rect: node.getBoundingClientRect() }));
      const errors = [];
      for (const { id, rect } of rects) {
        if (rect.height < 44) errors.push(`${id} height ${rect.height}`);
        if (rect.left < 0 || rect.right > innerWidth) errors.push(`${id} outside viewport`);
      }
      for (let i = 1; i < rects.length; i++) {
        if (rects[i].rect.top < rects[i - 1].rect.bottom - 1) errors.push(`${rects[i].id} overlaps ${rects[i - 1].id}`);
      }
      return errors;
    });
    assert.deepEqual(controlErrors, [], 'search controls fit cleanly at 320px and 200% text');
    if (shots) await page.screenshot({ path: `${shots}/sort-320-200.png`, fullPage: true });
    test.checkRequests();
    await test.context.close();
  }
  // Direct links for sort=oldest, sort=newest and unknown sort fallback.
  for (const [queryString, expectedSort, expectedTitles, expectedStatus] of [
    ['?q=alpha&tag=project&sort=oldest', 'oldest', ['Older body', 'Alpha headline', 'Tie Z'], '3 posts matching “alpha” tagged “project”.'],
    ['?q=alpha&sort=newest', 'newest', ['Tie Z', 'Tie A', 'Alpha headline', 'Older body'], '4 posts matching “alpha”.'],
    ['?q=alpha&sort=bogus', '', ['Alpha headline', 'Tie Z', 'Tie A', 'Older body'], '4 posts matching “alpha”.'],
  ]) {
    const test = await open({ width: 1440, data, url: searchURL + queryString });
    const { page } = test;
    await ready(page);
    assert.equal(await page.$eval('#search-sort', el => el.value), expectedSort);
    assert.deepEqual(await titles(page), expectedTitles);
    assert.equal(await statusText(page), expectedStatus);
    assert.equal(test.count(), 1);
    await bounds(page);
    test.checkRequests();
    await test.context.close();
  }
  console.log('PASS sorting: relevance/oldest/newest, same-date URL tie, empty/tag/direct/unknown/history, one fetch and 320px/200% text');
}
async function checkYear() {
  const post = (title, date, tags, text, i) => ({ title, date, tags, text, description: '', url: new URL(`year-${i}.html`, base).pathname });
  const data = { version: 1, posts: [
    // The year is the one written in the date, not the one in UTC.
    post('New Year night', '2021-01-01T00:30:00+01:00', ['project'], 'alpha at midnight', 0),
    post('Later alpha', '2021-06-01T12:00:00Z', ['other'], 'alpha again', 1),
    post('Middle', '2020-06-01T12:00:00Z', ['project'], 'alpha in the middle', 2),
    post('Old', '2019-06-01T12:00:00Z', ['project'], 'beta only', 3),
  ] };
  const statusText = page => page.$eval('#search-status', el => el.textContent);
  const value = (page, id) => page.$eval(`#search-${id}`, el => el.value);
  const param = (page, name) => new URL(page.url()).searchParams.get(name);
  for (const width of [390, 1440]) {
    const test = await open({ width, data });
    const { page } = test;
    await page.setViewport({ width, height: width === 390 ? 844 : 900 });
    await ready(page);
    assert.deepEqual(await page.$$eval('#search-year option', nodes => nodes.map(o => [o.value, o.textContent])),
      [['', 'All years'], ['2021', '2021'], ['2020', '2020'], ['2019', '2019']]);
    await page.select('#search-year', '2021');
    assert.deepEqual(await titles(page), ['Later alpha', 'New Year night']);
    assert.equal(await statusText(page), '2 posts from 2021.');
    assert.equal(param(page, 'year'), '2021');
    assert.equal(await page.$$eval('#search-results time', nodes => nodes.at(-1).textContent), 'Jan 1, 2021');
    assert.equal(await page.$eval('#search-clear', el => el.hidden), false, 'Clear shown for year-only');
    await submitQuery(page, 'alpha');
    await page.select('#search-tag', 'project');
    assert.deepEqual(await titles(page), ['New Year night']);
    assert.equal(await statusText(page), '1 post matching “alpha” tagged “project” from 2021.');
    await page.select('#search-year', '2019');
    assert.equal(await statusText(page), '0 posts match “alpha” tagged “project” from 2019. Try fewer words or another tag or year.');
    await page.select('#search-tag', '');
    assert.equal(await statusText(page), '0 posts match “alpha” from 2019. Try fewer words or another year.');
    await page.goBack();
    await page.goBack();
    assert.equal(await value(page, 'year'), '2021');
    assert.deepEqual(await titles(page), ['New Year night']);
    await page.goForward();
    assert.equal(await value(page, 'year'), '2019');
    await bounds(page);
    if (width === 1440) {
      // Also in a wider font than this machine's, the fields never leave one alone on a row.
      const tops = await page.evaluate(() => ['tag', 'series', 'year', 'sort'].map(name => {
        const select = document.querySelector(`#search-${name}`);
        select.style.fontFamily = 'monospace';
        return select;
      }).map(select => select.getBoundingClientRect().top));
      assert(Math.abs(tops[0] - tops[1]) < 2 && Math.abs(tops[2] - tops[3]) < 2, `Tag and Series, Year and Order share rows: ${tops}`);
    }
    if (shots) await page.screenshot({ path: `${shots}/year-${width}.png`, fullPage: true });
    await page.click('#search-clear');
    assert.equal(await value(page, 'year'), '');
    assert.equal(new URL(page.url()).search, '');
    assert.equal((await titles(page)).length, 4);
    assert.equal(await page.$eval('#search-clear', el => el.hidden), true);
    assert.equal(test.count(), 1, 'year filtering, history and Clear reuse one index fetch');
    test.checkRequests();
    await test.context.close();
  }
  for (const [queryString, expected, count, status] of [
    ['?year=2020', '2020', 1, '1 post from 2020.'],
    ['?q=alpha&tag=project&year=2020&sort=oldest', '2020', 1, '1 post matching “alpha” tagged “project” from 2020.'],
    ['?year=1999', '1999', 0, '0 posts from 1999. Choose another year.'],
    ['?year=abc', '', 4, '4 posts.'],
  ]) {
    const test = await open({ width: 1440, data, url: searchURL + queryString });
    const { page } = test;
    await ready(page);
    assert.equal(await value(page, 'year'), expected, queryString);
    assert.equal((await titles(page)).length, count, queryString);
    assert.equal(await statusText(page), status);
    if (expected === '1999') {
      assert.equal(await page.$eval('#search-year option:checked', el => el.textContent), '1999 (not in archive)');
      await page.click('#search-clear');
      assert.equal(await page.$('#search-year [data-unknown]'), null);
    }
    await bounds(page);
    test.checkRequests();
    await test.context.close();
  }
  // A known year is not called missing while the index loads or after it failed; an empty index has no filter to suggest.
  {
    const test = await open({ data, fault: 'http', url: searchURL + '?year=2020&tag=project' });
    const { page } = test;
    await page.waitForFunction(() => !document.querySelector('#search-retry').hidden);
    for (const [id, expected] of [['year', '2020'], ['tag', 'project']]) {
      assert.equal(await page.$eval(`#search-${id} option:checked`, el => el.textContent), expected);
    }
    test.checkRequests();
    await test.context.close();
    const empty = await open({ data: { version: 1, posts: [] } });
    await ready(empty.page);
    assert.equal(await statusText(empty.page), '0 posts.');
    await empty.context.close();
  }
  // The published index: a direct link lists exactly that year, and projects step aside for a year.
  {
    const year = actual.posts[0].date.slice(0, 4);
    const test = await open({ url: `${searchURL}?year=${year}` });
    const { page } = test;
    await ready(page);
    assert.equal((await titles(page)).length, actual.posts.filter(entry => entry.date.startsWith(year)).length);
    await submitQuery(page, 'dust');
    assert.equal(await page.$eval('#search-projects', el => el.hidden), true, 'a year hides live projects');
    await page.select('#search-year', '');
    assert.equal(await page.$eval('#search-projects', el => el.hidden), false);
    test.checkRequests();
    await test.context.close();
  }
  console.log('PASS year: options, year-only, words + tag + year, direct/unknown/invalid links, history, Clear, projects, 390/1440px');
}
// Registered series in _data/series.yml, in the order of the Series select.
const registeredSeries = [['iron-tide', 'Iron Tide'], ['noatun-neural', 'Noatun Neural'], ['ai-avatar', 'Building an AI Avatar'], ['armada-games', 'Games inside Armada']];
// The published index fills Tag, Series and Year; the form keeps its height and rows when it arrives.
async function checkSteadyForm() {
  for (const [width, font] of [[360, ''], [390, ''], [515, ''], [575, ''], [576, ''], [768, ''], [1440, ''], [390, 'monospace'], [515, 'monospace'], [576, 'monospace'], [1440, 'monospace']]) {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 900 });
    await page.setRequestInterception(true);
    let release;
    const held = new Promise(resolve => { release = resolve; });
    page.on('request', async request => {
      if (request.url().includes('search-index.json')) await held;
      request.continue();
    });
    const measure = () => page.evaluate(() => ({
      tops: ['tag', 'series', 'year', 'sort'].map(name => Math.round(document.querySelector(`#search-${name}`).getBoundingClientRect().top)),
      height: Math.round(document.querySelector('#search-form').getBoundingClientRect().height),
    }));
    await page.goto(searchURL, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !document.querySelector('#search-form').hidden);
    if (font) await page.addStyleTag({ content: `.search-page select { font-family: ${font} !important; }` });
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.$$eval('#search-series option', nodes => nodes.length), 1);
    const before = await measure();
    release();
    await page.waitForFunction(() => document.querySelectorAll('#search-series option').length > 1);
    assert.deepEqual(await measure(), before, `the form keeps its rows when the index arrives at ${width}px ${font}`);
    await page.close();
  }
  console.log('PASS steady form: rows and height unchanged when the published index arrives, 360-1440px, also in a wide font');
}
async function checkSeries() {
  const post = (title, date, series, tags, text, i) => ({ title, date, tags, text, description: '', url: new URL(`series-${i}.html`, base).pathname, ...(series && { series }) });
  const data = { version: 1, posts: [
    post('Outside', '2021-03-01T12:00:00Z', '', ['project'], 'alpha outside', 9),
    post('Unregistered', '2021-02-01T12:00:00Z', 'no-such', ['project'], 'alpha', 8),
    // Equal dates are numbered by unescaped URL (z before ä), as in the article's series box.
    post('Tie B', '2020-12-31T12:00:00Z', 'iron-tide', ['other'], 'alpha', 'ä'),
    post('Alpha tie A', '2020-12-31T12:00:00Z', 'iron-tide', ['project'], 'words', 'z'),
    post('Finale', '2021-01-01T12:00:00Z', 'iron-tide', ['project'], 'alpha at last', 0),
  ] };
  const statusText = page => page.$eval('#search-status', el => el.textContent);
  const labels = page => page.$$eval('#search-results li', nodes => nodes.map(li => li.querySelector('.search-series')?.textContent ?? ''));
  const part = n => `Iron Tide, part ${n} of 3`;
  for (const width of [390, 1440]) {
    const test = await open({ width, data });
    const { page } = test;
    await ready(page);
    assert.deepEqual(await page.$$eval('#search-series option', nodes => nodes.map(o => [o.value, o.textContent])),
      [['', 'All series'], ['iron-tide', 'Iron Tide']], 'a registered series without posts in the index is not offered');
    assert.deepEqual(await labels(page), ['', '', part(3), part(2), part(1)]);
    await page.select('#search-series', 'iron-tide');
    assert.equal(new URL(page.url()).search, '?series=iron-tide');
    assert.deepEqual(await titles(page), ['Alpha tie A', 'Tie B', 'Finale'], 'a series alone is listed in reading order');
    assert.deepEqual(await labels(page), [part(1), part(2), part(3)]);
    assert.equal(await statusText(page), '3 posts in the series “Iron Tide”.');
    assert.equal(await page.$eval('#search-clear', el => el.hidden), false);
    await bounds(page);
    if (shots) await page.screenshot({ path: `${shots}/series-${width}.png`, fullPage: true });
    await page.select('#search-sort', 'newest');
    assert.deepEqual(await titles(page), ['Finale', 'Tie B', 'Alpha tie A']);
    assert.deepEqual(await labels(page), [part(3), part(2), part(1)]);
    await page.select('#search-sort', 'oldest');
    assert.deepEqual(await titles(page), ['Tie B', 'Alpha tie A', 'Finale']);
    await page.select('#search-sort', '');
    await submitQuery(page, 'alpha');
    assert.deepEqual(await titles(page), ['Alpha tie A', 'Finale', 'Tie B'], 'words sort by relevance');
    await page.select('#search-tag', 'project');
    await page.select('#search-year', '2021');
    assert.deepEqual(await labels(page), [part(3)], 'the part number counts the whole series');
    assert.equal(await statusText(page), '1 post matching “alpha” tagged “project” in the series “Iron Tide” from 2021.');
    await submitQuery(page, 'nothing');
    assert.equal(await statusText(page), '0 posts match “nothing” tagged “project” in the series “Iron Tide” from 2021. Try fewer words or another tag, series or year.');
    await page.click('#search-clear');
    assert.equal(new URL(page.url()).search, '');
    assert.equal(await page.$eval('#search-series', el => el.value), '');
    assert.equal((await titles(page)).length, 5);
    await page.goBack();
    assert.equal(await page.$eval('#search-series', el => el.value), 'iron-tide');
    await page.goBack();
    assert.deepEqual(await titles(page), ['Finale']);
    await page.goForward();
    await page.goForward();
    assert.equal(await page.$eval('#search-series', el => el.value), '');
    assert.equal(test.count(), 1);
    test.checkRequests();
    await test.context.close();
  }
  for (const key of ['no-such', 'constructor']) {
    const test = await open({ data, url: `${searchURL}?series=${key}` });
    const { page } = test;
    await ready(page);
    assert.equal(await page.$eval('#search-series option:checked', el => el.textContent), key + ' (not in archive)');
    assert.equal(await statusText(page), `0 posts in the series “${key}”. Choose another series.`);
    await page.click('#search-clear');
    assert.equal(await page.$('#search-series [data-unknown]'), null);
    test.checkRequests();
    await test.context.close();
  }
  {
    const test = await open({ data, fault: 'http', url: searchURL + '?series=iron-tide' });
    const { page } = test;
    await page.waitForFunction(() => !document.querySelector('#search-retry').hidden);
    assert.equal(await page.$eval('#search-series option:checked', el => el.textContent), 'Iron Tide');
    await page.click('#search-retry');
    await ready(page);
    assert.equal((await titles(page)).length, 3);
    await test.context.close();
  }
  // Each published series matches the box in one of its articles, link by link and number by number.
  for (const [key, name] of registeredSeries) {
    const test = await open({ url: searchURL + '?series=' + key, width: 1440 });
    const { page } = test;
    await ready(page);
    const found = await page.$$eval('#search-results li', nodes => nodes.map(li =>
      [li.querySelector('h2 a').href, li.querySelector('.search-series').textContent]));
    assert.deepEqual(await page.$$eval('#search-series option', nodes => nodes.map(o => [o.value, o.textContent])), [['', 'All series'], ...registeredSeries]);
    await submitQuery(page, 'iron');
    assert.equal(await page.$eval('#search-projects', el => el.hidden), true);
    test.checkRequests();
    await page.goto(found[0][0], { waitUntil: 'domcontentloaded' });
    let box = await page.$$eval('#post-series li a', links => links.map(a => a.href));
    // A series of two parts has no list: its box is the article and the one link to the other part (t1509).
    if (!box.length) box = await page.$eval('#post-series .series-links a', link =>
      link.rel === 'prev' ? [link.href, location.href.split('#')[0]] : [location.href.split('#')[0], link.href]);
    assert(box.length > 1);
    assert.deepEqual(found, box.map((href, i) => [href, `${name}, part ${i + 1} of ${box.length}`]));
    await test.context.close();
  }
  console.log('PASS series: options, reading order, part numbers, words + tag + series + year + order, unknown/failed, history, Clear, article parity, 390/1440px');
}
async function checkExcerpts(width) {
  const ring = 'a\u030a';
  const emoji = '👩🏽‍💻';
  const longTerm = 'z'.repeat(190);
  const cases = [
    { title: 'Long word', text: 'intro ' + 'x'.repeat(240) + ' nål i slutet', expected: 'nål i slutet' },
    { title: 'Combining marks', text: (ring + ' ').repeat(180) + 'nål', expected: ring + ' nål' },
    { title: 'Ligatures', text: 'ﬃ '.repeat(120) + 'oﬃce NÅL' + ' efter'.repeat(60), expected: 'oﬃce NÅL' },
    { title: 'Emoji', text: 'nål ' + 'x'.repeat(184) + 'ﬃ' + emoji + ' vidare', expected: 'nål' },
    { title: 'First hit', text: 'första nål ' + 'ord '.repeat(70) + 'andra nål', expected: 'första nål' },
    { title: 'Nål in title', description: 'Title fallback.', text: 'Body.' },
    { title: 'Description', description: 'Nål in description.', text: 'Body.' },
    { title: 'Full length', text: 'före '.repeat(30) + longTerm + ' efter' },
  ];
  const posts = cases.map(({ title, text, description = '' }, i) => ({
    title, text, description, date: '2020-01-01', tags: [], url: new URL(`excerpt-${i}.html`, base).pathname,
  }));
  const test = await open({ width, data: { version: 1, posts } });
  const { page } = test;
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    [...document.querySelectorAll('#search-status, #search-results p')].every(node =>
      node.clientHeight > 0 && node.scrollWidth <= node.clientWidth));
  await ready(page);
  await submitQuery(page, 'nål');
  const snippets = await page.$$eval('#search-results li', nodes => Object.fromEntries(nodes.map(node =>
    [node.querySelector('h2').textContent, node.querySelector('p').textContent])));
  if (shots) await page.screenshot({ path: `${shots}/excerpts-${width}.png`, fullPage: true });
  const missing = cases.filter(({ title, expected }) => expected && !snippets[title]?.includes(expected));
  assert.deepEqual(missing.map(item => item.title), [], 'first body match in original spelling');
  const graphemes = new Intl.Segmenter();
  for (const { title, description, expected, text } of cases) {
    if (description) assert.equal(snippets[title], description);
    if (!expected) continue;
    const snippet = snippets[title];
    const content = snippet.replace(/^…|…$/gu, '');
    assert(text.includes(content), title);
    assert([...graphemes.segment(content)].length <= 190, title);
    assert.equal(snippet.startsWith('…'), !text.startsWith(content), title);
    assert.equal(snippet.endsWith('…'), !text.endsWith(content), title);
  }
  assert(snippets.Emoji.endsWith('ﬃ' + emoji + '…'), 'keep the ligature and whole emoji at the cut');
  assert(await fits(), `visible excerpts at ${width}px`);
  await submitQuery(page, 'andra nål');
  assert.match(await page.$eval('#search-results p', el => el.textContent), /^första nål /);
  assert.deepEqual(await page.$$eval('#search-results p mark', nodes => nodes.map(n => n.textContent)), ['nål']);
  await submitQuery(page, 'fice'); // starts inside the ligature
  assert.match(await page.$eval('#search-results p', el => el.textContent), /oﬃce/);
  assert.deepEqual(await page.$$eval('#search-results p mark', nodes => nodes.map(n => n.textContent)), ['ﬃce']);
  await submitQuery(page, longTerm);
  assert.equal(await page.$eval('#search-results p', el => el.textContent), '…' + longTerm + '…');
  assert.equal(await page.$eval('#search-results p .search-lead mark', el => el.textContent), longTerm);
  assert(await fits(), `full-length term fits at ${width}px`);
  if (shots) await page.screenshot({ path: `${shots}/long-term-${width}.png`, fullPage: true });
  assert(await page.$eval('#search-results p', node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()];
    return lines.some(rect => rect.top === lines[0].top && rect.width > node.clientWidth / 2);
  }), `the ellipsis shares the first line with the long term at ${width}px`);
  assert.equal(test.count(), 1);
  test.checkRequests();
  await test.context.close();
  console.log(`PASS ${width}px: first match, long words, Unicode, ellipses, fallbacks and one index request`);
}
async function checkTagsSearch() {
  const tagPosts = new Map();
  for (const post of actual.posts) {
    for (const tag of post.tags) {
      if (!tagPosts.has(tag)) tagPosts.set(tag, []);
      tagPosts.get(tag).push(post);
    }
  }
  const bySize = [...tagPosts.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const [multiTag, multiPosts] = bySize.find(([, posts]) => posts.length >= 2) || [];
  assert(multiTag, 'expected a tag with multiple posts');
  const [singleTag] = bySize.find(([, posts]) => posts.length === 1) || [];
  assert(singleTag, 'expected a tag with a single post');

  // Pick a hyphenated multi-post tag and a word from one of its titles that narrows the tag's posts.
  let hyphenTag, hyphenPosts, hyphenWord, hyphenTarget;
  for (const [tag, posts] of bySize) {
    if (!tag.includes('-') || posts.length < 2) continue;
    for (const post of posts) {
      const words = [...new Set((post.title.toLowerCase().match(/[a-z]{4,}/g) || []))];
      const match = words.find(word => {
        const hits = posts.filter(candidate =>
          [candidate.title, candidate.description, candidate.text, ...candidate.tags].some(value => value.toLowerCase().includes(word)));
        return hits.length >= 1 && hits.length < posts.length;
      });
      if (match) {
        hyphenTag = tag;
        hyphenPosts = posts;
        hyphenWord = match;
        hyphenTarget = post;
        break;
      }
    }
    if (hyphenTag) break;
  }
  assert(hyphenTag, 'expected a hyphenated tag with multiple posts and a narrowing query word');

  const checkTagsLayout = async (page, label) => {
    const issues = await page.evaluate(() => {
      const errors = [];
      if (document.documentElement.scrollWidth > innerWidth) {
        errors.push(`overflow ${document.documentElement.scrollWidth} > ${innerWidth}`);
      }
      for (const group of document.querySelectorAll('.tag-group')) {
        const h2 = group.querySelector('.tag-head h2');
        const link = group.querySelector('.tag-search');
        const firstPost = group.querySelector('.list a');
        for (const node of [h2, link]) {
          if (!node) continue;
          const r = node.getBoundingClientRect();
          if (r.left < -0.5 || r.right > innerWidth + 0.5) errors.push(`${group.id} ${node.tagName} outside viewport (${r.left}..${r.right} / ${innerWidth})`);
        }
        if (h2 && link) {
          const hr = h2.getBoundingClientRect();
          const lr = link.getBoundingClientRect();
          const separated = lr.left >= hr.right - 1 || hr.left >= lr.right - 1 || lr.top >= hr.bottom - 1 || hr.top >= lr.bottom - 1;
          if (!separated) errors.push(`${group.id} heading and search link overlap`);
          if (firstPost) {
            const pr = firstPost.getBoundingClientRect();
            if (pr.top < lr.bottom - 1) errors.push(`${group.id} search link overlaps first post`);
          }
        }
      }
      return errors;
    });
    assert.deepEqual(issues, [], `tags layout ${label}`);
  };

  let multiId, hyphenId;
  // 1. Desktop tags page: verify links, single-post omission, cloud/anchors, focus, multi-post tag search and Back.
  {
    const test = await open({ width: 1440, url: tagsURL });
    const { page } = test;
    assert.equal(test.count(), 0, 'tags page does not fetch search-index.json');
    const summary = await page.evaluate(() => {
      const cloud = [...document.querySelectorAll('.tags.cloud a')].map(a => a.getAttribute('href'));
      const groups = [...document.querySelectorAll('.tag-group')].map(group => {
        const h2 = group.querySelector('.tag-head h2');
        const links = [...group.querySelectorAll('.tag-search')];
        return {
          id: group.id,
          tag: h2?.textContent.trim() || '',
          postCount: group.querySelectorAll('.list > li > a').length,
          searchLinks: links.map(a => ({ href: a.href, text: a.textContent.trim() })),
        };
      });
      return { cloud, groups };
    });
    assert(summary.groups.length === tagPosts.size, `tags page has ${summary.groups.length} groups, expected ${tagPosts.size}`);
    for (const group of summary.groups) {
      assert(summary.cloud.includes('#' + group.id), `cloud links to #${group.id}`);
      const expectedPosts = tagPosts.get(group.tag);
      assert(expectedPosts, `unknown tag ${group.tag} on tags page`);
      assert.equal(group.postCount, expectedPosts.length, `post count for ${group.tag}`);
      if (group.postCount >= 2) {
        assert.equal(group.searchLinks.length, 1, `expected one search link for ${group.tag}`);
        const target = new URL(group.searchLinks[0].href);
        assert.equal(target.origin + target.pathname, searchURL);
        assert.equal(target.searchParams.get('tag'), group.tag);
        assert(group.searchLinks[0].text.startsWith(`Search in ${group.tag}`), group.searchLinks[0].text);
      } else {
        assert.equal(group.searchLinks.length, 0, `single-post tag ${group.tag} has no search link`);
      }
    }
    const singleGroup = summary.groups.find(g => g.tag === singleTag);
    assert.equal(singleGroup.postCount, 1);
    assert.equal(singleGroup.searchLinks.length, 0, `single-post tag ${singleTag} has no extra search link`);
    multiId = summary.groups.find(g => g.tag === multiTag).id;
    hyphenId = summary.groups.find(g => g.tag === hyphenTag).id;
    await checkTagsLayout(page, '1440px');
    // Tag cloud anchor jump still targets the tag section.
    await page.click(`.tags.cloud a[href="#${multiId}"]`);
    assert.equal(await page.evaluate(() => location.hash), '#' + multiId);
    // Keyboard focus and navigation from multi-post tag heading to prefiltered search.
    const multiSelector = `#${multiId} .tag-search`;
    await page.focus(multiSelector);
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(sel => document.activeElement === document.querySelector(sel), multiSelector), true);
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
    await page.evaluate(id => document.getElementById(id).scrollIntoView({ behavior: 'instant' }), multiId);
    if (shots) await page.screenshot({ path: `${shots}/tags-1440.png` });
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.keyboard.press('Enter')]);
    await ready(page);
    assert.equal(new URL(page.url()).searchParams.get('tag'), multiTag);
    assert.equal(await page.$eval('#search-tag', el => el.value), multiTag);
    assert.equal((await titles(page)).length, multiPosts.length);
    assert.equal(await page.$eval('#search-status', el => el.textContent), `${multiPosts.length} posts tagged “${multiTag}”.`);
    assert.equal(test.count(), 1, 'exactly one index request after following a tag search link');
    await page.goBack({ waitUntil: 'networkidle2' });
    assert.equal(new URL(page.url()).pathname, new URL(tagsURL).pathname);
    assert.equal(test.count(), 1, 'returning to tags page does not fetch search-index.json');
    test.checkRequests();
    await test.context.close();
  }

  // 2. Mobile 390px + 320px/200% text + focus + hyphenated tag + free-text search + Back to Tags.
  {
    const test = await open({ width: 390, url: tagsURL });
    const { page } = test;
    assert.equal(test.count(), 0);
    await checkTagsLayout(page, '390px');
    const hyphenSelector = `#${hyphenId} .tag-search`;
    await page.evaluate(id => document.getElementById(id).scrollIntoView({ behavior: 'instant' }), hyphenId);
    if (shots) await page.screenshot({ path: `${shots}/tags-390.png` });
    // 320 px with 200% browser text and visible focus on the hyphenated tag's search link.
    const client = await page.createCDPSession();
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await page.setViewport({ width: 320, height: 844 });
    await checkTagsLayout(page, '320px 200%');
    await page.focus(hyphenSelector);
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(sel => document.activeElement === document.querySelector(sel), hyphenSelector), true);
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
    await page.evaluate(id => document.getElementById(id).scrollIntoView({ behavior: 'instant' }), hyphenId);
    if (shots) await page.screenshot({ path: `${shots}/tags-320-200.png` });
    await client.send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
    await page.setViewport({ width: 390, height: 844 });
    // Follow the hyphenated tag search link, then narrow with free text and navigate Back to Tags.
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.click(hyphenSelector)]);
    await ready(page);
    assert.equal(new URL(page.url()).searchParams.get('tag'), hyphenTag);
    assert.equal(await page.$eval('#search-tag', el => el.value), hyphenTag);
    assert.equal((await titles(page)).length, hyphenPosts.length);
    assert.equal(await page.$eval('#search-status', el => el.textContent), `${hyphenPosts.length} posts tagged “${hyphenTag}”.`);
    assert.equal(test.count(), 1);
    await submitQuery(page, hyphenWord);
    assert.equal(new URL(page.url()).searchParams.get('tag'), hyphenTag);
    assert.equal(new URL(page.url()).searchParams.get('q'), hyphenWord);
    assert.equal(await page.$eval('#search-tag', el => el.value), hyphenTag);
    const narrowedHrefs = await page.$$eval('#search-results h2 a', nodes => nodes.map(a => {
      const u = new URL(a.href);
      u.hash = '';
      return u.href;
    }));
    const allowedHrefs = new Set(hyphenPosts.map(post => new URL(post.url, base).href));
    assert(narrowedHrefs.length >= 1 && narrowedHrefs.length < hyphenPosts.length, `expected narrowed results for ${hyphenWord} in ${hyphenTag}`);
    assert(narrowedHrefs.every(href => allowedHrefs.has(href)), 'all narrowed results stay inside the selected tag');
    assert(narrowedHrefs.includes(new URL(hyphenTarget.url, base).href), 'narrowed results include expected post');
    assert.equal(test.count(), 1, 'free-text search within tag reuses the single index fetch');
    await page.goBack();
    assert.equal(await page.$eval('#search-query', el => el.value), '');
    assert.equal(await page.$eval('#search-tag', el => el.value), hyphenTag);
    assert.equal((await titles(page)).length, hyphenPosts.length);
    await page.goBack({ waitUntil: 'networkidle2' });
    assert.equal(new URL(page.url()).pathname, new URL(tagsURL).pathname);
    assert.equal(test.count(), 1);
    test.checkRequests();
    await test.context.close();
  }

  // 3. Tags page works without JavaScript and never requests search-index.json.
  {
    const test = await open({ js: false, url: tagsURL });
    const { page } = test;
    assert.equal(test.count(), 0);
    await page.focus(`#${hyphenId} .tag-search`);
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.keyboard.press('Enter')]);
    assert.equal(new URL(page.url()).pathname, new URL(searchURL).pathname);
    assert.equal(new URL(page.url()).searchParams.get('tag'), hyphenTag);
    assert.equal(await page.$eval('form', el => getComputedStyle(el).display), 'none');
    assert.equal(await page.$eval('#search-projects', el => getComputedStyle(el).display), 'none');
    assert.equal(test.count(), 0);
    test.checkRequests();
    await test.context.close();
  }

  // 4. Coarse-pointer touch target on .tag-search (t976): larger hit area via ::after without
  //    increasing row height, moving text, covering h2/first post or expanding the focus ring.
  {
    const wrappedId = 'neural-rendering', inlineId = 'code-quality';
    const measureGroup = (page, id) => page.evaluate(id => {
      const group = document.getElementById(id);
      const head = group.querySelector('.tag-head');
      const h2 = head.querySelector('h2');
      const link = head.querySelector('.tag-search');
      const post = group.querySelector('.list a');
      const hr = h2.getBoundingClientRect(), lr = link.getBoundingClientRect(), pr = post.getBoundingClientRect();
      const headRect = head.getBoundingClientRect();
      const after = getComputedStyle(link, '::after');
      return {
        coarse: matchMedia('(pointer: coarse)').matches,
        wrapped: lr.top >= hr.bottom - 1,
        headHeight: headRect.height,
        // Within the group: the cloud above is taller on touch screens (t1509), which moves every group down.
        linkTop: lr.top - group.getBoundingClientRect().top, linkLeft: lr.left, linkWidth: lr.width, linkHeight: lr.height,
        postTop: pr.top - group.getBoundingClientRect().top,
        afterContent: after.content,
      };
    }, id);
    const fineTest = await open({ width: 390, url: tagsURL, touch: false });
    const fineBaseline = {
      [wrappedId]: await measureGroup(fineTest.page, wrappedId),
      [inlineId]: await measureGroup(fineTest.page, inlineId),
    };
    assert.equal(fineBaseline[wrappedId].coarse, false, 'fine pointer does not match pointer: coarse');
    assert.equal(fineBaseline[wrappedId].wrapped, true, `${wrappedId} wraps at 390px`);
    assert.equal(fineBaseline[inlineId].wrapped, false, `${inlineId} sits on one row at 390px`);
    assert.equal(fineBaseline[wrappedId].afterContent, 'none', 'no touch-target ::after on fine pointer');
    assert.equal(fineBaseline[inlineId].afterContent, 'none', 'no touch-target ::after on fine pointer');
    fineTest.checkRequests();
    await fineTest.context.close();

    const checkCoarseTargets = async (page, label, { checkBaseline = false } = {}) => {
      const report = await page.evaluate((wrappedId, inlineId) => {
        const errors = [];
        if (!matchMedia('(pointer: coarse)').matches) errors.push('expected pointer: coarse');
        if (document.documentElement.scrollWidth > innerWidth) {
          errors.push(`overflow ${document.documentElement.scrollWidth} > ${innerWidth}`);
        }
        const details = {};
        for (const group of document.querySelectorAll('.tag-group')) {
          const h2 = group.querySelector('.tag-head h2');
          const link = group.querySelector('.tag-search');
          const post = group.querySelector('.list a');
          if (!link) continue;
          const hr = h2.getBoundingClientRect();
          const lr = link.getBoundingClientRect();
          const pr = post.getBoundingClientRect();
          const after = getComputedStyle(link, '::after');
          if (after.position !== 'absolute') {
            errors.push(`${group.id} ::after position ${after.position}`);
            continue;
          }
          const topOff = parseFloat(after.top), leftOff = parseFloat(after.left);
          const ar = {
            top: lr.top + topOff,
            left: lr.left + leftOff,
            right: lr.left + leftOff + parseFloat(after.width),
            bottom: lr.top + topOff + parseFloat(after.height),
            width: parseFloat(after.width),
            height: parseFloat(after.height),
          };
          if (ar.height < Math.max(28, lr.height + 8)) errors.push(`${group.id} ::after height ${ar.height.toFixed(1)}px too small (link ${lr.height.toFixed(1)}px)`);
          if (ar.left < -0.5 || ar.right > innerWidth + 0.5) errors.push(`${group.id} ::after outside viewport (${ar.left.toFixed(1)}..${ar.right.toFixed(1)} / ${innerWidth})`);
          const overlaps = (a, b) => a.left < b.right - 0.1 && a.right > b.left + 0.1 && a.top < b.bottom - 0.1 && a.bottom > b.top + 0.1;
          if (overlaps(ar, hr)) errors.push(`${group.id} ::after overlaps heading`);
          if (overlaps(ar, pr)) errors.push(`${group.id} ::after overlaps first post`);
          if (group.id === wrappedId || group.id === inlineId) {
            details[group.id] = {
              wrapped: lr.top >= hr.bottom - 1,
              headHeight: group.querySelector('.tag-head').getBoundingClientRect().height,
              linkTop: lr.top - group.getBoundingClientRect().top, linkLeft: lr.left, linkWidth: lr.width, linkHeight: lr.height,
              postTop: pr.top - group.getBoundingClientRect().top, afterHeight: ar.height, afterWidth: ar.width,
            };
          }
        }
        return { errors, details };
      }, wrappedId, inlineId);
      assert.deepEqual(report.errors, [], `coarse touch targets ${label}`);
      if (checkBaseline) {
        for (const id of [wrappedId, inlineId]) {
          const baseRow = fineBaseline[id], coarseRow = report.details[id];
          assert(Math.abs(coarseRow.headHeight - baseRow.headHeight) <= 0.5, `${label} ${id} head height unchanged`);
          assert(Math.abs(coarseRow.linkTop - baseRow.linkTop) <= 0.5, `${label} ${id} text top unchanged`);
          assert(Math.abs(coarseRow.linkLeft - baseRow.linkLeft) <= 0.5, `${label} ${id} text left unchanged`);
          assert(Math.abs(coarseRow.linkHeight - baseRow.linkHeight) <= 0.5, `${label} ${id} link box height unchanged (${coarseRow.linkHeight} vs ${baseRow.linkHeight})`);
          assert(Math.abs(coarseRow.postTop - baseRow.postTop) <= 0.5, `${label} ${id} first post position unchanged`);
        }
      }
      // Verify real elementFromPoint hit testing on both wrapped (neural-rendering) and inline (code-quality) tags.
      for (const id of [wrappedId, inlineId]) {
        await page.evaluate(id => document.querySelector(`#${id} .tag-head`).scrollIntoView({ block: 'center', behavior: 'instant' }), id);
        const hitIssues = await page.evaluate(id => {
          const group = document.getElementById(id);
          const h2 = group.querySelector('.tag-head h2');
          const link = group.querySelector('.tag-search');
          const post = group.querySelector('.list a');
          const hr = h2.getBoundingClientRect(), lr = link.getBoundingClientRect(), pr = post.getBoundingClientRect();
          const issues = [];
          const hit = (x, y) => document.elementFromPoint(x, y);
          const midX = lr.left + lr.width / 2, midY = lr.top + lr.height / 2;
          if (!link.contains(hit(midX, lr.top - 4))) issues.push('4px above text missed link');
          if (!link.contains(hit(midX, lr.bottom + 4))) issues.push('4px below text missed link');
          if (!link.contains(hit(lr.left - 5, midY))) issues.push('5px left of text missed link');
          if (!link.contains(hit(lr.right + 5, midY))) issues.push('5px right of text missed link');
          if (hit(hr.left + Math.min(20, hr.width / 2), hr.bottom - 1) !== h2) issues.push('heading bottom covered by link');
          if (!post.contains(hit(pr.left + Math.min(20, pr.width / 2), pr.top + 1))) issues.push('first post top covered by link');
          return issues;
        }, id);
        assert.deepEqual(hitIssues, [], `elementFromPoint ${label} #${id}`);
      }
    };

    for (const scheme of ['light', 'dark']) {
      const test = await open({ width: 390, url: tagsURL, touch: true, scheme, reducedMotion: true });
      const { page } = test;
      await checkCoarseTargets(page, `390px ${scheme}`, { checkBaseline: true });
      // Focus ring stays tight around the text (no touch-target padding inflating the link box).
      for (const id of [wrappedId, inlineId]) {
        const sel = `#${id} .tag-search`;
        await page.evaluate(id => document.querySelector(`#${id} .tag-head`).scrollIntoView({ block: 'center', behavior: 'instant' }), id);
        await page.focus(sel);
        await page.keyboard.down('Shift');
        await page.keyboard.press('Tab');
        await page.keyboard.up('Shift');
        await page.keyboard.press('Tab');
        const focusBox = await page.evaluate(sel => {
          const el = document.querySelector(sel);
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return {
            active: document.activeElement === el,
            outline: s.outlineStyle,
            width: parseFloat(s.outlineWidth),
            offset: parseFloat(s.outlineOffset),
            padY: parseFloat(s.paddingTop) + parseFloat(s.paddingBottom),
            height: r.height,
          };
        }, sel);
        assert(focusBox.active && focusBox.outline !== 'none' && focusBox.width >= 2 && focusBox.offset <= 3.1 && focusBox.padY === 0 && focusBox.height < 22,
          `focus outline stays snug around text box on ${id} (${scheme}): ${JSON.stringify(focusBox)}`);
        if (shots) await page.screenshot({ path: `${shots}/tags-touch-${id}-390-${scheme}.png` });
      }
      // 320px at 200% browser text in light and dark schemes.
      const client = await page.createCDPSession();
      await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
      await page.setViewport({ width: 320, height: 844, isMobile: true, hasTouch: true });
      await checkCoarseTargets(page, `320px 200% ${scheme}`);
      await page.evaluate(id => document.querySelector(`#${id} .tag-head`).scrollIntoView({ block: 'center', behavior: 'instant' }), wrappedId);
      if (shots) await page.screenshot({ path: `${shots}/tags-touch-320-200-${scheme}.png` });
      // Reset to 390px 100% and verify a real tap 4px below the link text opens tag search.
      if (scheme === 'light') {
        await client.send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        await page.evaluate(id => document.querySelector(`#${id} .tag-head`).scrollIntoView({ block: 'center', behavior: 'instant' }), wrappedId);
        const tapPoint = await page.$eval(`#${wrappedId} .tag-search`, el => {
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.bottom + 4 };
        });
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'networkidle2' }),
          page.touchscreen.tap(tapPoint.x, tapPoint.y),
        ]);
        await ready(page);
        assert.equal(new URL(page.url()).searchParams.get('tag'), wrappedId);
      }
      test.checkRequests();
      await test.context.close();
    }
  }

  // 5. Tag cloud anchor landing position (t977): lands just below the sticky header without
  //    .year's extra 5rem scroll-margin, and stays clear of the wrapped menu at 200% text.
  {
    const verifyJump = async (page, label, standard, { checkTight = false, screenshot = null } = {}) => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click('.tags.cloud a[href="#neural-rendering"]');
      assert.equal(await page.evaluate(() => location.hash), '#neural-rendering', `${label}: hash updated`);
      const pos = await page.evaluate(() => {
        const head = document.querySelector('.site-head').getBoundingClientRect();
        const group = document.getElementById('neural-rendering');
        const gr = group.getBoundingClientRect();
        const hr = group.querySelector('h2').getBoundingClientRect();
        const prevH2 = group.previousElementSibling.querySelector('h2').getBoundingClientRect();
        return {
          headBottom: head.bottom,
          groupTop: gr.top,
          h2Top: hr.top,
          prevH2Bottom: prevH2.bottom,
          overflow: document.documentElement.scrollWidth > innerWidth,
          innerHeight,
        };
      });
      assert(!pos.overflow, `${label}: no horizontal overflow`);
      assert(pos.groupTop >= pos.headBottom + 5, `${label}: group top ${pos.groupTop.toFixed(1)}px clear of header ${pos.headBottom.toFixed(1)}px`);
      assert(pos.h2Top >= pos.headBottom + 5 && pos.h2Top < pos.innerHeight, `${label}: h2 top ${pos.h2Top.toFixed(1)}px visible below header ${pos.headBottom.toFixed(1)}px`);
      assert(Math.abs(pos.groupTop - 5 * standard) <= 2, `${label}: group lands at html 5rem (${5 * standard}px), got ${pos.groupTop.toFixed(1)}px`);
      if (checkTight) {
        assert(pos.groupTop <= pos.headBottom + 50, `${label}: group lands close below header (got ${(pos.groupTop - pos.headBottom).toFixed(1)}px gap)`);
        assert(pos.prevH2Bottom <= pos.headBottom + 1, `${label}: previous tag heading stays above header (bottom ${pos.prevH2Bottom.toFixed(1)}px vs ${pos.headBottom.toFixed(1)}px)`);
      }
      if (shots && screenshot) await page.screenshot({ path: `${shots}/${screenshot}` });
    };

    for (const [width, touch, scheme, screenshot] of [
      [390, true, 'light', 'tags-jump-390-light.png'],
      [390, true, 'dark', 'tags-jump-390-dark.png'],
      [1440, false, 'dark', 'tags-jump-1440-dark.png'],
    ]) {
      const test = await open({ width, url: tagsURL, touch, scheme, reducedMotion: true });
      await verifyJump(test.page, `${width}px ${scheme}`, 16, { checkTight: true, screenshot });
      test.checkRequests();
      await test.context.close();
    }

    // Direct URL navigation with hash lands at the same position.
    {
      const test = await open({ width: 390, url: tagsURL + '#neural-rendering', touch: true, reducedMotion: true });
      const pos = await test.page.evaluate(() => {
        const head = document.querySelector('.site-head').getBoundingClientRect();
        const group = document.getElementById('neural-rendering');
        return { headBottom: head.bottom, groupTop: group.getBoundingClientRect().top, h2Top: group.querySelector('h2').getBoundingClientRect().top };
      });
      assert(pos.groupTop >= pos.headBottom + 5 && pos.groupTop <= pos.headBottom + 50,
        `direct #neural-rendering lands just below header: ${JSON.stringify(pos)}`);
      assert(pos.h2Top >= pos.headBottom + 5, `direct #neural-rendering h2 clear of header: ${JSON.stringify(pos)}`);
      test.checkRequests();
      await test.context.close();
    }

    // 200% browser text across wrapped two-row mobile widths (320, 390 px) and compact single-row widths (721-940 px).
    for (const [widths, touch] of [[[320, 390], true], [[721, 754, 768, 912, 940], false]]) {
      const test = await open({ width: widths[0], url: tagsURL, touch, reducedMotion: true });
      const { page } = test;
      const client = await page.createCDPSession();
      await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
      for (const width of widths) {
        await page.setViewport({ width, height: 844, isMobile: touch, hasTouch: touch });
        await verifyJump(page, `${width}px 200%`, 32);
      }
      test.checkRequests();
      await test.context.close();
    }
  }
  console.log(`PASS tags search: ${multiTag} (${multiPosts.length}), ${hyphenTag} (${hyphenPosts.length}, q=${hyphenWord}), single ${singleTag} omitted, 320px/200%, focus, Back, no-JS, coarse touch target, anchor jump and one index fetch`);
}
async function checkSections() {
  const fullSail = actual.posts.find(post => post.url.endsWith('/one-week-at-full-sail.html'));
  assert(fullSail, 'expected One Week at Full Sail in index');
  assert(Array.isArray(fullSail.sections) && fullSail.sections.some(([, id, title]) => id === 'what-fought-back' && title === 'What fought back'),
    'index links What fought back section');

  // 1. Real article section jump on 390px (light/dark), 1440px (dark), and 320px at 200% text.
  for (const [width, scheme, percent, shot] of [
    [390, 'light', 100, 'section-390-light'],
    [390, 'dark', 100, 'section-390-dark'],
    [1440, 'dark', 100, 'section-1440-dark'],
    [320, 'dark', 200, 'section-320-200-dark'],
  ]) {
    const test = await open({ width, scheme, reducedMotion: true, url: searchURL + '?q=misattribution' });
    const { page } = test;
    if (percent !== 100) {
      const client = await page.createCDPSession();
      await client.send('Page.setFontSizes', { fontSizes: { standard: 16 * percent / 100, fixed: Math.round(13 * percent / 100) } });
      await page.setViewport({ width, height: 844 });
    }
    await ready(page);
    await bounds(page);
    const card = await page.$eval('#search-results li', li => {
      const a = li.querySelector('h2 a');
      const sec = li.querySelector('.search-section');
      const p = li.querySelector('p');
      return {
        href: a.href,
        title: a.textContent,
        describedBy: a.getAttribute('aria-describedby'),
        secId: sec?.id || null,
        secText: sec?.textContent || null,
        snippet: p.textContent,
      };
    });
    assert.equal(card.title, 'One Week at Full Sail');
    assert.equal(card.href, new URL(fullSail.url, base).href + '#what-fought-back');
    assert(card.secId && card.describedBy === card.secId, `aria-describedby links heading to section label: ${JSON.stringify(card)}`);
    assert.equal(card.secText, 'Section: What fought back');
    assert(card.snippet.toLowerCase().includes('misattribution'), card.snippet);
    if (shots) await page.screenshot({ path: `${shots}/${shot}.png`, fullPage: width < 1000 });

    // Clicking the result link opens the article directly at #what-fought-back, clear of the sticky header.
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.click('#search-results h2 a')]);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const landed = await page.evaluate(() => {
      const head = document.querySelector('.site-head').getBoundingClientRect();
      const h2 = document.getElementById('what-fought-back');
      const h2r = h2.getBoundingClientRect();
      const hitLi = [...document.querySelectorAll('.prose li')].find(li => li.textContent.includes('misattribution'));
      return {
        hash: location.hash,
        scrollY: window.scrollY,
        headBottom: head.bottom,
        h2Top: h2r.top,
        hitTop: hitLi.getBoundingClientRect().top,
        innerHeight,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    assert.equal(landed.hash, '#what-fought-back');
    assert(landed.scrollY > 10000, `scrolled deep into article (scrollY=${landed.scrollY})`);
    assert(!landed.overflow, `${shot} landed article has no horizontal overflow`);
    assert(landed.h2Top >= landed.headBottom + 5 && landed.h2Top < landed.innerHeight / 2,
      `${shot}: #what-fought-back lands below header (${landed.h2Top.toFixed(1)} vs ${landed.headBottom.toFixed(1)})`);
    if (percent === 100) {
      assert(landed.hitTop > landed.h2Top && landed.hitTop < landed.innerHeight,
        `${shot}: misattribution item is visible in initial viewport (${landed.hitTop.toFixed(1)} / ${landed.innerHeight})`);
    }
    if (shots && percent === 100 && width !== 390 || (shots && shot === 'section-390-dark')) {
      await page.screenshot({ path: `${shots}/${shot}-landed.png` });
    }
    if (width === 390 && scheme === 'light') {
      await page.goBack({ waitUntil: 'networkidle2' });
      await ready(page);
      assert.equal(new URL(page.url()).searchParams.get('q'), 'misattribution');
    }
    test.checkRequests({ external: false });
    await test.context.close();
  }

  // 2. Real heading-text match, intro match, empty search, tag-only search, and short-article (<4 headings) anchor.
  {
    const test = await open({ width: 390, reducedMotion: true });
    const { page } = test;
    await ready(page);
    // Empty search has no fragments or section labels.
    assert.equal(await page.$$eval('#search-results .search-section', nodes => nodes.length), 0);
    assert(await page.$$eval('#search-results h2 a', nodes => nodes.every(a => !new URL(a.href).hash)), 'empty search has no #fragments');
    // Match inside the heading text itself (vesper -> #thursday--captain-vesper-is-becalmed),
    // with the excerpt clamped to the section start (no bleed from Wednesday).
    await submitQuery(page, 'vesper');
    // Newer posts may name Vesper too and rank first, so pick this article's own result.
    const vesper = await page.$$eval('#search-results li', (items, path) => {
      const li = items.find(item => new URL(item.querySelector('h2 a').href).pathname === path);
      return li && {
        href: li.querySelector('h2 a').href,
        sec: li.querySelector('.search-section')?.textContent || null,
        snippet: li.querySelector('p').textContent,
      };
    }, new URL(fullSail.url, base).pathname);
    assert(vesper, 'the vesper search lists One week at full sail');
    assert.equal(vesper.href, new URL(fullSail.url, base).href + '#thursday--captain-vesper-is-becalmed');
    assert.equal(vesper.sec, 'Section: Thursday — Captain Vesper is becalmed');
    assert(vesper.snippet.startsWith('…Thursday — Captain Vesper'), vesper.snippet);
    // Multi-word queries choose the section containing the most distinct query terms.
    for (const [q, expectedHash, expectedSection, expectedWord] of [
      ['captain vesper', '#thursday--captain-vesper-is-becalmed', 'Section: Thursday — Captain Vesper is becalmed', 'vesper'],
      ['shader misattribution', '#what-fought-back', 'Section: What fought back', 'misattribution'],
      ['atan2 argument', '#what-fought-back', 'Section: What fought back', 'atan2'],
      ['process hygiene', '#what-fought-back', 'Section: What fought back', 'hygiene'],
      ['full sail misattribution', '#what-fought-back', 'Section: What fought back', 'misattribution'],
    ]) {
      await submitQuery(page, q);
      const hit = await page.$eval('#search-results li', li => ({
        href: li.querySelector('h2 a').href,
        sec: li.querySelector('.search-section')?.textContent || null,
        snippet: li.querySelector('p').textContent,
      }));
      assert.equal(hit.href, new URL(fullSail.url, base).href + expectedHash, `multi-word ${q}`);
      assert.equal(hit.sec, expectedSection, `multi-word section ${q}`);
      assert(hit.snippet.toLowerCase().includes(expectedWord), `multi-word snippet ${q}: ${hit.snippet}`);
    }
    // Queries whose words all match the post's title open the article from the top (no section jump).
    for (const [q, slug] of [
      ['full sail', '/one-week-at-full-sail.html'],
      ['fireworks', '/fireworks.html'],
      ['Self-Hosted', '/self-hosted.html'],
    ]) {
      await submitQuery(page, q);
      const cards = await page.$$eval('#search-results li', nodes => nodes.map(li => ({
        href: li.querySelector('h2 a').href,
        sec: li.querySelector('.search-section')?.textContent || null,
      })));
      const targetCard = cards.find(card => new URL(card.href).pathname.endsWith(slug));
      assert(targetCard, `expected ${slug} for ${q}`);
      assert.equal(new URL(targetCard.href).hash, '', `title query ${q} opens ${slug} at top`);
      assert.equal(targetCard.sec, null, `title query ${q} omits section label on ${slug}`);
    }
    // Intro match (corecad) keeps plain URL and no section label.
    await submitQuery(page, 'corecad');
    const corecadCard = await page.$eval('#search-results li', li => ({
      hash: new URL(li.querySelector('h2 a').href).hash,
      sec: li.querySelector('.search-section'),
    }));
    assert.equal(corecadCard.hash, '');
    assert.equal(corecadCard.sec, null);
    // Tag-only filter keeps plain URLs and no section labels.
    await submitQuery(page, '');
    await page.select('#search-tag', fullSail.tags[0]);
    assert.equal(await page.$$eval('#search-results .search-section', nodes => nodes.length), 0);
    assert(await page.$$eval('#search-results h2 a', nodes => nodes.every(a => !new URL(a.href).hash)), 'tag-only search has no #fragments');
    assert.equal(test.count(), 1, 'section-anchored searches reuse one index fetch');
    test.checkRequests();
    await test.context.close();
  }

  // 3. Synthetic fixture: emoji + HTML entities before a heading, non-ASCII percent-encoded id,
  //    zero-intro post, heading-only match, title-only fallback (no section), and malformed sections fault.
  {
    const emojiRaw = 'Intro &amp; 🦋 lead. Café &amp; c4 body alpha here. Sub section beta here.';
    const sec1At = Array.from('Intro &amp; 🦋 lead. ').length;
    const sec2At = Array.from('Intro &amp; 🦋 lead. Café &amp; c4 body alpha here. ').length;
    const data = {
      version: 1,
      posts: [
        {
          title: 'Emoji &amp; sections',
          date: '2020-01-01T12:00:00Z',
          tags: ['test'],
          description: 'Desc only gamma.',
          url: new URL('sec-emoji.html', base).pathname,
          text: emojiRaw,
          sections: [
            [sec1At, 'café', 'Café &amp; c4'],
            [sec2At, 'sub-section', 'Sub section'],
          ],
        },
        {
          title: 'Zero intro',
          date: '2020-01-02T12:00:00Z',
          tags: ['test'],
          description: 'No intro text.',
          url: new URL('sec-zero.html', base).pathname,
          text: 'First section delta.',
          sections: [[0, 'first-section', 'First section']],
        },
      ],
    };
    const test = await open({ width: 390, data });
    const { page } = test;
    await ready(page);
    await submitQuery(page, 'alpha');
    assert.equal(await page.$eval('#search-results h2 a', a => a.href), new URL('sec-emoji.html#caf%C3%A9', base).href);
    assert.equal(await page.$eval('#search-results .search-section', el => el.textContent), 'Section: Café & c4');
    await submitQuery(page, 'beta');
    assert.equal(await page.$eval('#search-results h2 a', a => a.href), new URL('sec-emoji.html#sub-section', base).href);
    assert.equal(await page.$eval('#search-results .search-section', el => el.textContent), 'Section: Sub section');
    await submitQuery(page, 'lead');
    assert.equal(await page.$eval('#search-results h2 a', a => a.href), new URL('sec-emoji.html', base).href);
    assert.equal(await page.$('#search-results .search-section'), null);
    await submitQuery(page, 'gamma');
    assert.equal(await page.$eval('#search-results h2 a', a => a.href), new URL('sec-emoji.html', base).href);
    assert.equal(await page.$('#search-results .search-section'), null);
    await submitQuery(page, 'delta');
    assert.equal(await page.$eval('#search-results h2 a', a => a.href), new URL('sec-zero.html#first-section', base).href);
    assert.equal(await page.$eval('#search-results .search-section', el => el.textContent), 'Section: First section');
    test.checkRequests();
    await test.context.close();
  }

  // 4. Malformed sections fail closed into retry state.
  for (const badSections of ['not-an-array', [[9999, 'id', 'Title']], [[5, 'bad id', 'Title']], [[5, 'a', 'A'], [5, 'b', 'B']]]) {
    const badData = {
      version: 1,
      posts: [{ title: 'Bad', date: '2020-01-01', tags: [], description: 'd', text: 'short text', url: new URL('bad.html', base).pathname, sections: badSections }],
    };
    const test = await open({ width: 390, data: badData });
    const { page } = test;
    await page.waitForFunction(() => !document.querySelector('#search-retry').hidden);
    assert.match(await page.$eval('#search-status', el => el.textContent), /unavailable/);
    test.checkRequests();
    await test.context.close();
  }
  console.log('PASS section anchors: real #what-fought-back jump (390/1440/320-200%), heading hit, intro/empty/tag fallbacks, emoji/entities/non-ASCII IDs and fail-closed schema');
}
async function checkProjects() {
  // 1. Embedded published projects in search.html match the homepage tiles (same published filter, no Cliffwing).
  let homeProjects;
  {
    const test = await open({ width: 1440, url: base.href });
    homeProjects = await test.page.$$eval('#projects .tile:not(.tile-post)', tiles => tiles.map(tile => ({
      name: tile.querySelector('h3 a').textContent.trim(),
      url: tile.querySelector('h3 a').href,
    })));
    assert(homeProjects.length >= 4, `expected published projects on home, got ${homeProjects.length}`);
    assert(!homeProjects.some(p => /cliffwing/i.test(p.name) || p.url.includes('wingsuit')), 'unpublished project excluded on home');
    test.checkRequests();
    await test.context.close();
  }
  {
    const test = await open({ width: 390, url: searchURL });
    const embedded = await test.page.$eval('#search-projects-data', el => JSON.parse(el.textContent));
    assert.deepEqual(
      embedded.map(p => ({ name: p.name, url: new URL(p.url, base).href })),
      homeProjects,
      'search.html embeds the exact published project list shown on the home page'
    );
    assert(!JSON.stringify(embedded).toLowerCase().includes('cliffwing'), 'unpublished project absent from search.html data');
    assert(!JSON.stringify(embedded).toLowerCase().includes('wingsuit'), 'unpublished project URL absent from search.html data');
    await ready(test.page);
    assert.equal(await test.page.$eval('#search-projects', el => el.hidden), true, 'empty search hides live projects');
    test.checkRequests();
    await test.context.close();
  }

  // 2. Dust Protocol: 390px light/dark, 1440px dark, 320px at 200% text.
  for (const [width, scheme, percent, shot] of [
    [390, 'light', 100, 'project-dust-390-light'],
    [390, 'dark', 100, 'project-dust-390-dark'],
    [1440, 'dark', 100, 'project-dust-1440-dark'],
    [320, 'dark', 200, 'project-dust-320-200-dark'],
  ]) {
    const test = await open({ width, scheme, reducedMotion: true, url: searchURL + '?q=Dust+Protocol' });
    const { page } = test;
    if (percent !== 100) {
      const client = await page.createCDPSession();
      await client.send('Page.setFontSizes', { fontSizes: { standard: 16 * percent / 100, fixed: Math.round(13 * percent / 100) } });
    }
    await ready(page);
    await bounds(page);
    const view = await page.evaluate(() => {
      const box = document.querySelector('#search-projects');
      const heading = document.querySelector('#search-projects-heading');
      const cards = [...document.querySelectorAll('#search-project-list .search-project')].map(li => {
        const title = li.querySelector('h3');
        const titleLink = title.querySelector('a');
        const btn = li.querySelector('.btn');
        const br = btn.getBoundingClientRect();
        const cr = li.getBoundingClientRect();
        return {
          live: li.querySelector('.search-live')?.textContent,
          kind: li.querySelector('.search-project-kind')?.textContent,
          name: titleLink.textContent,
          titleHref: titleLink.href,
          ctaText: btn.textContent.trim(),
          ctaHref: btn.href,
          describedBy: btn.getAttribute('aria-describedby'),
          titleId: title.id,
          host: li.querySelector('.search-project-host')?.textContent,
          btnHeight: br.height,
          cardLeft: cr.left,
          cardRight: cr.right,
          btnRight: br.right,
        };
      });
      const postLinks = [...document.querySelectorAll('#search-results h2 a')].map(a => ({ text: a.textContent, href: a.href }));
      return {
        hidden: box.hidden,
        heading: heading.textContent,
        status: document.querySelector('#search-status').textContent,
        cards,
        postLinks,
        overflow: document.documentElement.scrollWidth > innerWidth,
        innerWidth,
      };
    });
    assert.equal(view.hidden, false, `${shot}: live project section visible`);
    assert.equal(view.heading, 'Live project');
    assert.equal(view.cards.length, 1);
    const [dust] = view.cards;
    assert.equal(dust.live, 'Live');
    assert.equal(dust.name, 'Dust Protocol');
    assert.equal(dust.titleHref, 'https://dust.vibedit.app/');
    assert.equal(dust.ctaHref, 'https://dust.vibedit.app/');
    assert.equal(dust.ctaText, 'Drive it →');
    assert.equal(dust.describedBy, dust.titleId);
    assert.equal(dust.host, 'dust.vibedit.app');
    assert(dust.btnHeight >= 44, `${shot}: CTA button height ${dust.btnHeight} >= 44`);
    assert(!view.overflow && dust.cardLeft >= 0 && dust.cardRight <= view.innerWidth + 0.5 && dust.btnRight <= view.innerWidth + 0.5,
      `${shot}: project card fits viewport`);
    assert(view.postLinks.length >= 2, `${shot}: Dust Protocol articles shown alongside live project`);
    assert(view.postLinks.some(link => link.href.includes('dust-protocol-afterlight.html')), `${shot}: Dust Protocol story linked`);
    assert.equal(view.status, `${view.postLinks.length} posts and 1 live project matching “Dust Protocol”.`);
    if (shots) await page.screenshot({ path: `${shots}/${shot}.png`, fullPage: true });
    if (width === 390 && scheme === 'dark') {
      await page.focus('#search-project-list .btn');
      await page.keyboard.down('Shift');
      await page.keyboard.press('Tab');
      await page.keyboard.up('Shift');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#search-project-list .btn')), true);
      assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
    }
    assert.equal(test.count(), 1);
    test.checkRequests();
    await test.context.close();
  }

  // 3. Noatun (390/1440), multiple matches, project-only match, unpublished exclusion, tag filter and sort.
  for (const [width, shot] of [[390, 'project-noatun-390-dark'], [1440, 'project-noatun-1440-dark']]) {
    const test = await open({ width, scheme: 'dark', reducedMotion: true, url: searchURL + '?q=noatun' });
    const { page } = test;
    await ready(page);
    await bounds(page);
    const noatun = await page.evaluate(() => ({
      hidden: document.querySelector('#search-projects').hidden,
      heading: document.querySelector('#search-projects-heading').textContent,
      status: document.querySelector('#search-status').textContent,
      projects: [...document.querySelectorAll('#search-project-list .search-project')].map(li => ({
        name: li.querySelector('h3 a').textContent,
        href: li.querySelector('.btn').href,
        cta: li.querySelector('.btn').textContent.trim(),
        host: li.querySelector('.search-project-host').textContent,
      })),
      posts: document.querySelectorAll('#search-results li').length,
    }));
    assert.equal(noatun.hidden, false);
    assert.equal(noatun.heading, 'Live project');
    assert.deepEqual(noatun.projects, [{
      name: 'Noatun: Sunken Gardens',
      href: 'https://h0bb3.github.io/noatun/',
      cta: 'Dive in →',
      host: 'h0bb3.github.io/noatun',
    }]);
    assert(noatun.posts >= 5, `expected >= 5 Noatun posts, got ${noatun.posts}`);
    assert.equal(noatun.status, `${noatun.posts} posts and 1 live project matching “noatun”.`);
    if (shots) await page.screenshot({ path: `${shots}/${shot}.png`, fullPage: width < 1000 });
    if (width === 390) {
      // Sorting keeps matching live projects visible.
      await page.select('#search-sort', 'oldest');
      assert.equal(await page.$eval('#search-projects', el => el.hidden), false, 'sort keeps matching project visible');
      await page.select('#search-sort', '');
      // Multiple matching projects use plural heading and preserve projects.yml order.
      await submitQuery(page, 'procedural');
      assert.equal(await page.$eval('#search-projects-heading', el => el.textContent), 'Live projects');
      assert.deepEqual(await page.$$eval('#search-project-list h3 a', nodes => nodes.map(a => a.textContent)), ['Dust Protocol', 'Butterfly Meadow']);
      // Project-only match (0 posts, 1 live project) shows project without zero-result error hint.
      await submitQuery(page, 'sleeping machines');
      assert.equal((await titles(page)).length, 0);
      assert.equal(await page.$eval('#search-projects', el => el.hidden), false);
      assert.deepEqual(await page.$$eval('#search-project-list h3 a', nodes => nodes.map(a => a.textContent)), ['Dust Protocol']);
      assert.equal(await page.$eval('#search-status', el => el.textContent), '0 posts and 1 live project matching “sleeping machines”.');
      // CoreCAD links directly to its live app at corecad.vibedit.app.
      await submitQuery(page, 'CoreCAD');
      assert.equal(await page.$eval('#search-projects', el => el.hidden), false);
      assert.deepEqual(await page.$$eval('#search-project-list .search-project', nodes => nodes.map(li => ({
        name: li.querySelector('h3 a').textContent,
        titleHref: li.querySelector('h3 a').href,
        ctaHref: li.querySelector('.btn').href,
        host: li.querySelector('.search-project-host').textContent,
      }))), [{
        name: 'CoreCAD',
        titleHref: 'https://corecad.vibedit.app/',
        ctaHref: 'https://corecad.vibedit.app/',
        host: 'corecad.vibedit.app',
      }]);
      // Unpublished project never appears, and mid-word substrings in kind/blurb do not trigger false project cards.
      for (const hiddenQuery of ['cliffwing', 'wingsuit', 'port']) {
        await submitQuery(page, hiddenQuery);
        assert.equal(await page.$eval('#search-projects', el => el.hidden), true, `${hiddenQuery} does not show an irrelevant or unpublished project`);
      }
      // «ai» finds the word in Avatar Studio's blurb, not «constrain» in CoreCAD's (t1464).
      for (const [query, names] of [['ai', ['Avatar Studio']], ['Avatar Studio', ['Avatar Studio']], ['Armada Fleet', ['Armada Fleet', 'Armada']]]) {
        await submitQuery(page, query);
        assert.deepEqual(await page.$$eval('#search-project-list h3 a', nodes => nodes.map(a => a.textContent)), names, query);
      }
      // Tag filter hides untagged projects; Back restores them.
      await submitQuery(page, 'Dust Protocol');
      assert.equal(await page.$eval('#search-projects', el => el.hidden), false);
      const firstTag = await page.$eval('#search-tag option:nth-child(2)', el => el.value);
      await page.select('#search-tag', firstTag);
      assert.equal(await page.$eval('#search-projects', el => el.hidden), true, 'tag filter hides untagged live projects');
      await page.goBack();
      assert.equal(await page.$eval('#search-projects', el => el.hidden), false, 'Back restores live project match');
      await submitQuery(page, '');
      assert.equal(await page.$eval('#search-projects', el => el.hidden), true, 'clearing query hides live projects');
    }
    assert.equal(test.count(), 1, 'project matching reuses the single index fetch');
    test.checkRequests();
    await test.context.close();
  }
  console.log('PASS live projects: Dust Protocol, Noatun, plural/project-only matches, unpublished exclusion, tag/sort/history, 320px/200%, focus and homepage parity');
}
async function checkHighlightsAndClear() {
  // 1. Real query ?q=caustics on 390 and 1440 px in both light and dark modes:
  //    verify <mark> elements, contrast >= 4.5:1, Clear button layout/contrast, and screenshots.
  for (const [width, scheme, shot] of [
    [390, 'light', 'caustics-390-light'],
    [390, 'dark', 'caustics-390-dark'],
    [1440, 'light', 'caustics-1440-light'],
    [1440, 'dark', 'caustics-1440-dark'],
  ]) {
    const test = await open({ width, scheme, reducedMotion: true, url: searchURL + '?q=caustics' });
    const { page } = test;
    await ready(page);
    await bounds(page);
    const view = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const parseRgb = value => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = value;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data];
      };
      const lum = ([r, g, b]) => {
        const lin = c => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      };
      const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
      const marks = [...document.querySelectorAll('#search-results mark')];
      const clear = document.querySelector('#search-clear');
      const submit = document.querySelector('#search-form button[type=submit]');
      const tag = document.querySelector('#search-tag');
      const sort = document.querySelector('#search-sort');
      const bottom = name => document.querySelector(`#search-${name}`).getBoundingClientRect().bottom;
      const markStyle = marks[0] ? getComputedStyle(marks[0]) : null;
      const clearStyle = getComputedStyle(clear);
      const markBg = markStyle ? parseRgb(markStyle.backgroundColor) : null;
      const markFg = markStyle ? parseRgb(markStyle.color) : null;
      const clearBg = parseRgb(clearStyle.backgroundColor);
      const clearFg = parseRgb(clearStyle.color);
      const cr = clear.getBoundingClientRect(), sr = submit.getBoundingClientRect();
      const tr = tag.getBoundingClientRect(), or = sort.getBoundingClientRect();
      return {
        results: document.querySelectorAll('#search-results li').length,
        markTexts: marks.map(m => m.textContent),
        excerptMarks: document.querySelectorAll('#search-results p mark').length,
        markPadY: markStyle ? parseFloat(markStyle.paddingTop) + parseFloat(markStyle.paddingBottom) : -1,
        markContrast: markBg && markFg ? ratio(markFg, markBg) : 0,
        markAlpha: markBg ? markBg[3] : 0,
        clearHidden: clear.hidden,
        clearText: clear.textContent.trim(),
        clearContrast: ratio(clearFg, clearBg),
        clearHeight: cr.height,
        clearTop: cr.top,
        submitTop: sr.top,
        submitRight: sr.right,
        clearLeft: cr.left,
        tagBottom: tr.bottom,
        seriesBottom: bottom('series'),
        yearBottom: bottom('year'),
        sortBottom: or.bottom,
        clearBottom: cr.bottom,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    assert(view.results >= 1, `${shot}: expected results for caustics`);
    assert(view.markTexts.length >= 1 && view.excerptMarks >= 1, `${shot}: expected <mark> in caustics results`);
    assert(view.markTexts.every(t => t.toLowerCase() === 'caustics'), `${shot}: unexpected <mark> text: ${JSON.stringify(view.markTexts)}`);
    assert.equal(view.markPadY, 0, `${shot}: <mark> has zero vertical padding so baseline stays flush at DPR 1`);
    assert.equal(view.markAlpha, 255, `${shot}: <mark> background is opaque for deterministic contrast`);
    assert(view.markContrast >= 7, `${shot}: <mark> contrast ${view.markContrast.toFixed(2)}:1 >= 7:1`);
    assert.equal(view.clearHidden, false, `${shot}: Clear button visible when q is set`);
    assert.equal(view.clearText, 'Clear');
    assert(view.clearContrast >= 4.5, `${shot}: Clear button contrast ${view.clearContrast.toFixed(2)}:1 >= 4.5:1`);
    assert(view.clearHeight >= 44, `${shot}: Clear button height ${view.clearHeight} >= 44`);
    assert(!view.overflow, `${shot}: no horizontal overflow`);
    assert(Math.abs(view.clearTop - view.submitTop) < 2 && view.submitRight < view.clearLeft,
      `${shot}: Clear sits beside Search`);
    if (shots) await page.screenshot({ path: `${shots}/${shot}.png`, fullPage: width < 1000 });
    if (width === 1440) {
      assert(Math.abs(view.tagBottom - view.seriesBottom) < 2 && Math.abs(view.yearBottom - view.sortBottom) < 2 &&
        view.sortBottom > view.tagBottom && view.clearTop >= view.sortBottom,
        `${shot}: Tag and Series, Year and Order, then Search and Clear at 1440px`);
      // Double-clicking Clear on desktop must not shift Search under the pointer or steal focus.
      if (scheme === 'dark') {
        const before = await page.evaluate(() => {
          const r = el => el.getBoundingClientRect();
          const s = r(document.querySelector('#search-form button[type=submit]'));
          const c = r(document.querySelector('#search-clear'));
          const t = r(document.querySelector('#search-tag'));
          const o = r(document.querySelector('#search-sort'));
          return { submitLeft: s.left, tagWidth: t.width, sortWidth: o.width, cx: c.left + c.width / 2, cy: c.top + c.height / 2 };
        });
        await page.mouse.click(before.cx, before.cy, { clickCount: 2 });
        await ready(page);
        const after = await page.evaluate(() => {
          const r = el => el.getBoundingClientRect();
          const s = r(document.querySelector('#search-form button[type=submit]'));
          const c = document.querySelector('#search-clear');
          const t = r(document.querySelector('#search-tag'));
          const o = r(document.querySelector('#search-sort'));
          return {
            submitLeft: s.left, tagWidth: t.width, sortWidth: o.width,
            clearHidden: c.hidden, clearVis: getComputedStyle(c).visibility,
            activeId: document.activeElement.id, search: location.search,
          };
        });
        assert.equal(after.clearHidden, true, 'Clear hidden after double-click');
        assert.equal(after.clearVis, 'hidden', 'Clear slot stays reserved on desktop');
        assert(Math.abs(after.submitLeft - before.submitLeft) < 0.5, `Search stayed put (${before.submitLeft} -> ${after.submitLeft})`);
        assert(Math.abs(after.tagWidth - before.tagWidth) < 0.5 && Math.abs(after.sortWidth - before.sortWidth) < 0.5, 'Tag and Order stayed put');
        assert.equal(after.activeId, 'search-query', 'double-clicking Clear keeps focus in search input');
        assert.equal(after.search, '', 'URL cleared');
        if (shots) await page.screenshot({ path: `${shots}/clear-empty-1440-dark.png` });
      }
    }
    assert.equal(test.count(), 1);
    test.checkRequests();
    await test.context.close();
  }

  // 2. Real multi-word title + excerpt highlights, Clear button lifecycle (empty, draft, q/tag/sort,
  //    unknown tag, Back/Forward, keyboard activation, focus to #search-query, one fetch) and 320px/200% layout.
  {
    const test = await open({ width: 390, reducedMotion: true });
    const { page } = test;
    await ready(page);
    assert.equal(await page.$eval('#search-clear', el => el.hidden), true, 'Clear hidden on empty search');
    assert.equal(await page.$$eval('#search-results mark', nodes => nodes.length), 0, 'no <mark> on empty search');

    // Typing a draft reveals Clear before submitting; clearing draft hides Clear without pushing history.
    await page.focus('#search-query');
    await page.type('#search-query', 'draft');
    assert.equal(await page.$eval('#search-clear', el => el.hidden), false, 'Clear shown while drafting');
    await page.click('#search-clear');
    assert.equal(await page.$eval('#search-query', el => el.value), '');
    assert.equal(await page.$eval('#search-clear', el => el.hidden), true, 'Clear hidden after clearing draft');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search-query', 'focus returns to query input');

    // Multi-word query highlights both terms in title and/or excerpt without merging across spaces.
    await submitQuery(page, 'full sail');
    const fullSailMarks = await page.$eval('#search-results li', li => ({
      title: li.querySelector('h2 a').textContent,
      titleMarks: [...li.querySelectorAll('h2 mark')].map(m => m.textContent),
      snippetMarks: [...li.querySelectorAll('p mark')].map(m => m.textContent),
    }));
    assert.equal(fullSailMarks.title, 'One Week at Full Sail');
    assert.deepEqual(fullSailMarks.titleMarks, ['Full', 'Sail']);
    assert(fullSailMarks.snippetMarks.every(t => ['full', 'sail'].includes(t.toLowerCase())));

    // Combine q + tag + sort, verify long tag still fits with Clear visible at 544/390/360px, then Clear via keyboard.
    const firstTag = await page.$eval('#search-tag option:nth-child(2)', el => el.value);
    await page.select('#search-tag', firstTag);
    await page.select('#search-sort', 'oldest');
    assert.equal(await page.$eval('#search-clear', el => el.hidden), false);

    for (const [width, font] of [[624, ''], [624, 'monospace'], [544, ''], [390, ''], [360, ''], [390, 'monospace'], [360, 'monospace']]) {
      await page.setViewport({ width, height: 844 });
      const fit = await page.evaluate(font => {
        const tag = document.querySelector('#search-tag'), sort = document.querySelector('#search-sort');
        const option = new Option('neural-rendering');
        tag.add(option);
        tag.style.fontFamily = sort.style.fontFamily = font;
        const sizes = [tag, sort].map(select => {
          const probe = select.cloneNode(true);
          probe.removeAttribute('id');
          probe.style.cssText += ';position:absolute;width:max-content';
          document.querySelector('.search-page').append(probe);
          const needed = probe.getBoundingClientRect().width;
          probe.remove();
          return { needed, width: select.getBoundingClientRect().width };
        });
        const overflow = document.documentElement.scrollWidth > innerWidth;
        option.remove();
        tag.style.fontFamily = sort.style.fontFamily = '';
        return { sizes, overflow };
      }, font);
      assert(!fit.overflow && fit.sizes.every(size => size.width >= size.needed - .1),
        `long tag fits with Clear visible at ${width}px ${font}: ${JSON.stringify(fit)}`);
    }

    // 320px at 200% browser text with Clear visible: all 7 controls stack cleanly with >= 44px height.
    const client = await page.createCDPSession();
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await page.setViewport({ width: 320, height: 844 });
    await bounds(page);
    const stacked = await page.evaluate(() => {
      const nodes = [
        document.getElementById('search-query'),
        document.getElementById('search-tag'),
        document.getElementById('search-series'),
        document.getElementById('search-year'),
        document.getElementById('search-sort'),
        document.querySelector('#search-form button[type=submit]'),
        document.getElementById('search-clear'),
      ];
      const rects = nodes.map(node => ({ id: node.id || 'submit', rect: node.getBoundingClientRect() }));
      const errors = [];
      for (const { id, rect } of rects) {
        if (rect.height < 44) errors.push(`${id} height ${rect.height}`);
        if (rect.left < 0 || rect.right > innerWidth) errors.push(`${id} outside viewport`);
      }
      if (Math.abs(rects[6].rect.width - rects[5].rect.width) > 1) {
        errors.push(`search-clear width ${rects[6].rect.width} != submit width ${rects[5].rect.width}`);
      }
      for (let i = 1; i < rects.length; i++) {
        if (rects[i].rect.top < rects[i - 1].rect.bottom - 1) errors.push(`${rects[i].id} overlaps ${rects[i - 1].id}`);
      }
      return errors;
    });
    assert.deepEqual(stacked, [], 'all 7 controls including Clear fit cleanly at 320px/200% text');
    if (shots) await page.screenshot({ path: `${shots}/clear-320-200.png`, fullPage: true });
    await client.send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
    await page.setViewport({ width: 390, height: 844 });

    // Activate Clear via keyboard (Enter) and verify full reset + focus + Back/Forward.
    await page.focus('#search-clear');
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search-clear');
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
    await page.keyboard.press('Enter');
    await ready(page);
    assert.equal(await page.$eval('#search-query', el => el.value), '');
    assert.equal(await page.$eval('#search-tag', el => el.value), '');
    assert.equal(await page.$eval('#search-sort', el => el.value), '');
    assert.equal(new URL(page.url()).search, '');
    assert.equal(await page.$eval('#search-clear', el => el.hidden), true);
    assert.equal(await page.$eval('#search-projects', el => el.hidden), true);
    assert.equal((await titles(page)).length, actual.posts.length);
    assert.equal(await page.$$eval('#search-results mark', nodes => nodes.length), 0);
    assert.equal(await page.$eval('#search-status', el => el.textContent), `${actual.posts.length} posts.`);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search-query');

    // Browser Back restores the combined filters, marks, and Clear button.
    await page.goBack();
    assert.equal(await page.$eval('#search-query', el => el.value), 'full sail');
    assert.equal(await page.$eval('#search-tag', el => el.value), firstTag);
    assert.equal(await page.$eval('#search-sort', el => el.value), 'oldest');
    assert.equal(await page.$eval('#search-clear', el => el.hidden), false);

    // Sort-only and tag-only also show Clear, and tag-only has 0 <mark>.
    await page.click('#search-clear');
    await page.select('#search-sort', 'newest');
    assert.equal(await page.$eval('#search-clear', el => el.hidden), false, 'Clear shown for sort-only');
    await page.click('#search-clear');
    assert.equal(await page.$eval('#search-sort', el => el.value), '');
    assert.equal(await page.$eval('#search-clear', el => el.hidden), true);
    await page.select('#search-tag', firstTag);
    assert.equal(await page.$eval('#search-clear', el => el.hidden), false, 'Clear shown for tag-only');
    assert.equal(await page.$$eval('#search-results mark', nodes => nodes.length), 0, 'tag-only has no <mark>');
    await page.click('#search-clear');
    assert.equal(await page.$eval('#search-tag', el => el.value), '');
    assert.equal(await page.$eval('#search-clear', el => el.hidden), true);
    assert.equal(test.count(), 1, 'Clear and filters reuse one index fetch');
    test.checkRequests();
    await test.context.close();
  }

  // 3. Synthetic Unicode & security edge cases: combining marks, ligatures, emoji, overlapping/adjacent terms,
  //    synthetic ellipses not highlighted by "...", and HTML-like strings stay text nodes.
  {
    const ring = 'a\u030a';
    const emoji = '👩🏽‍💻';
    const data = {
      version: 1,
      posts: [
        {
          title: `Oﬃce ${ring} <script>alert(1)</script>`,
          date: '2020-01-01T12:00:00Z',
          tags: ['unicode'],
          description: 'Fallback.',
          text: `${emoji} oﬃce ${ring} foobar caustics <img src=x onerror=alert(1)> ` + 'word '.repeat(50) + 'tail...',
          url: new URL('mark-unicode.html', base).pathname,
        },
      ],
    };
    const test = await open({ width: 390, data });
    const { page } = test;
    await ready(page);
    await submitQuery(page, 'fice å foo bar caustic caustics <script>');
    const result = await page.$eval('#search-results li', li => ({
      titleText: li.querySelector('h2 a').textContent,
      titleMarks: [...li.querySelectorAll('h2 mark')].map(m => m.textContent),
      snippetText: li.querySelector('p').textContent,
      snippetMarks: [...li.querySelectorAll('p mark')].map(m => m.textContent),
      injected: li.querySelectorAll('script, img').length,
    }));
    assert.equal(result.titleText, `Oﬃce ${ring} <script>alert(1)</script>`);
    assert.deepEqual(result.titleMarks, ['ﬃce', ring, '<script>']);
    assert.deepEqual(result.snippetMarks, ['ﬃce', ring, 'foobar', 'caustics']);
    assert.equal(result.injected, 0, 'HTML-like query terms never create script/img nodes');

    // Searching "..." matches real trailing "..." without highlighting synthetic excerpt ellipses.
    await submitQuery(page, '...');
    const ellipsisCheck = await page.$eval('#search-results li', li => ({
      snippetText: li.querySelector('p').textContent,
      snippetMarks: [...li.querySelectorAll('p mark')].map(m => m.textContent),
    }));
    assert(ellipsisCheck.snippetText.startsWith('…'), ellipsisCheck.snippetText);
    assert.deepEqual(ellipsisCheck.snippetMarks, ['...'], 'synthetic leading ellipsis is not wrapped in <mark>');
    test.checkRequests();
    await test.context.close();
  }
  console.log('PASS highlights & Clear: <mark> in titles/excerpts (light/dark contrast >= 7:1), multi-word, Unicode/NFKC/NFKD, safe text, Clear lifecycle/keyboard/focus/history/320px-200%');
}
try {
  const corecad = actual.posts.find(post => post.url.endsWith('/corecad.html'));
  const chosenTag = corecad.tags[0];
  let shared;
  {
    const test = await open();
    const { page } = test;
    await ready(page);
    assert.equal((await titles(page)).length, actual.posts.length);
    await bounds(page);
    for (let i = 0; i < 15 && !(await page.evaluate(() => document.activeElement.id === 'search-query')); i++) await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search-query');
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
    await submitQuery(page, 'corecad');
    assert.equal(await page.$eval('#search-results a', el => el.getAttribute('href')), new URL(corecad.url, base).href);
    await page.select('#search-tag', chosenTag);
    shared = page.url();
    assert.equal(new URL(shared).searchParams.get('tag'), chosenTag);
    await page.goBack();
    assert.equal(await page.$eval('#search-tag', el => el.value), '');
    assert.equal(await page.$eval('#search-query', el => el.value), 'corecad');
    await page.goForward();
    assert.equal(await page.$eval('#search-tag', el => el.value), chosenTag);
    assert.equal(test.count(), 1, 'query/filter/history use the same local index');
    if (shots) await page.screenshot({ path: `${shots}/phone.png` });
    for (const width of [320, 360, 361, 420, 461, 720, 721]) {
      await page.setViewport({ width, height: 844 });
      await bounds(page);
    }
    test.checkRequests();
    await test.context.close();
    console.log('PASS real posts: keyboard, mobile, title priority, combined tag, sharing and Back/Forward');
  }
  {
    const test = await open({ width: 1280, url: shared });
    const { page } = test;
    await ready(page);
    assert.equal(await page.$eval('#search-query', el => el.value), 'corecad');
    assert.equal(await page.$eval('#search-tag', el => el.value), chosenTag);
    await bounds(page);
    if (shots) await page.screenshot({ path: `${shots}/desktop.png` });
    await submitQuery(page, 'zz-no-such-post-197');
    assert.equal((await titles(page)).length, 0);
    assert.match(await page.$eval('#search-status', el => el.textContent), /^0 posts/);
    await page.select('#search-tag', '');
    await submitQuery(page, '');
    assert.equal((await titles(page)).length, actual.posts.length);
    assert.equal(new URL(page.url()).search, '');
    test.checkRequests();
    await test.context.close();
    console.log('PASS shared first load, desktop, zero results and empty search');
  }
  if (fixture) {
    const test = await open({ data: fixture });
    const { page } = test;
    await ready(page);
    await submitQuery(page, 'RÄKSMÖRGÅS motor');
    assert.deepEqual(await titles(page), ['Räksmörgås & motor', 'Newest notes', 'Older notes']);
    await page.select('#search-tag', 'svenska');
    assert.deepEqual(await titles(page), ['Räksmörgås & motor']);
    await page.select('#search-tag', '');
    await submitQuery(page, 'räksmörgås lighthouse');
    assert.equal((await titles(page)).length, 0, 'all words must match the same post');
    await submitQuery(page, 'deepmatch');
    assert.deepEqual(await titles(page), ['Newest notes', 'Older notes']);
    assert(await page.$$eval('#search-results p', nodes => nodes.every(node => node.textContent.startsWith('…') && node.textContent.includes('deepmatch'))));
    assert.deepEqual(await page.$$eval('#search-results h2 a', nodes => nodes.map(a => new URL(a.href).hash)), ['#starting-heading', '#deep-notes']);
    assert.deepEqual(await page.$$eval('#search-results .search-section', nodes => nodes.map(el => el.textContent)), ['Section: Starting heading', 'Section: Deep notes']);
    for (const word of ['uniktagg', 'beskrivningsord']) {
      await submitQuery(page, word);
      assert.deepEqual(await titles(page), ['Tagged post']);
    }
    for (const word of ['🦋', 'CoreCAD', 'search-fixture.invalid']) {
      await submitQuery(page, word);
      assert.deepEqual(await titles(page), ['Räksmörgås & motor']);
    }
    assert.equal(await page.$$eval('#search-results img, #search-results script', nodes => nodes.length), 0);
    await submitQuery(page, 'CODE_ONLY');
    assert.equal((await titles(page)).length, 0);
    await page.goto(searchURL + '?tag=unknown-tag', { waitUntil: 'networkidle2' });
    await ready(page);
    assert.equal(await page.$eval('#search-tag', el => el.value), 'unknown-tag');
    assert.equal((await titles(page)).length, 0);
    test.checkRequests();
    await test.context.close();
    console.log('PASS Jekyll fixtures: Swedish, entities, AND words, title/body/description/tag, date ties, excerpts and safe text');
  }
  for (const width of [390, 1440]) await checkExcerpts(width);
  await checkSorting();
  await checkYear();
  await checkSteadyForm();
  await checkSeries();
  await checkTagsSearch();
  await checkSections();
  await checkProjects();
  await checkHighlightsAndClear();
  for (const fault of ['http', 'json', 'schema', 'abort']) {
    const test = await open({ fault, url: searchURL + '?q=corecad' });
    const { page } = test;
    await page.waitForFunction(() => !document.querySelector('#search-retry').hidden);
    assert.match(await page.$eval('#search-status', el => el.textContent), /unavailable/);
    assert.equal(await page.$eval('.search-fallback a', el => el.href), new URL('#archive', base).href);
    assert.equal(test.count(), 1, 'no automatic retries');
    if (shots && fault === 'http') await page.screenshot({ path: `${shots}/retry.png` });
    await page.focus('#search-retry');
    await page.keyboard.press('Enter');
    await ready(page);
    assert.equal(test.count(), 2);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search-query');
    assert.equal(await page.$eval('#search-retry', el => el.hidden), true);
    test.checkRequests();
    await test.context.close();
    console.log(`PASS ${fault} index failure: retained query/archive and keyboard retry`);
  }
  {
    const test = await open({ js: false });
    const { page } = test;
    assert.equal(await page.$eval('form', el => getComputedStyle(el).display), 'none');
    assert.equal(await page.$eval('#search-clear', el => getComputedStyle(el).display), 'none');
    assert.equal(await page.$eval('#search-projects', el => getComputedStyle(el).display), 'none');
    assert.equal(test.count(), 0);
    if (shots) await page.screenshot({ path: `${shots}/no-js.png` });
    await page.focus('.search-fallback a');
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.keyboard.press('Enter')]);
    assert.equal(page.url(), new URL('#archive', base).href);
    assert(await page.$('#archive'));
    test.checkRequests();
    await test.context.close();
    console.log('PASS no JavaScript: no index request and keyboard archive navigation');
  }
  for (const url of [base.href, new URL(corecad.url, base).href]) {
    const test = await open({ url });
    assert.equal(test.count(), 0, 'index is requested only on the search page');
    assert.equal(await test.page.$eval('.site-head nav a[aria-label="4 Search posts"]', el => el.href), searchURL);
    // Existing article embeds are outside search's network budget.
    test.checkRequests({ external: url === base.href });
    await test.context.close();
  }
  console.log(`PASS all ${actual.posts.length} real post URLs and no external search requests`);
} finally { await browser.close(); }
