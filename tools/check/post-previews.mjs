import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8765/log/');
const shots = process.env.PREVIEW_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const { origin, posts: expected } = JSON.parse(execFileSync('ruby', ['-rbundler/setup', 'tools/check/post-previews.rb'], {
  cwd: new URL('../../', import.meta.url),
  // Match the build's timezone for dated permalinks. Pages builds in UTC.
  env: { ...process.env, BUNDLE_GEMFILE: 'Gemfile', BUNDLE_FROZEN: 'true',
    ...(base.hostname.endsWith('.github.io') ? { TZ: 'UTC' } : {}) },
  encoding: 'utf8',
}));
assert.equal(expected.length, 3);

// A local preview can also leak an absolute production URL. Fragments never
// reach the network. Keep query strings for image services that resize by URL.
function resource(path) {
  const url = new URL(path, base);
  return (url.origin === base.origin ? origin : url.origin) + url.pathname + url.search;
}
const cardImages = new Set(expected.filter(post => post.card).map(post => resource(post.card)));
// A slow analytics host must not hold the homepage's network-idle check open.
async function newPage() {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', request => request.url() === 'https://gc.zgo.at/count.js'
    ? request.respond({ contentType: 'text/javascript', body: '' })
    : request.continue());
  return page;
}

const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--disable-audio-output'] });
try {
  for (const [mode, width, height, javascript] of [['phone', 390, 844, true], ['desktop', 1440, 1000, true], ['no-js-phone', 390, 844, false]]) {
    const page = await newPage();
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(resource(request.url())));
    await page.setCacheEnabled(false);
    await page.setViewport({ width, height, isMobile: width === 390, hasTouch: width === 390, deviceScaleFactor: width === 390 ? 3 : 1 });
    await page.setJavaScriptEnabled(javascript);
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const response = await page.goto(base.href, { waitUntil: 'domcontentloaded' });
    assert.equal(response.status(), 200);
    const cards = await page.$$('.latest .card');
    assert.equal(cards.length, 3);
    for (let index = 0; index < cards.length; index++) {
      const post = expected[index];
      const card = cards[index];
      await card.scrollIntoView();
      assert.equal(await card.evaluate(node => node.href), new URL(post.path, base).href);
      assert.equal((await card.$$('img')).length, post.card ? 1 : 0, post.path);
      if (post.card) {
        // Asked from here: without JavaScript the page runs no frames or timers, so waitForFunction looks once and
        // never again, and in CI the picture was not complete at that first look (t1522).
        for (const deadline = Date.now() + 30000; !await card.evaluate(node => node.querySelector('img').complete);) {
          assert.ok(Date.now() < deadline, mode + ': the picture of card ' + (index + 1) + ' did not load');
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
      const state = await card.evaluate(card => {
        const image = card.querySelector('img');
        const rect = card.getBoundingClientRect();
        return { href: card.href, src: image?.currentSrc, width: image?.naturalWidth, height: image?.naturalHeight,
          alt: image?.getAttribute('alt'), left: rect.left, right: rect.right, viewport: document.documentElement.clientWidth,
          imageHeight: image?.getBoundingClientRect().height, title: card.querySelector('h3').textContent };
      });
      assert.ok(state.left >= 0 && state.right <= Math.min(width, state.viewport), `${mode}: card fits the viewport`);
      if (post.card) {
        assert.equal(state.src, new URL(post.card, base).href);
        assert.equal(state.alt, '', 'The link already has its article title');
        assert.ok(state.imageHeight > 100 && state.width > 0 && state.height > 0, `Missing image: ${post.card}`);
      } else {
        assert.equal(await card.$eval('.thumb', node => node.textContent.trim()), 'h0');
      }
      if (shots) await card.screenshot({ path: `${shots}/${mode}-${index + 1}.png` });
      console.log(JSON.stringify({ mode, card: index + 1, ...state, ok: true }));
    }
    await page.waitForNetworkIdle();
    // The post tile among the projects (t1522) is the newest post: its address, title and picture, fetched
    // once for the tile and the card, and its description whole. A post without a picture has a tile
    // without one; one without a description shows what its card shows, or no text.
    const newest = expected[0], plain = text => text.replace(/\s+/g, ' ').trim();
    const tiles = await page.$$eval('.bento .tile-post', tiles => tiles.map(tile => ({
      href: tile.querySelector('h3 a').href, title: tile.querySelector('h3 a').textContent,
      images: [...tile.querySelectorAll('img')].map(image => image.src), text: tile.querySelector('.blurb')?.textContent ?? '' })));
    assert.equal(tiles.length, 1, `${mode}: one post tile`);
    const [tile] = tiles;
    assert.equal(tile.href, new URL(newest.path, base).href, `${mode}: the post tile opens the newest post`);
    assert.equal(plain(tile.title), plain(newest.title));
    assert.deepEqual(tile.images, newest.card ? [new URL(newest.card, base).href] : [], `${mode}: the post tile shows the picture of the newest post's card`);
    if (newest.card) assert.equal(requests.filter(url => url === resource(newest.card)).length, 1, `${mode}: ${newest.card} is fetched once for the tile and the card`);
    const cardText = await page.$eval('.latest .card .card-body > p:not(.card-meta)', node => node.textContent);
    assert.equal(plain(tile.text), plain(newest.description ?? cardText), `${mode}: the post tile shows ${newest.description ? 'the whole description' : 'the text of the card'}`);
    console.log(JSON.stringify({ mode, tile: newest.path, picture: newest.card, words: plain(tile.text).split(' ').length, ok: true }));
    // On mobile innerWidth can expand to include the overflow itself.
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(scrollWidth <= width, `${mode}: page width ${scrollWidth} exceeds ${width}px`);
    for (const post of expected) {
      if (post.og && !cardImages.has(resource(post.og))) {
        assert.ok(!requests.includes(resource(post.og)), `Homepage fetched the sharing image ${post.og}`);
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  for (const post of expected) {
    const page = await newPage();
    const response = await page.goto(new URL(post.path, base).href, { waitUntil: 'domcontentloaded' });
    assert.equal(response.status(), 200);
    const og = post.og && new URL(post.og, origin).href;
    const metadata = selector => page.$$eval(selector, nodes => nodes.map(node => node.content));
    assert.deepEqual(await metadata('meta[property="og:image"]'), og ? [og] : [], post.path);
    assert.deepEqual(await metadata('meta[name="twitter:card"]'), [og ? 'summary_large_image' : 'summary'], post.path);
    console.log(JSON.stringify({ post: post.path, og, ok: true }));
    await page.close();
  }
} finally { await browser.close(); }
