#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const target = new URL(process.argv[2] || 'http://127.0.0.1:8765/wingsuit/');
target.searchParams.set('backend', 'webgl2');
const screenshots = process.env.CLIFFWING_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', headless: true,
  args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--disable-audio-output',
    '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 45000
});

try {
  for (const [width, height] of [[390, 844], [844, 390]]) {
    const errors = [], page = await browser.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    page.on('error', e => errors.push(e.message));
    try {
      await page.setViewport({ width, height, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
      await page.setCacheEnabled(false);
      await page.evaluateOnNewDocument(() => {
        document.addEventListener('pointermove', e => {
          window.__mobileLastMove = [e.clientX, e.clientY];
        }, true);
        // Exercise real input/physics/render callbacks without depending on desktop rAF scheduling.
        let nextId = 0, now;
        const frames = new Map();
        window.requestAnimationFrame = cb => { frames.set(++nextId, cb); return nextId; };
        window.cancelAnimationFrame = id => frames.delete(id);
        window.__mobileFrame = () => {
          now = (now ?? performance.now()) + 1000 / 60;
          const pending = [...frames.values()]; frames.clear();
          for (const cb of pending) cb(now);
        };
      });
      const response = await page.goto(target.href, { waitUntil: 'networkidle0' });
      assert.equal(response.status(), 200);
      await page.waitForFunction(() => window.__CLIFFWING_TEST__, { polling: 50, timeout: 30000 });
      await pump(page, 2);
      const layout = await checkLayout(page, true);
      assert.deepEqual(layout.canvas, [width * 1.5, height * 1.5], 'touch DPR must be capped');
      const metadata = await page.evaluate(() => ({
        guide: getComputedStyle(document.querySelector('.keys-grid.touch-copy')).display,
        keyboard: getComputedStyle(document.querySelector('.keys-grid.desktop-copy')).display,
        image: document.querySelector('meta[property="og:image"]')?.content,
        description: document.querySelector('meta[name="description"]')?.content,
        back: document.querySelector('#backToLog').getAttribute('href')
      }));
      assert.notEqual(metadata.guide, 'none');
      assert.equal(metadata.keyboard, 'none');
      assert.equal(new URL(metadata.image).pathname, '/log/assets/img/cliffwing-hero.jpg');
      assert.ok(metadata.description?.length > 20);
      assert.equal(metadata.back, '/log/');
      await capture(page, `start-${width}x${height}`);

      const jump = await page.$eval('#btnJump', el => {
        const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];
      });
      await page.touchscreen.tap(...jump);
      const flight = await page.evaluate(() => {
        const api = window.__CLIFFWING_TEST__;
        const before = api.getState(); api.stepFrames(20);
        return { before, after: api.getState() };
      });
      assert.equal(flight.before.mode, 'flying', 'real touch must activate Jump');
      assert.equal(flight.after.mode, 'flying');
      assert.notEqual(flight.before.rig.z, flight.after.rig.z);
      await pump(page, 2);
      await checkLayout(page, false);

      // Start away from the screen centre: absolute-coordinate steering would jerk here.
      await page.evaluate(() => window.__CLIFFWING_TEST__.teleportFlight(0, 900, -220, 0, -0.2, 45, 0.56, 0));
      const x = Math.round(width * 0.27), y = Math.round(height * 0.6);
      // CDP tracks each touch sequence per session; cancellation must use its originating session.
      const cdp = await page.createCDPSession();
      let nextTouchId = 0;
      const touchStart = async (x, y) => {
        const point = { x: Math.round(x), y: Math.round(y), id: ++nextTouchId, radiusX: 1, radiusY: 1, force: 0.5 };
        const send = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [point] });
        await send('touchStart');
        return { move: (x, y) => { point.x = Math.round(x); point.y = Math.round(y); return send('touchMove'); },
          end: () => send('touchEnd') };
      };
      const finger = await touchStart(x, y);
      await pump(page, 8);
      await assertNeutral(page, 'finger landing');
      const anchor = await page.$eval('#touchStick', el => {
        const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];
      });
      assert.deepEqual(anchor, [x, y]);
      await move(page, finger, x + 2, y + 2);
      await pump(page, 5);
      await assertNeutral(page, 'small finger jitter');
      await move(page, finger, x + 40, y);
      await pump(page, 15);
      assert.ok((await state(page)).turnInput > 0.35, 'drag right must turn right');
      await capture(page, `flight-${width}x${height}`);
      await move(page, finger, x - 40, y);
      await pump(page, 20);
      assert.ok((await state(page)).turnInput < -0.35, 'drag left must turn left');
      await move(page, finger, x, y - 50);
      await pump(page, 30);
      assert.ok((await state(page)).wingSpread < 0.3, 'drag up must dive');
      await move(page, finger, x, y + 50);
      await pump(page, 30);
      assert.ok((await state(page)).wingSpread > 0.8, 'drag down must glide');

      // A second finger must neither relocate nor release the first finger's stick.
      const second = await touchStart(width * 0.72, y);
      await move(page, second, width * 0.72 + 30, y - 40);
      await second.end();
      await pump(page, 5);
      assert.ok((await state(page)).wingSpread > 0.8, 'second finger must not steal control');
      assert.deepEqual(await page.$eval('#touchStick', el => [parseFloat(el.style.left), parseFloat(el.style.top)]), [x, y]);
      await finger.end();
      await assertReleased(page, 'finger release');

      const cancelled = await touchStart(x, y);
      await move(page, cancelled, x + 50, y);
      await pump(page, 10);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await assertReleased(page, 'touch cancellation');

      const blurred = await touchStart(x, y);
      await move(page, blurred, x + 50, y);
      const other = await browser.newPage();
      await other.bringToFront();
      await page.bringToFront();
      await other.close();
      await assertReleased(page, 'tab change');
      await blurred.end();

      const rotating = await touchStart(x, y);
      await move(page, rotating, x + 50, y);
      await page.setViewport({ width: height, height: width, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
      await assertReleased(page, 'orientation change');
      await rotating.end();
      await cdp.detach();
      await checkLayout(page, false);
      await page.setViewport({ width, height, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

      await page.evaluate(() => {
        const api = window.__CLIFFWING_TEST__;
        api.teleportFlight(0, api.terrainHeight(0, -220) + 0.1, -220, 0, -0.2, 45);
        api.stepFrames(101);
      });
      await pump(page, 2);
      assert.equal((await state(page)).mode, 'ledge');
      await checkLayout(page, true);
      const card = await page.$eval('.card', el => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
        scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflow: getComputedStyle(el).overflowY,
        touchAction: getComputedStyle(el).touchAction }));
      assert.ok(card.scrollWidth <= card.clientWidth, 'summary must not overflow horizontally');
      if (card.scrollHeight > card.clientHeight) {
        assert.equal(card.overflow, 'auto');
        assert.equal(card.touchAction, 'pan-y');
        await page.$eval('.card', el => { el.scrollTop = el.scrollHeight; });
        assert.ok(await page.$eval('.card', el => el.scrollTop > 0), 'long summary must scroll');
      }
      const comfort = await page.evaluate(() => window.__CLIFFWING_TEST__.verifyXRComfortInvariant());
      assert.equal(comfort.ok, true);
      await new Promise(resolve => setTimeout(resolve, 250));
      assert.deepEqual(errors, [], 'no console or page errors');
      console.log(JSON.stringify({ result: 'PASS', viewport: [width, height], ...layout, comfort, errors }));
    } catch (e) {
      process.exitCode = 1;
      const current = await page.evaluate(() => ({ state: window.__CLIFFWING_TEST__?.getState(),
        stick: document.querySelector('#touchStick')?.outerHTML }));
      console.error(JSON.stringify({ result: 'FAIL', viewport: [width, height], message: e.stack, current, errors }));
    } finally { await page.close(); }
  }
} finally { await browser.close(); }

async function state(page) { return page.evaluate(() => window.__CLIFFWING_TEST__.getState()); }
async function move(page, finger, x, y) {
  await page.evaluate(() => { window.__mobileLastMove = null; });
  await finger.move(x, y);
  await page.waitForFunction((x, y) => window.__mobileLastMove?.[0] === x && window.__mobileLastMove?.[1] === y,
    { polling: 10, timeout: 5000 }, Math.round(x), Math.round(y));
}
async function pump(page, count) {
  // Yield between GPU submissions so Chromium's compositor can consume each frame.
  for (let i = 0; i < count; i++) await page.evaluate(() => window.__mobileFrame());
}
async function assertNeutral(page, label) {
  const s = await state(page);
  assert.ok(Math.abs(s.turnInput) < 0.01 && Math.abs(s.wingSpread - 0.56) < 0.01,
    `${label}: expected neutral controls, got turn=${s.turnInput}, spread=${s.wingSpread}`);
}
async function assertReleased(page, label) {
  await page.waitForFunction(() => !document.getElementById('touchStick').classList.contains('active'),
    { polling: 10, timeout: 5000 });
  await pump(page, 65);
  await assertNeutral(page, label);
}
async function capture(page, name) {
  if (screenshots) await page.screenshot({ path: join(screenshots, `${name}.png`) });
}
async function checkLayout(page, showCard) {
  const result = await page.evaluate(showCard => {
    const selectors = ['.score-box', ...['btnReset', 'btnMood', 'btnVig', 'btnAudio', 'btnVrTop'].map(id => `#${id}`),
      ...[1, 2, 3].map(n => `.gauge:nth-child(${n})`), ...(showCard ? ['.card'] : ['#callout.show'])];
    const boxes = selectors.flatMap(selector => {
      const el = document.querySelector(selector);
      if (!el || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return [];
      const r = el.getBoundingClientRect();
      return [{ selector, x: r.x, y: r.y, right: r.right, bottom: r.bottom }];
    });
    const canvas = document.getElementById('gfx');
    return { width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth,
      canvas: [canvas.width, canvas.height], boxes };
  }, showCard);
  assert.ok(result.scrollWidth <= result.width, 'no horizontal scrolling');
  for (const [i, a] of result.boxes.entries()) {
    assert.ok(a.x >= -0.5 && a.y >= -0.5 && a.right <= result.width + 0.5 && a.bottom <= result.height + 0.5,
      `${a.selector} must be inside viewport: ${JSON.stringify(a)}`);
    for (const b of result.boxes.slice(i + 1)) {
      assert.ok(a.right <= b.x + 0.5 || b.right <= a.x + 0.5 || a.bottom <= b.y + 0.5 || b.bottom <= a.y + 0.5,
        `${a.selector} overlaps ${b.selector}`);
    }
  }
  return result;
}
