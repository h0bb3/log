// node tools/check/tags.mjs [base-URL] — exercise the actual Liquid lists, locally or on Pages.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import axe from 'axe-core';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const tags = new URL('tags.html', base).href;
const shots = process.env.TAGS_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--disable-audio-output'],
});
const errors = [];
const requests = [];
async function open(width, height, scheme, standard = 16, { js = true, holdScript, missing = false } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, isMobile: width < 600, hasTouch: width < 600 });
  await page.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: scheme },
    { name: 'prefers-reduced-motion', value: 'reduce' },
  ]);
  if (standard !== 16) {
    const client = await page.createCDPSession();
    await client.send('Page.setFontSizes', { fontSizes: { standard, fixed: 26 } });
  }
  await page.setJavaScriptEnabled(js);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    if (missing && message.location().url?.startsWith(new URL('assets/js/tags.js', base).href) &&
      /^Failed to load resource: .*404/.test(message.text())) return;
    errors.push(message.text());
  });
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.hostname === 'gc.zgo.at') return request.respond({ contentType: 'text/javascript', body: '' });
    requests.push(url.pathname);
    if (holdScript && url.pathname.endsWith('/tags.js')) return holdScript(request);
    return request.continue();
  });
  return page;
}

// Measure from the first rendered frame. CLS alone misses the cloud below the viewport
// at 200% text. Holding the deferred script guarantees a paint even on localhost.
async function trackLayout(page) {
  await page.setCacheEnabled(false);
  await page.evaluateOnNewDocument(() => {
    window.tagPositions = () => ['.cloud', '.cloud a', '.tag-groups'].map(selector =>
      document.querySelector(selector).getBoundingClientRect().top);
    requestAnimationFrame(function firstFrame() {
      if (document.querySelector('.tag-groups')?.offsetWidth) window.firstTags = window.tagPositions();
      else requestAnimationFrame(firstFrame);
    });
  });
}

async function checkStable(page, label) {
  const [before, after] = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return [window.firstTags, window.tagPositions()];
  });
  assert.deepEqual(after, before, label + ' moved the cloud, first tag or lists');
  console.log(`PASS ${label}: cloud y=${before[0]} → ${after[0]}`);
}

async function checkLoading(width, height, standard, all, missing = false) {
  const label = `${width}px, ${standard}px text, ${missing ? 'missing' : 'delayed'} tags.js`;
  const { promise, resolve } = Promise.withResolvers();
  const page = await open(width, height, 'light', standard, { holdScript: resolve, missing });
  await trackLayout(page);
  const loaded = page.goto(tags);
  const script = await Promise.race([promise, loaded.then(() => assert.fail('tags.js was not requested'))]);
  await page.waitForFunction(() => window.firstTags && document.readyState === 'interactive');
  const disabled = () => page.$$eval('.tag-controls :is(input, select, button)', fields =>
    fields.map(el => el.matches(':disabled')));
  assert.deepEqual(await disabled(), [true, true, true], label);
  const status = () => page.$eval('.tag-controls [role=status]', el => el.textContent);
  assert.equal(await status(), `${all.length} tags`);
  if (missing) await script.respond({ status: 404 });
  else await script.continue();
  await loaded;
  await checkStable(page, label);
  assert.deepEqual(await disabled(), [missing, missing, missing], label);
  assert.equal(await status(), missing ? 'Filter offline' : `${all.length} tags`);
  await checkLists(page, all);
  if (missing) {
    await page.evaluate(axe.source);
    await checkLayout(page, 'tags-missing-script-' + width);
    await page.tap('.cloud a[href="#gamedev"]');
    await checkAnchor(page, 'gamedev');
  }
  await page.close();
}

// Use rendered geometry: [hidden] alone would miss .year's display:grid override.
async function checkLists(page, expected) {
  const { cloud, groups } = await page.evaluate(() => {
    const visible = selector => [...document.querySelectorAll(selector)].filter(el => el.getClientRects().length);
    return {
      cloud: visible('.cloud a').map(a => [a.hash.slice(1), Number(a.querySelector('small').textContent)]),
      groups: visible('.tag-group').map(g => [g.id, g.querySelectorAll('.list a').length]),
    };
  });
  assert.deepEqual(cloud, expected, 'visible tags and counts');
  assert.deepEqual(groups, expected, 'visible groups and actual post counts');
}

async function checkAnchor(page, id) {
  await page.waitForFunction(id => {
    const rect = document.getElementById(id).querySelector('h2').getBoundingClientRect();
    return location.hash === '#' + id && rect.top > document.querySelector('.site-head').getBoundingClientRect().bottom &&
      rect.bottom <= innerHeight;
  }, { timeout: 5000 }, id);
}

async function checkLayout(page, label) {
  const measurements = await page.evaluate(() => {
    const input = document.getElementById('tag-filter');
    const placeholder = getComputedStyle(input, '::placeholder');
    const luminance = rgb => {
      const [r, g, b] = rgb.match(/\d+/g).map(value => value / 255)
        .map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4);
      return .2126 * r + .7152 * g + .0722 * b;
    };
    const ink = luminance(placeholder.color);
    const paper = luminance(getComputedStyle(input).backgroundColor);
    const outside = [...document.querySelectorAll('.tag-controls *, .cloud a, .tag-group a')].filter(el => {
      const rect = el.getBoundingClientRect();
      return rect.width && (rect.left < -1 || rect.right > innerWidth + 1);
    }).map(el => el.id || el.textContent);
    const select = document.getElementById('tag-sort');
    const canvas = document.createElement('canvas').getContext('2d');
    canvas.font = getComputedStyle(select).font;
    const room = select.clientWidth - 20 - 2 * parseFloat(getComputedStyle(select).paddingLeft);
    return {
      outside, overflow: document.documentElement.scrollWidth > innerWidth,
      sortFits: canvas.measureText('Most posts').width <= room + 1,
      contrast: (Math.max(ink, paper) + .05) / (Math.min(ink, paper) + .05),
      muted: placeholder.color === getComputedStyle(document.querySelector('.tag-controls [role=status]')).color &&
        placeholder.opacity === '1',
    };
  });
  assert.deepEqual(measurements.outside, [], label);
  assert(!measurements.overflow && measurements.sortFits && measurements.muted && measurements.contrast >= 4.5,
    label + ' ' + JSON.stringify(measurements));
  const issues = await page.evaluate(async () => (await axe.run(document)).violations.map(v => [v.id, v.nodes[0].html]));
  assert.deepEqual(issues, [], label);
  if (shots) await page.screenshot({ path: join(shots, label + '.png') });
  return measurements.contrast.toFixed(2);
}

try {
  const plain = await open(390, 844, 'light', 16, { js: false });
  await plain.goto(tags + '?q=rust&sort=count#neural-rendering');
  assert.equal(await plain.$eval('.tag-controls', el => el.getClientRects().length), 0);
  const gap = await plain.evaluate(() => (document.querySelector('.cloud').getBoundingClientRect().top -
    document.querySelector('h1').getBoundingClientRect().bottom) / parseFloat(getComputedStyle(document.documentElement).fontSize));
  assert(Math.abs(gap - 1.3) < .01, 'no-JS keeps the normal 1.3rem tag margin');
  const all = await plain.$$eval('.tag-group', rows => rows.map(g => [g.id, g.querySelectorAll('.list a').length]));
  assert(all.length > 50);
  assert.deepEqual(all.map(([id]) => id), all.map(([id]) => id).sort());
  await checkLists(plain, all);
  await checkAnchor(plain, 'neural-rendering');
  await plain.close();
  console.log(`PASS no-JS: all ${all.length} tags and groups, direct anchor, no controls`);

  const sizes = [[390, 844, 16], [1440, 900, 16], [320, 568, 32]];
  for (const size of sizes) {
    await checkLoading(...size, all);
    await checkLoading(...size, all, true);
  }

  const byCount = [...all].sort((a, b) => b[1] - a[1]);
  const games = byCount.filter(([id]) => id.includes('game'));
  for (const scheme of ['light', 'dark']) {
    for (const [width, height, standard] of sizes) {
      const label = `tags-${width}-${standard}-${scheme}`;
      const page = await open(width, height, scheme, standard);
      await trackLayout(page);
      await page.goto(tags);
      await checkStable(page, label);
      const initialRequests = requests.length;
      const historyLength = await page.evaluate(() => history.length);
      await checkLists(page, all);
      await page.evaluate(axe.source);
      const contrast = await checkLayout(page, label);
      await page.select('#tag-sort', 'count');
      await checkLists(page, byCount);
      await page.type('#tag-filter', 'ＧaMe');
      await checkLists(page, games);
      assert.equal(await page.$eval('[role=status]', el => el.textContent), `${games.length} of ${all.length} tags`);
      assert.equal(new URL(page.url()).searchParams.get('q'), 'ＧaMe');
      assert.equal(new URL(page.url()).searchParams.get('sort'), 'count');
      await checkLayout(page, label + '-filtered');
      await page.keyboard.type('/123456');
      assert.equal(await page.$eval('#tag-filter:focus', input => input.value), 'ＧaMe/123456');
      await checkLists(page, []);
      assert.equal(await page.$eval('[role=status]', el => el.textContent), 'No matching tags');
      assert(await page.evaluate(() => document.body.offsetHeight >= innerHeight), 'empty state fills the viewport');
      await checkLayout(page, label + '-empty');
      if (width === 390) await page.tap('#tag-clear');
      else {
        await page.keyboard.press('Tab');
        assert(await page.$('#tag-clear:focus-visible'));
        await page.keyboard.press('Enter');
      }
      assert.equal(await page.$eval('#tag-filter:focus', input => input.value), '');
      assert.equal(page.url(), tags + '?sort=count');
      await checkLists(page, byCount);
      await page.select('#tag-sort', '');
      await checkLists(page, all);
      assert.equal(page.url(), tags);
      assert.equal(await page.evaluate(() => history.length), historyLength, 'replace without new history entries');
      assert.deepEqual(requests.slice(initialRequests), [], 'no requests while filtering or sorting');
      await page.close();
      console.log(`PASS ${label}: both orders, NFKC, status, shortcuts, Clear, axe, placeholder ${contrast}:1`);
    }
  }

  const page = await open(390, 844, 'dark');
  await page.goto(tags + '?q=game&sort=count');
  await checkLists(page, games);
  await page.tap('.cloud a[href="#gamedev"]');
  await checkAnchor(page, 'gamedev');
  assert.equal(page.url(), tags + '?q=game&sort=count#gamedev');
  await page.select('#tag-sort', '');
  await checkLists(page, all.filter(([id]) => id.includes('game')));
  assert.equal(page.url(), tags + '?q=game#gamedev', 'keep the filter and matching anchor');
  await page.click('#tag-clear');
  await page.type('#tag-filter', 'rust');
  assert.equal(page.url(), tags + '?q=rust', 'remove the now hidden anchor');
  await page.goBack();
  await checkLists(page, games);
  assert.equal(await page.$eval('#tag-filter', el => el.value), 'game');
  assert.equal(await page.$eval('#tag-sort', el => el.value), 'count');
  await page.goForward();
  await checkLists(page, all.filter(([id]) => id.includes('rust')));
  assert.equal(await page.$eval('#tag-filter', el => el.value), 'rust');
  assert.equal(await page.$eval('#tag-sort', el => el.value), '');
  await page.goto(tags + '?q=vr&sort=count#rust');
  await checkAnchor(page, 'rust');
  await checkLists(page, byCount);
  assert.equal(page.url(), tags + '?sort=count#rust', 'incoming fragment beats conflicting filter');
  await page.goto(tags + '?q=game&sort=count#gamedev');
  await checkAnchor(page, 'gamedev');
  await checkLists(page, games);
  await page.goto(tags + '?sort=unknown');
  await checkLists(page, all);
  const start = requests.length;
  await page.goto(new URL('2026/12/10/one-engine-four-worlds.html', base).href);
  assert(!requests.slice(start).some(path => path.endsWith('/tags.js')), 'no tag script on posts');
  await Promise.all([page.waitForNavigation(), page.tap('.tags a[href$="#neural-rendering"]')]);
  await checkAnchor(page, 'neural-rendering');
  await checkLists(page, all);
  assert.deepEqual(requests.filter(path => /\/(search\.js|search-index\.json)$/.test(path)), []);
  assert.deepEqual(errors, []);
  console.log('PASS tag cloud, article badge, direct fragments, Back/Forward, no search requests or console errors');
} finally {
  await browser.close();
}
