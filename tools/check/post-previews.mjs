import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8765/log/');
const shots = process.env.PREVIEW_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const expected = [
  { path: '2026/12/24/two-games-i-dont-understand.html', card: 'two-games-thumb.webp', og: 'two-games-hero.jpg' },
  { path: '2026/12/23/twenty-games-for-a-decided-battle.html', card: 'armada-pitch-thumb.webp', og: 'armada-pitch-hero.jpg' },
  { path: '2026/12/23/sir-avatar.html', card: 'sir-avatar-thumb.webp', og: 'sir-avatar-hero.jpg' },
];
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--disable-audio-output'] });
try {
  for (const [mode, width, height, javascript] of [['phone', 390, 844, true], ['desktop', 1440, 1000, true], ['no-js-phone', 390, 844, false]]) {
    const page = await browser.newPage();
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(request.url()));
    await page.setCacheEnabled(false);
    await page.setViewport({ width, height, isMobile: width === 390, hasTouch: width === 390, deviceScaleFactor: width === 390 ? 3 : 1 });
    await page.setJavaScriptEnabled(javascript);
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const response = await page.goto(base.href, { waitUntil: 'networkidle0' });
    assert.equal(response.status(), 200);
    const cards = await page.$$('.latest .card');
    assert.equal(cards.length, 3);
    for (let index = 0; index < cards.length; index++) {
      await cards[index].scrollIntoView();
      await page.waitForFunction(index => {
        const image = document.querySelectorAll('.latest .card img')[index];
        return image.complete && image.naturalWidth > 0;
      }, {}, index);
      const state = await cards[index].evaluate(card => {
        const image = card.querySelector('img');
        const rect = card.getBoundingClientRect();
        return { href: card.href, src: image.currentSrc, width: image.naturalWidth, height: image.naturalHeight,
          alt: image.alt, left: rect.left, right: rect.right, viewport: innerWidth,
          imageHeight: image.getBoundingClientRect().height, title: card.querySelector('h3').textContent };
      });
      assert.equal(state.href, new URL(expected[index].path, base).href);
      assert.equal(state.src, new URL('assets/img/' + expected[index].card, base).href);
      assert.equal(state.alt, '', 'The link already has its article title');
      assert.ok(state.left >= 0 && state.right <= state.viewport, `${mode}: card fits the viewport`);
      assert.ok(state.imageHeight > 100 && state.width >= 960);
      if (shots) await cards[index].screenshot({ path: `${shots}/${mode}-${index + 1}.png` });
      console.log(JSON.stringify({ mode, card: index + 1, ...state, ok: true }));
    }
    for (const post of expected) {
      if (post.og !== post.card) {
        assert.ok(!requests.some(url => url.includes('/' + post.og)), `The homepage uses ${post.card}, not ${post.og}`);
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  for (const post of expected) {
    const page = await browser.newPage();
    const response = await page.goto(new URL(post.path, base).href, { waitUntil: 'domcontentloaded' });
    assert.equal(response.status(), 200);
    const og = await page.$eval('meta[property="og:image"]', element => element.content);
    assert.equal(og, 'https://h0bb3.github.io/log/assets/img/' + post.og);
    assert.equal(await page.$eval('meta[name="twitter:card"]', element => element.content), 'summary_large_image');
    console.log(JSON.stringify({ post: post.path, og, ok: true }));
    await page.close();
  }
} finally { await browser.close(); }
