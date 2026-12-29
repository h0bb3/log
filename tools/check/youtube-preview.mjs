import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = process.argv[2] || 'http://127.0.0.1:8765/log/';
const live = process.argv.includes('--live');
const shots = process.env.YOUTUBE_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const posts = [
  ['2026/12/03/corecad.html', 'DaAU5R6_OPY', 'CoreCAD: real CAD in your browser, driven by your AI agent'],
  ['2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html', 'UTca9M8Tds4', 'Teaching a Diffusion Model to Read a G-Buffer | Noatun Neural Renderer'],
  ['2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html', 'OR1iWPXyI7M', 'Seamless Neural G-Buffer Rendering: Stage 3 | Noatun Neural'],
  ['2026/12/10/one-engine-four-worlds.html', 'F2dE0ALp2qs', 'One Engine, Four Worlds: Swapping Art Direction with One Weight File'],
];
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--disable-audio-output'] });
let failures = 0;
try {
  for (const [path, id, title] of posts) {
    for (const scenario of live ? ['live'] : ['touch', 'enter', 'space-reduced', 'no-js', 'missing-js', 'blocked']) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      const errors = [];
      const youtube = [];
      const blocked = [];
      try {
        await page.setCacheEnabled(false);
        await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
        if (scenario === 'no-js') await page.setJavaScriptEnabled(false);
        if (scenario === 'space-reduced') await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        page.on('pageerror', error => errors.push(error.message));
        page.on('request', request => { if (/https:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com|[^/]*ytimg\.com)\//.test(request.url())) youtube.push(request.url()); });
        if (!live) {
          await page.setRequestInterception(true);
          page.on('request', request => {
            if (request.url().endsWith('/youtube-preview.js') && scenario === 'missing-js') return request.abort();
            if (request.url().startsWith('https://www.youtube.com/')) {
              if (scenario === 'blocked' && request.url().includes('/embed/')) {
                blocked.push(request.url());
                return request.abort('blockedbyclient');
              }
              return request.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Video destination</title><p>Video fixture</p>' });
            }
            return request.continue();
          });
        }
        const response = await page.goto(new URL(path, base).href, { waitUntil: 'networkidle0' });
        assert.equal(response.status(), 200);
        await page.$eval('.youtube-preview', element => element.scrollIntoView({ behavior: 'instant', block: 'center' }));
        await page.waitForFunction(() => {
          const image = document.querySelector('.youtube-preview img');
          return image.complete && image.naturalWidth > 0;
        });
        assert.deepEqual(youtube, [], 'No YouTube request before activation, even when visible');
        assert.equal(await page.$$eval('iframe', frames => frames.length), 0);
        const state = await page.$eval('.youtube-preview', element => {
          const control = element.querySelector('.youtube-play');
          const rect = control.getBoundingClientRect();
          const player = element.querySelector('.youtube-player').getBoundingClientRect();
          return { tag: control.tagName, name: control.getAttribute('aria-label'), width: rect.width, height: rect.height,
            offsets: ['left', 'top', 'right', 'bottom'].map(side => rect[side] - player[side]),
            poster: element.querySelector('img').src, fallback: element.querySelector('.youtube-fallback a').href };
        });
        assert(state.offsets.every(offset => Math.abs(offset) < 1), 'Poster control fits the player on all four sides');
        assert.equal(new URL(state.poster).origin, new URL(base).origin, 'Poster is local');
        assert.equal(state.fallback, `https://www.youtube.com/watch?v=${id}`);
        assert.ok(Math.abs(state.width / state.height - 16 / 9) < .02, 'Reserved video aspect ratio');
        if (shots && (live || scenario === 'touch')) await (await page.$('.youtube-preview')).screenshot({ path: `${shots}/${id}-preview.png` });

        if (['no-js', 'missing-js'].includes(scenario)) {
          assert.equal(state.tag, 'A');
          await Promise.all([page.waitForNavigation(), page.click('.youtube-play')]);
          assert.equal(page.url(), state.fallback, 'The poster remains an ordinary working watch link');
        } else {
          assert.equal(state.tag, 'BUTTON');
          assert.equal(state.name, `Play video: ${title}`);
          if (scenario === 'enter' || scenario === 'space-reduced') {
            await page.focus('.youtube-play');
            await page.keyboard.press(scenario === 'enter' ? 'Enter' : 'Space');
          } else await page.tap('.youtube-play');
          await page.waitForSelector('.youtube-player iframe');
          await page.waitForFunction(() => document.querySelector('.youtube-player iframe') === document.activeElement);
          const frame = await page.$eval('.youtube-player iframe', element => ({ src: element.src, title: element.title,
            fullscreen: element.allowFullscreen, allow: element.allow, policy: element.referrerPolicy,
            width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height }));
          assert.equal(frame.src, `https://www.youtube.com/embed/${id}?autoplay=1`);
          assert.equal(frame.title, title);
          assert.equal(frame.fullscreen, true);
          assert.ok(frame.allow.includes('autoplay'));
          assert.equal(frame.policy, 'strict-origin-when-cross-origin');
          assert.ok(Math.abs(frame.width - state.width) < 1 && Math.abs(frame.height - state.height) < 1, 'No layout jump when creating the player');
          await page.waitForNetworkIdle({ idleTime: 500, timeout: 30000 });
          assert.ok(youtube.includes(frame.src));
          assert.equal(await page.$$eval('.youtube-player iframe', frames => frames.length), 1);
          assert.equal(await page.$('.youtube-play'), null);
          if (scenario === 'blocked') {
            assert.deepEqual(blocked, [frame.src]);
            await page.focus('.youtube-fallback a');
            await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
            assert.equal(page.url(), state.fallback, 'External watch link works when embedding is blocked');
          }
        }
        assert.deepEqual(errors, []);
        console.log(JSON.stringify({ id, scenario, ok: true, youtubeRequests: youtube.length }));
      } catch (error) {
        failures++;
        console.log(JSON.stringify({ id, scenario, ok: false, error: error.stack, errors }));
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
if (failures) process.exitCode = 1;
