#!/usr/bin/env node
// Use a rendered Jekyll site (see AGENTS.md). Faults stay in this browser.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8765/log/');
const selected = process.argv[3];
const live = selected === '--live';
const screenshots = process.env.COMPARE_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });
const paths = {
  single: '2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html',
  dual: '2026/12/10/one-engine-four-worlds.html'
};
const scenarios = ['slow', 'out-of-order', 'late-error', '404-retry', 'decode-error', 'decode-delay',
  'timeout', 'cancel-selection', 'restore-shown', 'keyboard', 'pointer-cancel', 'capture-loss', 'touch-scroll'];
assert(!selected || live || [...scenarios, 'two-sides'].includes(selected), `unknown scenario: ${selected}`);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  headless: true, args: ['--disable-audio-output'], defaultViewport: { width: 1100, height: 900 } });

function inspect(side) {
  const figure = document.querySelector('.cmp');
  const group = [...figure.querySelectorAll('.cmp-tabs')].find(group => (group.dataset.side || 'left') === side);
  const image = side === 'left' ? figure.querySelector('.cmp-before') : figure.querySelector('.cmp-after, .cmp-stage > img:not(.cmp-before)');
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
  const context = canvas.getContext('2d'); context.drawImage(image, 0, 0, 32, 32);
  let hash = 2166136261;
  for (const value of context.getImageData(0, 0, 32, 32).data) hash = Math.imul(hash ^ value, 16777619);
  const buttons = [...group.querySelectorAll('button[data-src]')];
  // Hold the real network request. Alternatives share the displayed layer's widths and sizes.
  const selected = image.srcset.split(', ').find(entry => new URL(entry.split(' ')[0], document.baseURI).href === image.currentSrc);
  const descriptor = selected?.split(' ')[1];
  const candidate = button => button.dataset.srcset
    ? button.dataset.srcset.split(', ').find(entry => entry.endsWith(' ' + descriptor)).split(' ')[0]
    : button.dataset.src;
  return {
    view: { src: image.currentSrc, alt: image.alt, label: figure.querySelector(`.cmp-tag.${side}`).textContent,
      active: buttons.findIndex(button => button.classList.contains('active')),
      pressed: buttons.map(button => button.getAttribute('aria-pressed')), hash: hash >>> 0,
      complete: image.complete && image.naturalWidth > 0 },
    pending: group.querySelectorAll('.pending').length, state: group.dataset.state, status: group.querySelector('.cmp-status')?.textContent,
    buttons: buttons.map(button => ({ src: new URL(candidate(button), document.baseURI).href,
      label: button.dataset.label || button.textContent.trim(), alt: button.dataset.alt || button.dataset.label || button.textContent.trim() }))
  };
}

try {
  for (const [type, path] of Object.entries(paths)) {
    const tests = live ? ['live'] : selected ? [selected] : [...scenarios, ...(type === 'dual' ? ['two-sides'] : [])];
    for (const scenario of tests) {
      if (scenario === 'two-sides' && type !== 'dual') continue;
      const page = await browser.newPage();
      const gates = new Set(), held = new Map(), expectedFailures = new Set();
      const errors = [], resourceErrors = [];
      page.on('pageerror', error => errors.push(`JavaScript: ${error.message}`));
      page.on('error', error => errors.push(`browser: ${error.message}`));
      page.on('console', message => {
        if (message.type() !== 'error') return;
        if (expectedFailures.has(message.location().url) && message.text().startsWith('Failed to load resource:')) resourceErrors.push(message.text());
        else errors.push(`console: ${message.text()}`);
      });
      try {
        await page.setCacheEnabled(false);
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        if (scenario === 'touch-scroll') await page.setViewport({ width: 390, height: 844, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
        await page.evaluateOnNewDocument(timeoutTest => {
          window.compareRejections = [];
          window.compareDecoded = {};
          window.compareImageErrors = {};
          addEventListener('unhandledrejection', event => compareRejections.push(String(event.reason)));
          const NativeImage = window.Image;
          window.Image = function(...args) {
            const image = new NativeImage(...args);
            image.addEventListener('error', () => { compareImageErrors[image.currentSrc] = true; });
            return image;
          };
          window.Image.prototype = NativeImage.prototype;
          const decode = HTMLImageElement.prototype.decode;
          HTMLImageElement.prototype.decode = async function() {
            await decode.call(this);
            compareDecoded[this.currentSrc] = true;
          };
          if (timeoutTest) {
            const timeout = window.setTimeout.bind(window);
            window.setTimeout = (fn, ms, ...args) => timeout(fn, ms === 20000 ? 500 : ms, ...args);
          }
        }, scenario === 'timeout');
        await page.setRequestInterception(true);
        page.on('request', request => {
          if (gates.has(request.url())) held.set(request.url(), request);
          else request.continue().catch(error => errors.push(error.message));
        });
        const response = await page.goto(new URL(path, base).href, { waitUntil: 'domcontentloaded' });
        assert.equal(response.status(), 200);
        await page.$eval('.cmp', figure => figure.scrollIntoView({ block: 'center' }));
        await page.waitForFunction(() => [...document.querySelector('.cmp').querySelectorAll('img')].every(image => image.complete && image.naturalWidth > 0));
        const left = await page.evaluate(inspect, 'left');
        const right = type === 'dual' ? await page.evaluate(inspect, 'right') : null;
        const source = left.buttons[1].src, newer = left.buttons[2].src;
        const choose = (side, index) => page.evaluate((side, index) => {
          const group = [...document.querySelector('.cmp').querySelectorAll('.cmp-tabs')].find(group => (group.dataset.side || 'left') === side);
          group.querySelectorAll('button[data-src]')[index].click();
        }, side, index);
        const waitState = (side, state) => page.waitForFunction((side, state) => {
          const group = [...document.querySelector('.cmp').querySelectorAll('.cmp-tabs')].find(group => (group.dataset.side || 'left') === side);
          return group.dataset.state === state;
        }, { timeout: 10000 }, side, state);
        const waiting = async url => {
          for (let i = 0; i < 100 && !held.has(url); i++) await delay(20);
          assert(held.has(url), `expected pending request: ${url}`);
          return held.get(url);
        };
        const release = async (url, fail = false) => {
          const request = await waiting(url); gates.delete(url); held.delete(url);
          if (fail) { expectedFailures.add(url); await request.respond({ status: 404, contentType: 'text/plain', body: 'Missing test image' }); }
          else await request.continue();
        };
        const unchanged = async (side, original) => assert.deepEqual((await page.evaluate(inspect, side)).view, original.view, 'keep image, pixels, label, alt and active button together while pending/failed');
        const chosen = async (side, index) => {
          await waitState(side, 'ready');
          const current = await page.evaluate(inspect, side), choice = current.buttons[index];
          assert.equal(current.view.src, choice.src); assert.equal(current.view.alt, choice.alt);
          assert.equal(current.view.label, choice.label); assert.equal(current.view.active, index);
          assert.deepEqual(current.view.pressed, current.buttons.map((_, i) => String(i === index)));
          assert(current.view.complete); assert.equal(current.status, '');
          return current;
        };

        if (scenario === 'restore-shown') {
          // Follow a link back to the still-visible choice while another image is in flight.
          const side = right ? 'right' : 'left';
          const index = right ? 2 : 1;
          const original = right || left;
          const late = original.buttons[index].src;
          gates.add(late);
          await choose(side, index);
          await waiting(late);
          assert.equal((await page.evaluate(inspect, side)).pending, 1);
          await page.evaluate(() => {
            const figure = document.querySelector('.cmp');
            const params = new URLSearchParams({ compare: figure.dataset.cmpKey, pos: 37 });
            for (const group of figure.querySelectorAll('.cmp-tabs')) {
              params.set(group.dataset.side || 'left', group.querySelector('[aria-pressed="true"]').dataset.key);
            }
            location.hash = params.toString();
          });
          await page.waitForFunction(() => document.querySelector('.cmp-knob').getAttribute('aria-valuenow') === '37');
          const restored = await page.evaluate(inspect, side);
          await release(late);
          await page.waitForFunction(url => compareDecoded[url], {}, late);
          assert.deepEqual(await page.evaluate(inspect, side), original, 'late decode must not override the linked view');
          assert.deepEqual(restored, original, 'restore clears pending state immediately');
        } else if (['slow', 'out-of-order', 'late-error', '404-retry', 'timeout', 'cancel-selection', 'two-sides'].includes(scenario)) {
          if (scenario === 'slow') await page.$eval('.cmp-tabs button[data-src]:nth-of-type(2)', button => { button.dataset.alt = 'A precise supplied description of this alternative'; });
          gates.add(source); await choose('left', 1); await waiting(source);
          await unchanged('left', left); await waitState('left', 'loading');
          assert.match((await page.evaluate(inspect, 'left')).status, /Loading/);
          if (scenario === 'out-of-order' || scenario === 'late-error') {
            gates.add(newer); await choose('left', 2); await waiting(newer);
            await unchanged('left', left); await release(newer); const current = await chosen('left', 2);
            await release(source, scenario === 'late-error');
            await page.waitForFunction((source, failure) => failure ? compareImageErrors[source] : compareDecoded[source], {}, source, scenario === 'late-error');
            await chosen('left', 2); assert.notEqual(current.view.hash, left.view.hash, 'new image pixels must actually differ');
          } else if (scenario === 'cancel-selection') {
            await choose('left', 0); await chosen('left', 0); await release(source);
            await page.waitForFunction(source => compareDecoded[source], {}, source); await chosen('left', 0);
          } else if (scenario === 'two-sides') {
            const rightSource = right.buttons[2].src;
            gates.add(rightSource); await choose('right', 2); await waiting(rightSource);
            await unchanged('right', right); await release(rightSource); await chosen('right', 2);
            await unchanged('left', left); await waitState('left', 'loading');
            await release(source); await chosen('left', 1); await chosen('right', 2);
          } else if (scenario === '404-retry' || scenario === 'timeout') {
            if (scenario === '404-retry') await release(source, true);
            await waitState('left', 'error'); await unchanged('left', left);
            assert.match((await page.evaluate(inspect, 'left')).status, /retry/);
            if (screenshots) await page.screenshot({ path: resolve(screenshots, `${type}-${scenario}.png`) });
            if (scenario === 'timeout') await release(source);
            await choose('left', 1); await chosen('left', 1);
          } else {
            await delay(150); await unchanged('left', left);
            if (screenshots) await page.screenshot({ path: resolve(screenshots, `${type}-loading.png`) });
            await release(source); const current = await chosen('left', 1);
            assert.notEqual(current.view.hash, left.view.hash);
          }
        } else if (scenario.startsWith('decode-')) {
          await page.evaluate((source, fail) => {
            const original = HTMLImageElement.prototype.decode;
            window.restoreDecode = () => { HTMLImageElement.prototype.decode = original; };
            HTMLImageElement.prototype.decode = async function() {
              await original.call(this);
              if (this.currentSrc === source) {
                if (fail) throw new Error('Test decode failure');
                await new Promise(resolve => { window.releaseDecode = resolve; });
              }
            };
          }, source, scenario === 'decode-error');
          await choose('left', 1);
          if (scenario === 'decode-delay') {
            await page.waitForFunction(() => window.releaseDecode);
            await unchanged('left', left); await waitState('left', 'loading');
            await page.evaluate(() => { restoreDecode(); releaseDecode(); });
          } else {
            await waitState('left', 'error'); await unchanged('left', left);
            await page.evaluate(() => restoreDecode()); await choose('left', 1);
          }
          await chosen('left', 1);
        } else if (scenario === 'keyboard') {
          await page.focus('.cmp-knob');
          const position = () => page.$eval('.cmp-knob', knob => Number(knob.getAttribute('aria-valuenow')));
          const initial = await position();
          await page.keyboard.press('ArrowRight'); assert.equal(await position(), initial + 2);
          await page.keyboard.down('Shift'); await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Shift'); assert.equal(await position(), initial - 8);
          await page.keyboard.press('Home'); await page.keyboard.press('ArrowLeft'); assert.equal(await position(), 0);
          await page.keyboard.press('End'); await page.keyboard.press('ArrowRight'); assert.equal(await position(), 100);
        } else if (scenario === 'pointer-cancel' || scenario === 'capture-loss') {
          await page.$eval('.cmp-stage', stage => {
            stage.scrollIntoView({ block: 'center' });
            stage.addEventListener('pointerdown', event => { window.dragPointer = event.pointerId; }, { once: true });
            stage.addEventListener('gotpointercapture', () => { window.captureSeen = true; }, { once: true });
          });
          const box = await (await page.$('.cmp-stage')).boundingBox();
          await page.mouse.move(box.x + box.width * .3, box.y + box.height * .6); await page.mouse.down();
          assert(await page.$eval('.cmp-stage', stage => stage.classList.contains('dragging')));
          await page.mouse.move(box.x + box.width * .3, box.y + box.height * .6 + 1);
          await page.waitForFunction(() => window.captureSeen);
          await page.evaluate(cancel => {
            const stage = document.querySelector('.cmp-stage');
            if (cancel) stage.dispatchEvent(new PointerEvent('pointercancel', { pointerId: dragPointer, bubbles: true }));
            else stage.releasePointerCapture(dragPointer);
          }, scenario === 'pointer-cancel');
          await page.mouse.move(box.x + box.width * .8, box.y + box.height * .6);
          assert.equal(await page.$eval('.cmp-stage', stage => stage.classList.contains('dragging')), false);
          assert.equal(await page.$eval('.cmp-knob', knob => Number(knob.getAttribute('aria-valuenow'))), 30, 'cancelled drag must stop responding');
          await page.mouse.up(); await page.mouse.down(); await page.mouse.up();
          assert.equal(await page.$eval('.cmp-knob', knob => Number(knob.getAttribute('aria-valuenow'))), 80, 'a new gesture must work');
        } else if (scenario === 'touch-scroll') {
          await page.$eval('.cmp-stage', stage => {
            stage.scrollIntoView({ block: 'center' }); window.touchCancels = 0;
            stage.addEventListener('pointercancel', () => touchCancels++);
          });
          assert.equal(await page.$eval('.cmp-stage', stage => getComputedStyle(stage).touchAction), 'pan-y');
          const box = await (await page.$('.cmp-stage')).boundingBox(), before = await page.evaluate(() => scrollY);
          const cdp = await page.createCDPSession();
          const x = box.x + box.width * .6, y = box.y + box.height * .6;
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
          for (let i = 1; i <= 6; i++) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 20 * i, id: 1 }] });
            await delay(30);
          }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await delay(100);
          assert(await page.evaluate(before => scrollY > before + 20, before), 'a vertical touch gesture must scroll the page');
          assert(await page.evaluate(() => touchCancels > 0), 'native scrolling must cancel the drag');
          assert.equal(await page.$eval('.cmp-stage', stage => stage.classList.contains('dragging')), false);
        } else if (scenario === 'live') {
          for (let i = 0; i < left.buttons.length; i++) { await choose('left', i); await chosen('left', i); }
          if (right) for (let i = 0; i < right.buttons.length; i++) { await choose('right', i); await chosen('right', i); }
          if (screenshots) await page.screenshot({ path: resolve(screenshots, `${type}-live.png`) });
        }
        await delay(50);
        assert.deepEqual(await page.evaluate(() => compareRejections), []);
        assert.deepEqual(errors, [], 'no unexpected browser/console errors');
        console.log(JSON.stringify({ result: 'PASS', type, scenario, url: page.url(), resourceErrors }));
      } catch (error) {
        process.exitCode = 1;
        console.error(JSON.stringify({ result: 'FAIL', type, scenario, message: error.message, errors }));
      } finally { await page.close(); }
    }
  }
} finally { await browser.close(); }
