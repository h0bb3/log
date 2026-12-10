#!/usr/bin/env node
// Real browser APIs with faults injected outside the shipped game. No test-only shaders.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const target = process.argv[2] || 'http://127.0.0.1:8765/wingsuit/';
const headed = process.env.CLIFFWING_HEADED === '1';
const cases = ['no-webgpu', 'forced-webgl2', 'configure-failure', 'shader-failure',
  'pipeline-validation', 'already-lost', 'device-lost', 'runtime-validation', 'frame-exception', 'controls'];
const selected = process.argv[3];
if (selected) assert.ok(cases.includes(selected), `unknown scenario: ${selected}`);

for (const scenario of selected ? [selected] : cases) {
  const needsGPU = !['no-webgpu', 'forced-webgl2', 'controls'].includes(scenario);
  const runtime = ['device-lost', 'runtime-validation', 'frame-exception'].includes(scenario);
  const errors = [], warnings = [];
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', headless: !headed,
      args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=gl',
        '--disable-audio-output', // Native silent output stream; no dependency on a physical audio device.
        '--autoplay-policy=no-user-gesture-required', ...(headed ? ['--ozone-platform=wayland'] : []),
        ...(needsGPU ? ['--enable-features=Vulkan', ...(headed ? [] : ['--disable-vulkan-surface'])] : [])],
      defaultViewport: { width: 800, height: 600 }, protocolTimeout: 45000
    });
    const page = await browser.newPage();
    page.on('console', m => {
      if (m.type() === 'error') errors.push(m.text());
      if (m.type() === 'warn') warnings.push(m.text());
    });
    page.on('pageerror', e => errors.push(e.message));
    page.on('error', e => errors.push(e.message));
    await page.evaluateOnNewDocument(scenario => {
      const t = window.__browserTest = { adapterRequests: 0, gl: null, device: null, audio: null };
      // Pump actual render/input callbacks deterministically, including when Wayland
      // would otherwise pause rAF. Physics, rendering, events and storage remain real.
      let nextId = 0, now = performance.now();
      const frames = new Map();
      window.requestAnimationFrame = cb => { frames.set(++nextId, cb); return nextId; };
      window.cancelAnimationFrame = id => frames.delete(id);
      t.frame = (count = 1) => {
        for (let i = 0; i < count; i++) {
          const pending = [...frames.values()]; frames.clear(); now += 1000 / 60;
          for (const cb of pending) cb(now);
        }
      };
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        const ctx = getContext.call(this, type, ...args);
        if (type === 'webgpu' && ctx) t.gpuCanvas = this;
        if (type === 'webgl2' && ctx) t.gl = ctx;
        return ctx;
      };
      const Audio = window.AudioContext;
      window.AudioContext = class extends Audio {
        constructor(...args) { super(...args); t.audio = this; }
      };
      if (scenario === 'no-webgpu') {
        Object.defineProperty(navigator, 'gpu', { value: undefined });
        return;
      }
      const requestAdapter = GPU.prototype.requestAdapter;
      GPU.prototype.requestAdapter = function(...args) {
        t.adapterRequests++;
        return requestAdapter.apply(this, args);
      };
      const requestDevice = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function(...args) {
        const device = t.device = await requestDevice.apply(this, args);
        if (scenario === 'already-lost') device.destroy();
        return device;
      };
      if (scenario === 'configure-failure') {
        const configure = GPUCanvasContext.prototype.configure;
        GPUCanvasContext.prototype.configure = function(...args) {
          configure.apply(this, args);
          throw new Error('injected failure after WebGPU canvas configuration');
        };
      }
      if (scenario === 'shader-failure') {
        const create = GPUDevice.prototype.createShaderModule;
        let once = true;
        GPUDevice.prototype.createShaderModule = function(desc) {
          if (once) { once = false; desc = { ...desc, code: 'invalid WGSL for fallback regression' }; }
          return create.call(this, desc);
        };
      }
      if (scenario === 'pipeline-validation') {
        const create = GPUDevice.prototype.createRenderPipeline;
        let once = true;
        GPUDevice.prototype.createRenderPipeline = function(desc) {
          if (once) { once = false; desc = { ...desc, vertex: { ...desc.vertex, entryPoint: 'missing_entry_point' } }; }
          return create.call(this, desc);
        };
      }
    }, scenario);
    const url = new URL(target);
    url.searchParams.delete('backend');
    if (['forced-webgl2', 'controls'].includes(scenario)) url.searchParams.set('backend', 'webgl2');
    const response = await page.goto(url.href, { waitUntil: 'networkidle0' });
    assert.equal(response.status(), 200);
    await page.waitForFunction(() => window.__CLIFFWING_TEST__, { polling: 50, timeout: 30000 });
    if (runtime) {
      const before = await page.evaluate(() => {
        const api = window.__CLIFFWING_TEST__;
        api.jump(); api.stepFrames(20);
        return { state: api.getState(), gl: !!window.__browserTest.gl };
      });
      assert.equal(before.state.backend, 'webgpu');
      assert.equal(before.gl, false, 'WebGL2 must stay lazy during healthy WebGPU desktop play');
      await page.evaluate(scenario => {
        const t = window.__browserTest;
        if (scenario === 'device-lost') t.device.destroy();
        if (scenario === 'runtime-validation') {
          t.device.createSampler({ maxAnisotropy: 0 });
          t.device.queue.submit([]); // Flush Dawn's commands while the normal frame loop is paused.
        }
        if (scenario === 'frame-exception') {
          GPUQueue.prototype.submit = () => { throw new Error('injected frame submission exception'); };
          t.frame();
        }
      }, scenario);
      await page.waitForFunction(() => window.__CLIFFWING_TEST__.getState().backend === 'webgl2', { polling: 50 });
      const after = await page.evaluate(() => window.__CLIFFWING_TEST__.getState());
      assert.equal(after.mode, 'flying', 'fallback must retain the current run');
      if (scenario !== 'frame-exception') {
        assert.deepEqual(after.rig, before.state.rig);
        assert.equal(after.score, before.state.score);
      }
    }
    const result = await page.evaluate(() => {
      const api = window.__CLIFFWING_TEST__, t = window.__browserTest;
      const comfort = api.verifyXRComfortInvariant();
      api.teleportFlight(0, 440, -220, 0, -0.2, 50);
      t.frame();
      const gl = t.gl, canvas = document.getElementById('gfx');
      const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const colors = new Set();
      for (let i = 0; i < pixels.length; i += 400) colors.add(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`);
      return { backend: api.getState().backend, comfort, colors: colors.size,
        newCanvas: canvas !== t.gpuCanvas, adapterRequests: t.adapterRequests,
        fatalError: document.getElementById('errorBox').classList.contains('show') };
    });
    assert.equal(result.backend, 'webgl2');
    assert.equal(result.comfort.ok, true);
    assert.equal(result.newCanvas, true, 'fallback cannot reuse the WebGPU-bound canvas');
    assert.equal(result.fatalError, false);
    assert.ok(result.colors > 20, `fallback must draw a scene, got ${result.colors} pixel colors`);
    if (!needsGPU) assert.equal(result.adapterRequests, 0, 'forced fallback must not initialize WebGPU');
    if (runtime) {
      await page.mouse.move(700, 300); await page.mouse.down();
      await pumpFrames(page, 5);
      const turn = await page.evaluate(() => window.__CLIFFWING_TEST__.getState().turnInput);
      await page.mouse.up();
      assert.ok(turn > 0.1, 'pointer steering must work on the replacement canvas');
    }
    if (scenario === 'controls') await checkControls(page, browser);
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.deepEqual(errors, [], 'no console or page errors, including handled GPU faults');
    console.log(JSON.stringify({ result: 'PASS', scenario, ...result, errors, warnings }));
  } catch (e) {
    process.exitCode = 1;
    console.error(JSON.stringify({ result: 'FAIL', scenario, message: e.message, errors, warnings }));
  } finally {
    if (browser) await browser.close();
  }
}

async function checkControls(page, browser) {
  // Reload to remove scores/audio created by the comfort test above.
  await page.evaluate(() => localStorage.removeItem('cliffwing_best'));
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__CLIFFWING_TEST__, { polling: 50 });
  assert.equal(await page.evaluate(() => !!window.__browserTest.audio), false);
  await clickButton(page, '#btnJump');
  await waitForAudio(page, 'running', false);
  await page.keyboard.down('d');
  await page.keyboard.down('w');
  await pumpFrames(page, 5);
  const held = await page.evaluate(() => window.__CLIFFWING_TEST__.getState());
  assert.ok(held.turnInput > 0.1 && held.wingSpread < 0.5, 'held keys must steer and dive');
  const other = await browser.newPage();
  await other.bringToFront();
  await waitForAudio(page, 'suspended', true);
  await page.bringToFront();
  await waitForAudio(page, 'running', false);
  await pumpFrames(page, 60);
  const released = await page.evaluate(() => window.__CLIFFWING_TEST__.getState());
  assert.ok(Math.abs(released.turnInput) < 0.01 && Math.abs(released.wingSpread - 0.56) < 0.01,
    'tab blur must clear held steering/dive keys even without keyup');
  await page.keyboard.up('d'); await page.keyboard.up('w');
  await clickButton(page, '#btnAudio');
  await other.bringToFront();
  await waitForAudio(page, 'suspended', true);
  await page.bringToFront();
  await waitForAudio(page, 'running', false);
  assert.equal(await page.$eval('#btnAudio', el => el.textContent), 'Sound: OFF', 'tab return must preserve mute');
  await other.close();

  // Increasing real ring scores prove every reset path saves a new record.
  const paths = ['keyboard', 'button', 'gamepad', 'xr-buttons', 'crash'];
  for (let i = 0; i < paths.length; i++) {
    let score = await page.evaluate(count => {
      const api = window.__CLIFFWING_TEST__;
      api.reset();
      for (const ring of api.getRings().slice(0, count)) {
        api.teleportFlight(ring.x, ring.y + 2, ring.z + 8, 0, -0.2, 45);
        api.stepFrames(30, { turn: 0, spreadTarget: 0.58 }, 1 / 72);
      }
      return Math.floor(api.getState().score);
    }, i + 1);
    assert.ok(score > await page.evaluate(() => window.__CLIFFWING_TEST__.getState().bestScore));
    if (paths[i] === 'keyboard') await page.keyboard.press('r');
    if (paths[i] === 'button') await clickButton(page, '#btnReset');
    if (paths[i] === 'gamepad') await page.evaluate(() => {
      const getGamepads = navigator.getGamepads;
      navigator.getGamepads = () => [{ axes: [0, 0], buttons: [{}, {}, {}, { pressed: true }] }];
      window.__browserTest.frame();
      navigator.getGamepads = getGamepads;
    });
    if (paths[i] === 'xr-buttons') await page.evaluate(() => window.__CLIFFWING_TEST__.testXRControls(
      [-0.5, 1, -0.2], [0.5, 1, -0.2], [0, 1.6, 0], [{ pressed: true }, { pressed: true }]));
    if (paths[i] === 'crash') score = await page.evaluate(() => {
      const api = window.__CLIFFWING_TEST__;
      api.teleportFlight(0, api.terrainHeight(0, -220) + 0.1, -220, 0, -0.2, 45);
      api.stepFrames(1);
      const score = Math.floor(api.getState().score);
      api.stepFrames(100);
      return score;
    });
    const saved = await page.evaluate(() => ({ state: window.__CLIFFWING_TEST__.getState(), stored: Number(localStorage.getItem('cliffwing_best')) }));
    assert.equal(saved.state.mode, 'ledge', paths[i]);
    assert.equal(saved.state.score, 0, paths[i]);
    assert.equal(saved.state.bestScore, score, paths[i]);
    assert.equal(saved.stored, score, paths[i]);
  }
  const best = await page.evaluate(() => window.__CLIFFWING_TEST__.getState().bestScore);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__CLIFFWING_TEST__, { polling: 50 });
  assert.equal(await page.evaluate(() => window.__CLIFFWING_TEST__.getState().bestScore), best, 'record must survive reload');
}

async function waitForAudio(page, state, hidden) {
  try {
    await page.waitForFunction((state, hidden) => document.hidden === hidden && window.__browserTest.audio?.state === state,
      { polling: 50, timeout: 5000 }, state, hidden);
  } catch {
    const actual = await page.evaluate(() => ({ hidden: document.hidden, audio: window.__browserTest.audio?.state }));
    throw new Error(`Expected audio ${state}, hidden=${hidden}; got ${JSON.stringify(actual)}`);
  }
}

async function pumpFrames(page, count) {
  // Yield between frames so the compositor can consume each submitted image.
  for (let i = 0; i < count; i++) await page.evaluate(() => window.__browserTest.frame());
}

async function clickButton(page, selector) {
  // These fixed, visible controls need no scrolling/IntersectionObserver callback
  // (which can stall along with native rAF on an inactive Wayland desktop).
  const point = await page.$eval(selector, el => {
    const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(point.x, point.y);
}
