#!/usr/bin/env node
// browser.sh supplies the built demo directory. For a standalone run, serve
// docs/ or pass the demo base URL. All faults and counters live in the browser.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8765/assets/wasm-demos/');
const selected = process.argv[3];
const screenshots = process.env.WASM_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });
const demos = { fireworks: 'fireworks', interference: 'interference', plazma: 'plasma', 'random-noise': 'demo' };
const scenarios = ['cache', 'before-load', 'before-dom', 'slow', 'wasm-404', 'wasm-abort',
  'js-404', 'js-abort', 'loader-404', 'invalid-wasm', 'timeout', 'aspect-ratio',
  'visibility', 'hidden-load', 'hidden-cancel',
  'motion-initial', 'motion-loading', 'motion-change', 'motion-wasm-404'];
assert(!selected || scenarios.includes(selected) || selected === 'visibility-baseline', `unknown scenario: ${selected}`);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  headless: process.env.CLIFFWING_HEADED !== '1', args: ['--disable-audio-output'],
  defaultViewport: { width: 900, height: 650 }, protocolTimeout: 20000
});

// Count actual UI/runtime entries and outstanding display callbacks, rather
// than accepting a ready label or a non-null canvas as evidence of rendering.
function instrument(scenario) {
  const pending = new Map();
  const timers = new Map();
  const probe = window.wasmProbe = {
    setups: 0, runtimes: 0, inits: 0, setupStates: [], loaded: false,
    maxDisplayLoops: 0, unhandled: [],
    work: { displaySteps: 0, simulationSteps: 0, displayMs: 0, simulationMs: 0 },
    loops: () => ({
      display: [...pending.values()].filter(fn => fn.name === 'renderFrame').length,
      simulation: [...pending.values(), ...timers.values()].filter(fn => fn === window.MainLoop?.runner).length
    })
  };
  addEventListener('load', () => { probe.loaded = true; });
  addEventListener('unhandledrejection', event => { probe.unhandled.push(String(event.reason)); });
  const raf = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = fn => {
    const id = raf(time => {
      pending.delete(id);
      if (fn.name !== 'renderFrame') return fn(time);
      probe.work.displaySteps++;
      const start = performance.now();
      try { return fn(time); } finally { probe.work.displayMs += performance.now() - start; }
    });
    pending.set(id, fn);
    probe.maxDisplayLoops = Math.max(probe.maxDisplayLoops, probe.loops().display);
    return id;
  };
  window.cancelAnimationFrame = id => { pending.delete(id); cancel(id); };
  const timeout = window.setTimeout.bind(window);
  const clear = window.clearTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => {
    if (typeof fn !== 'function') return timeout(fn, ms, ...args);
    const id = timeout((...values) => { timers.delete(id); fn(...values); },
      scenario === 'timeout' && ms === 30000 ? 600 : ms, ...args);
    timers.set(id, fn);
    return id;
  };
  window.clearTimeout = id => { timers.delete(id); clear(id); };
  if (scenario === 'aspect-ratio') {
    const put = CanvasRenderingContext2D.prototype.putImageData;
    CanvasRenderingContext2D.prototype.putImageData = function(data, ...args) {
      const result = put.call(this, data, ...args);
      if (probe.capture && this.canvas.id === 'canvas') {
        probe.capture = false;
        const width = Module._getCanvasWidth(), height = Module._getCanvasHeight();
        const bytes = new Uint8Array(Module.HEAPU8.buffer, Module._getPixelBuffer(), width * height * 4);
        const pixels = this.getImageData(0, 0, width, height).data;
        // A newly allocated WASM frame can contain non-opaque alpha before the
        // next simulation tick. Canvas stores premultiplied colors; compare its
        // actual pixels with the same browser conversion, not raw RGBA bytes.
        const reference = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
        reference.putImageData(data, 0, 0);
        const expected = reference.getImageData(0, 0, width, height).data;
        probe.draw = { width, height, imageWidth: data.width, imageHeight: data.height,
          matchesWasm: data.data.length === bytes.length && data.data.every((byte, i) => byte === bytes[i]),
          matchesCanvas: pixels.every((byte, i) => byte === expected[i]) };
      }
      return result;
    };
  }
  Object.defineProperty(window, 'startWasmDemo', {
    configurable: true,
    set(start) {
      let first = true;
      Object.defineProperty(window, 'startWasmDemo', { configurable: true, writable: true,
        value(options) {
          const setup = options.setup;
          start({ ...options, setup() {
            probe.setups++;
            probe.setupStates.push(document.readyState);
            return setup();
          } });
          if (!first) return;
          first = false;
          const ready = Module.onRuntimeInitialized;
          Module.onRuntimeInitialized = () => {
            probe.runtimes++;
            const init = Module._initDemo;
            Module._initDemo = (...args) => { probe.inits++; return init(...args); };
            // Count actual simulation iterations, not a pending scheduler or a
            // C++ running flag. This also distinguishes a cancelled stale timer.
            const iterate = MainLoop.runIter;
            MainLoop.runIter = function(...args) {
              probe.work.simulationSteps++;
              const start = performance.now();
              try { return iterate.apply(this, args); }
              finally { probe.work.simulationMs += performance.now() - start; }
            };
            ready();
          };
        }
      });
    }
  });
  if (scenario === 'before-load') {
    document.addEventListener('DOMContentLoaded', () => {
      const img = document.createElement('img');
      img.src = new URL('hold-load.svg', location.href);
      document.body.append(img);
    });
  }
}

async function ready(page) {
  // Fault cases call ready only after Retry. A second load error is terminal.
  await page.waitForFunction(() => ['ready', 'error'].includes(document.getElementById('loadStatus')?.dataset.state),
    { timeout: 15000, polling: 50 });
  const state = await page.evaluate(() => ({
    status: document.getElementById('loadStatus').dataset.state, message: document.getElementById('loadMessage').textContent,
    setups: wasmProbe.setups, runtimes: wasmProbe.runtimes,
    states: wasmProbe.setupStates, hidden: document.getElementById('loadStatus').hidden
  }));
  assert.equal(state.status, 'ready', state.message);
  assert.equal(state.setups, 1, 'bind the UI exactly once');
  assert.equal(state.runtimes, 1, 'initialize the real runtime exactly once');
  assert(!state.states.includes('loading'), 'bind the UI only after DOMContentLoaded');
  assert(state.hidden, 'remove loading message after successful setup');
}

function canvasFingerprint() {
  const canvas = document.getElementById('canvas');
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  let lit = 0, hash = 2166136261;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] || data[i + 1] || data[i + 2]) lit++;
    hash = Math.imul(hash ^ data[i] ^ (data[i + 1] << 8) ^ (data[i + 2] << 16), 16777619);
  }
  return { lit, hash: hash >>> 0, width: canvas.width, height: canvas.height };
}

async function playing(page, demo, exercise = true) {
  // Two demos deliberately require Start; fireworks and interference auto-start.
  if (['plazma', 'random-noise'].includes(demo)) await page.click('#startBtn');
  await page.waitForFunction(() => isRunning, { timeout: 10000 });
  let first;
  for (let i = 0; i < 100; i++) {
    first = await page.evaluate(canvasFingerprint);
    if (first.lit > 100) break;
    await delay(100);
  }
  assert(first.lit > 100, 'canvas must show RGB pixels from the WASM simulation');
  if (exercise) {
    const initial = await page.evaluate(() => wasmProbe.inits);
    // Both UI clicks and direct repeated calls must be harmless, including a
    // delayed rendering restart queued by a resolution change.
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => {
        document.getElementById('startBtn').click();
        startDemo(); startDemo(); startRenderingLoop(); startRenderingLoop();
      });
      if (['fireworks', 'interference'].includes(demo)) {
        await page.evaluate(() => { document.getElementById('pauseBtn').click(); pauseDemo(); pauseDemo(); });
        assert(await page.evaluate(() => isPaused), 'Pause must change state');
        await page.evaluate(() => { document.getElementById('startBtn').click(); resumeDemo(); resumeDemo(); });
        assert.equal(await page.evaluate(() => isPaused), false, 'Resume must change state');
      } else {
        // These demos expose Stop/Start, not Pause/Resume.
        await page.evaluate(() => { document.getElementById('stopBtn').click(); stopDemo(); stopDemo(); });
        assert.equal(await page.evaluate(() => isRunning), false, 'Stop must stop the simulation');
        await page.evaluate(() => { document.getElementById('startBtn').click(); startDemo(); startDemo(); });
      }
      await delay(80);
    }
    const expected = initial + (['plazma', 'random-noise'].includes(demo) ? 3 : 0);
    assert.equal(await page.evaluate(() => wasmProbe.inits), expected, 'no duplicate C++ loop startup');
    // A repeated loader request cannot bind another UI or replace the Module.
    await page.evaluate(() => startWasmDemo({ setup() { throw new Error('duplicate setup'); } }));
    await ready(page);
  }
  let last;
  for (let i = 0; i < 40; i++) {
    await delay(75);
    last = await page.evaluate(canvasFingerprint);
    if (last.lit > 100 && last.hash !== first.hash) break;
  }
  assert(last.lit > 100 && last.hash !== first.hash, 'canvas must contain changing RGB pixels');
  const loops = await page.evaluate(() => ({ ...wasmProbe.loops(), max: wasmProbe.maxDisplayLoops,
    usesRaf: MainLoop.timingMode === 1, unhandled: wasmProbe.unhandled }));
  assert.equal(loops.max, 1, 'at most one JS display loop throughout the test');
  assert.equal(loops.display, 1, 'exactly one active display loop');
  assert.equal(loops.simulation, 1, 'exactly one active Emscripten simulation loop (timer or rAF)');
  assert.deepEqual(loops.unhandled, [], 'no unhandled promise rejections');
  return { ...last, loops };
}

async function aspectRatios(page) {
  const buttons = ['aspect4_3Btn', 'aspect16_10Btn', 'aspect10_16Btn'];
  let dimensions = [[512, 384], [512, 320], [256, 410]];
  const doubleDimensions = [[1024, 768], [1024, 640], [512, 819]];
  const measurements = [];
  async function check(index, sizes = dimensions) {
    const [width, height] = sizes[index];
    await page.evaluate(() => { wasmProbe.draw = null; wasmProbe.capture = true; });
    await page.waitForFunction(() => wasmProbe.draw, { timeout: 5000 });
    const state = await page.evaluate(ids => ({
      index: currentAspectRatio, wasmIndex: Module._getAspectRatio(),
      canvas: [canvas.width, canvas.height], image: [imageData.width, imageData.height],
      headline: document.getElementById('resolutionHeadline').textContent,
      active: ids.map(id => document.getElementById(id).classList.contains('active')),
      draw: wasmProbe.draw
    }), buttons);
    assert.deepEqual(state, { index, wasmIndex: index, canvas: [width, height], image: [width, height],
      headline: `Resolution: ${width}x${height}`, active: buttons.map((_, i) => i === index),
      draw: { width, height, imageWidth: width, imageHeight: height, matchesWasm: true, matchesCanvas: true } });
    measurements.push({ index, width, height });
  }
  assert.deepEqual(await page.evaluate(() => ({ set: typeof Module._setAspectRatio,
    change: typeof Module._changeAspectRatio })), { set: 'function', change: 'undefined' });
  for (const index of [2, 0, 1, 0, 2, 1]) {
    await page.evaluate(id => document.getElementById(id).click(), buttons[index]);
    await check(index);
  }
  await page.evaluate(() => document.getElementById('doubleResolutionBtn').click());
  for (const index of [2, 0, 1, 2]) {
    await page.evaluate(id => document.getElementById(id).click(), buttons[index]);
    await check(index, doubleDimensions);
  }
  await page.evaluate(() => document.getElementById('halfResolutionBtn').click());
  // The existing WASM scale API truncates 819 / 2 to 409. It is the source
  // of truth even though its initial portrait preset rounds up to 410.
  dimensions = [[512, 384], [512, 320], [256, 409]];
  await check(2);
  await page.evaluate(() => pauseDemo());
  for (const index of [0, 2, 1]) {
    await page.evaluate(id => document.getElementById(id).click(), buttons[index]);
    await check(index);
    assert(await page.evaluate(() => isPaused), 'format changes preserve Pause');
  }
  await page.evaluate(() => resumeDemo());
  // Use the browser Fullscreen API and actual resize events, not synthetic events.
  await page.evaluate(() => document.documentElement.requestFullscreen());
  assert(await page.evaluate(() => !!document.fullscreenElement));
  for (const [width, height, index] of [[640, 1024, 2], [1000, 750, 0], [1200, 750, 1]]) {
    await page.setViewport({ width, height });
    await page.waitForFunction(expected => currentAspectRatio === expected, {}, index);
    await check(index);
  }
  await page.evaluate(() => document.exitFullscreen());
  await page.setViewport({ width: 900, height: 650 });
  await page.waitForFunction(() => currentAspectRatio === 0);
  await check(0);
  // A real stop/start must reapply the chosen ratio after initDemo runs.
  await page.evaluate(() => { stopDemo(); changeAspectRatio(2); startDemo(); startDemo(); });
  await check(2);
  await playing(page, 'interference', false);
  return measurements;
}

async function visibility(page, demo, baseline = false) {
  const other = await page.browserContext().newPage();
  const measurements = [];
  async function foreground(visible) {
    await (visible ? page : other).bringToFront();
    await page.waitForFunction(expected => document.hidden !== expected, { polling: 50 }, visible);
    await delay(250); // Allow a stale Emscripten timer to drain after pause().
  }
  async function measure(label, expected) {
    const before = await page.evaluate(() => ({ ...wasmProbe.work }));
    const started = performance.now();
    await delay(700);
    const after = await page.evaluate(() => ({ ...wasmProbe.work, loops: wasmProbe.loops(), hidden: document.hidden,
      timing: [MainLoop.timingMode, MainLoop.timingValue] }));
    const sample = { label, durationMs: Math.round(performance.now() - started), hidden: after.hidden,
      loops: after.loops, timing: after.timing };
    for (const key of Object.keys(before)) sample[key] = Math.round((after[key] - before[key]) * 1000) / 1000;
    measurements.push(sample);
    if (expected === 'active') {
      assert(sample.displaySteps > 0 && sample.simulationSteps > 0, `${label}: both real loops must advance`);
      assert.deepEqual(sample.loops, { display: 1, simulation: 1 });
    } else if (expected === 'hidden' || expected === 'stopped') {
      assert.equal(sample.displaySteps, 0, `${label}: no display work`);
      assert.equal(sample.simulationSteps, 0, `${label}: no simulation work`);
      assert.deepEqual(sample.loops, { display: 0, simulation: 0 });
    }
    return sample;
  }
  try {
    await foreground(true);
    await measure('active-before', 'active');
    await foreground(false);
    await measure('hidden', baseline ? undefined : 'hidden');
    await foreground(true);
    const active = await measure('active-after', 'active');
    assert.deepEqual(active.timing, measurements[0].timing, 'preserve Emscripten speed/timing mode');
    if (baseline) return measurements;
    for (let cycle = 0; cycle < 3; cycle++) {
      await foreground(false);
      await measure(`hidden-${cycle}`, 'hidden');
      await foreground(true);
      await measure(`visible-${cycle}`, 'active');
    }
    const pauses = ['fireworks', 'interference'].includes(demo);
    // Explicit controls while hidden override automatic resume.
    await foreground(false);
    await page.evaluate(pauses => pauses ? pauseDemo() : stopDemo(), pauses);
    await measure('manual-hidden', 'hidden');
    await foreground(true);
    assert(await page.evaluate(pauses => pauses ? isPaused : !isRunning, pauses), 'manual Pause/Stop must survive return');
    const manual = await measure('manual-visible', pauses ? undefined : 'stopped');
    assert.equal(manual.simulationSteps, 0, 'manual Pause/Stop must not resume the simulation');
    await foreground(false);
    await foreground(true);
    assert(await page.evaluate(pauses => pauses ? isPaused : !isRunning, pauses));
    await page.evaluate(() => document.getElementById('startBtn').click());
    await measure('manual-start', 'active');
    // Stop/start while hidden can install a new Emscripten loop; suspend that
    // generation too, then resume it once. Fireworks exposes Pause/Resume only.
    await foreground(false);
    await page.evaluate(() => {
      if (typeof stopDemo === 'function') { stopDemo(); startDemo(); startDemo(); }
      else { pauseDemo(); resumeDemo(); resumeDemo(); }
      startRenderingLoop(); startRenderingLoop();
    });
    await delay(250);
    await measure('restart-hidden', 'hidden');
    await foreground(true);
    await measure('restart-visible', 'active');
    await playing(page, demo, false);
    return measurements;
  } finally { await other.close(); }
}

async function reducedMotion(page, demo, scenario) {
  const automatic = ['fireworks', 'interference'].includes(demo);
  const measurements = [];
  let readyViews = 0;
  const preference = value => page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: value ? 'reduce' : 'no-preference' }]);
  async function sample(label, active = false) {
    await delay(250); // Let an invalidated Emscripten timer drain once.
    const before = await page.evaluate(() => ({ ...wasmProbe.work }));
    await delay(400);
    const after = await page.evaluate(() => ({ ...wasmProbe.work, loops: wasmProbe.loops() }));
    const result = { label, display: after.displaySteps - before.displaySteps,
      simulation: after.simulationSteps - before.simulationSteps, loops: after.loops };
    if (active) {
      assert(result.display > 0 && result.simulation > 0, `${label}: both real loops advance`);
      assert.deepEqual(result.loops, { display: 1, simulation: 1 });
    } else {
      assert.deepEqual([result.display, result.simulation], [0, 0], `${label}: no automatic work`);
      assert.deepEqual(result.loops, { display: 0, simulation: 0 });
    }
    measurements.push(result);
  }
  async function startFromReady(touch = false) {
    assert(await page.$eval('#motionStatus', el => !el.hidden));
    assert.match(await page.$eval('#motionMessage', el => el.textContent), /Start/);
    assert(await page.$eval('#motionStartBtn', el => {
      const r = el.getBoundingClientRect();
      return !el.disabled && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#motionStartBtn');
    }), 'direct Start remains visible above the canvas/menu');
    if (screenshots) await page.screenshot({ path: resolve(screenshots, `${demo}-${scenario}-ready-${++readyViews}.png`) });
    if (touch) await page.tap('#motionStartBtn');
    else { await page.focus('#motionStartBtn'); await page.keyboard.press('Enter'); }
    await page.waitForFunction(() => document.getElementById('motionStatus').hidden);
    await playing(page, demo, false);
  }
  if (scenario === 'motion-change') {
    await playing(page, demo, false);
    await preference(true);
    await sample('preference-on-during-play', !automatic);
    if (!automatic) await page.evaluate(() => stopDemo());
    else assert(await page.evaluate(() => isPaused), 'automatic play is paused by the preference');
  } else {
    assert.equal(await page.evaluate(() => wasmProbe.inits), 0, 'runtime ready without starting the effect');
    await sample('ready-without-start');
  }
  for (let cycle = 0; cycle < 2; cycle++) {
    await preference(false); await sample(`off-keeps-stop-${cycle}`);
    await preference(true); await sample(`on-keeps-stop-${cycle}`);
  }
  const other = await page.browserContext().newPage();
  try {
    await other.bringToFront();
    await page.waitForFunction(() => document.hidden, { polling: 50 });
    await sample('hidden-before-start');
    await page.bringToFront();
    await page.waitForFunction(() => !document.hidden, { polling: 50 });
    await sample('visible-before-start');
    await startFromReady();
    await sample('explicit-start-with-reduced-motion', true);
    await other.bringToFront();
    await page.waitForFunction(() => document.hidden, { polling: 50 });
    await sample('manual-play-hidden');
    await page.bringToFront();
    await page.waitForFunction(() => !document.hidden, { polling: 50 });
    await sample('manual-play-visible', true);
    // Preference changes never create another loop or revoke an explicit Start.
    for (let cycle = 0; cycle < 2; cycle++) {
      await preference(false); await preference(true);
      await sample(`explicit-play-toggle-${cycle}`, true);
    }
    await page.evaluate(automatic => automatic ? pauseDemo() : stopDemo(), automatic);
    await sample('explicit-pause-or-stop');
    await preference(false); await preference(true);
    await other.bringToFront(); await page.bringToFront();
    await sample('pause-survives-preference-and-visibility');
    await startFromReady(scenario === 'motion-initial');
    await sample('explicit-resume', true);
    assert.equal(await page.evaluate(() => wasmProbe.maxDisplayLoops), 1);
    return measurements;
  } finally { await other.close(); }
}

try {
  for (const [demo, stem] of Object.entries(demos)) {
    for (const scenario of selected ? [selected] : scenarios) {
      if (scenario === 'aspect-ratio' && demo !== 'interference') continue;
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      const url = new URL(`${demo}/`, base).href;
      const errors = [], warnings = [], networkErrors = [];
      let fault = true, held, foregroundTab;
      const isFault = /404|abort|invalid|timeout/.test(scenario);
      let faultURL = new URL(scenario.startsWith('loader') ? '../loader.js' :
        scenario.startsWith('js-') ? `${stem}.js` : `${stem}.wasm`, url).href;
      page.on('pageerror', error => errors.push(`JavaScript: ${error.message}`));
      page.on('error', error => errors.push(`crash: ${error.message}`));
      page.on('console', message => {
        if (message.type() === 'warn') warnings.push(message.text());
        if (message.type() !== 'error') return;
        if (isFault && message.location().url === faultURL && message.text().startsWith('Failed to load resource:')) {
          networkErrors.push(message.text());
        } else errors.push(`console: ${message.text()}`);
      });
      try {
        await page.evaluateOnNewDocument(instrument, scenario);
        if (scenario === 'motion-initial' || scenario === 'motion-wasm-404') {
          await page.setViewport({ width: 390, height: 844, hasTouch: true });
          await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        }
        const cdp = await page.createCDPSession();
        await cdp.send('Network.enable');
        await cdp.send('Network.clearBrowserCache');
        let cachedWasm = false, wasmRequests = 0;
        const wasmIds = new Set();
        cdp.on('Network.requestWillBeSent', event => {
          if (event.request.url === new URL(`${stem}.wasm`, url).href) {
            wasmIds.add(event.requestId); wasmRequests++;
          }
        });
        cdp.on('Network.requestServedFromCache', event => {
          if (wasmIds.has(event.requestId)) cachedWasm = true;
        });
        cdp.on('Network.responseReceived', event => {
          if (wasmIds.has(event.requestId) && event.response.fromDiskCache) cachedWasm = true;
        });
        cdp.on('Network.responseReceivedExtraInfo', event => {
          if (wasmIds.has(event.requestId) && event.statusCode === 304) cachedWasm = true;
        });
        if (scenario !== 'cache') {
          await page.setRequestInterception(true);
          page.on('request', request => {
            (async () => {
              if (!fault) return request.continue();
              if (request.url() === new URL('hold-load.svg', url).href ||
                  request.url() === new URL('hold-dom.js', url).href) { held = request; return; }
              if (scenario === 'before-dom' && request.isNavigationRequest() && request.frame() === page.mainFrame()) {
                const html = await (await fetch(url)).text();
                return request.respond({ status: 200, contentType: 'text/html',
                  body: html.replace('</body>', '<script defer src="hold-dom.js"></script></body>') });
              }
              // Follow the page's actual loader version query for failure tests.
              if (scenario.startsWith('loader') && new URL(request.url()).origin === new URL(faultURL).origin &&
                  new URL(request.url()).pathname === new URL(faultURL).pathname) faultURL = request.url();
              if (request.url() !== faultURL) return request.continue();
              if (scenario === 'slow' || scenario === 'timeout' || scenario.startsWith('hidden-') || scenario === 'motion-loading') { held = request; return; }
              if (scenario.endsWith('-404')) return request.respond({ status: 404, contentType: 'text/plain', body: 'Missing test resource' });
              if (scenario.endsWith('-abort')) return request.abort('aborted');
              if (scenario === 'invalid-wasm') return request.respond({ status: 200, contentType: 'application/wasm', body: 'Not a WebAssembly binary' });
              return request.continue();
            })().catch(error => errors.push(`interception: ${error.message}`));
          });
        }
        // Keep navigation pending while a real defer script blocks DOM readiness.
        // Attach both handlers now so a navigation timeout cannot go unhandled.
        if (scenario.startsWith('hidden-')) {
          foregroundTab = await context.newPage();
          await foregroundTab.bringToFront();
          await page.waitForFunction(() => document.hidden, { polling: 50 });
        }
        const navigation = page.goto(url, { waitUntil: 'domcontentloaded' })
          .then(response => ({ response }), error => ({ error }));
        if (scenario === 'before-dom') {
          await page.waitForFunction(() => window.wasmProbe?.runtimes === 1);
          assert.deepEqual(await page.evaluate(() => ({ setups: wasmProbe.setups, loaded: wasmProbe.loaded })), { setups: 0, loaded: false });
          assert(held, 'defer script must be pending');
          await held.respond({ status: 200, contentType: 'text/javascript', body: '' });
        }
        const { response, error } = await navigation;
        if (error) throw error;
        assert.equal(response.status(), 200);
        if (scenario === 'motion-loading') {
          for (let i = 0; i < 100 && !held; i++) await delay(20);
          assert(held, 'hold actual WASM before runtime readiness');
          await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
          await page.waitForFunction(() => !document.getElementById('motionStatus').hidden);
          await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
          assert.equal(await page.evaluate(() => wasmProbe.runtimes), 0);
          await held.continue();
        }
        if (scenario.startsWith('hidden-')) {
          await page.waitForFunction(() => document.hidden && window.wasmProbe && wasmProbe.runtimes === 0, { polling: 50 });
          // Wait for the intercepted binary, rather than assuming DOM readiness
          // means the asynchronous script has already requested it.
          for (let i = 0; i < 100 && !held; i++) await delay(20);
          assert(held, 'cold WASM request must be held in a genuinely hidden tab');
          if (scenario === 'hidden-cancel') {
            await page.evaluate(() => typeof pauseDemo === 'function' ? pauseDemo() : stopDemo());
          }
          await held.continue();
          await ready(page);
          await delay(800);
          assert.deepEqual(await page.evaluate(() => ({ hidden: document.hidden, loops: wasmProbe.loops(),
            display: wasmProbe.work.displaySteps, simulation: wasmProbe.work.simulationSteps })),
          { hidden: true, loops: { display: 0, simulation: 0 }, display: 0, simulation: 0 });
          await page.bringToFront();
          await page.waitForFunction(() => !document.hidden, { polling: 50 });
          await delay(150);
          const shouldStart = scenario !== 'hidden-cancel' && ['fireworks', 'interference'].includes(demo);
          assert.equal(await page.evaluate(() => isRunning), shouldStart, 'respect auto-start policy and explicit Pause/Stop during loading');
          if (scenario === 'hidden-cancel' && ['fireworks', 'interference'].includes(demo)) {
            await page.evaluate(() => document.getElementById('startBtn').click());
          }
          await foregroundTab.close();
        }
        if (scenario === 'slow') {
          await delay(650);
          assert(held, 'WASM request must be pending');
          assert.deepEqual(await page.evaluate(() => ({ setups: wasmProbe.setups, runtimes: wasmProbe.runtimes,
            disabled: document.getElementById('startBtn').disabled, state: document.getElementById('loadStatus').dataset.state })),
          { setups: 0, runtimes: 0, disabled: true, state: 'loading' });
          await held.continue();
        }
        if (isFault) {
          await page.waitForFunction(() => document.getElementById('loadStatus')?.dataset.state === 'error', { timeout: 10000 });
          assert.deepEqual(await page.evaluate(() => ({ setups: wasmProbe.setups, runtimes: wasmProbe.runtimes,
            retry: !document.getElementById('retryBtn').hidden,
            useful: /retry/i.test(document.getElementById('loadMessage').textContent), unhandled: wasmProbe.unhandled })),
          { setups: 0, runtimes: 0, retry: true, useful: true, unhandled: [] });
          if (scenario === 'motion-wasm-404') assert(await page.$eval('#motionStatus', el => el.hidden), 'ready overlay cannot cover load error/Retry');
          if (screenshots && scenario === 'wasm-404') await page.screenshot({ path: resolve(screenshots, `${demo}-error.png`) });
          fault = false;
          if (held && !held.isInterceptResolutionHandled()) await held.abort();
          await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.click('#retryBtn')]);
        }
        await ready(page);
        const motion = scenario.startsWith('motion-') ? await reducedMotion(page, demo, scenario) : undefined;
        const pixels = await playing(page, demo);
        const geometry = scenario === 'aspect-ratio' ? await aspectRatios(page) : undefined;
        const activity = scenario.startsWith('visibility') ? await visibility(page, demo, scenario === 'visibility-baseline') : undefined;
        if (scenario === 'before-load') {
          assert.equal(await page.evaluate(() => wasmProbe.loaded), false, 'real pixels and controls before window.load');
          assert(held, 'load-blocking image must be pending');
          await held.respond({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>' });
          await page.waitForFunction(() => wasmProbe.loaded);
          await ready(page);
        }
        if (scenario === 'cache') {
          assert.equal(wasmRequests, 1, 'one WASM fetch on a cold navigation');
          assert.equal(cachedWasm, false, 'cold run must not use a cached WASM body');
          if (screenshots) await page.screenshot({ path: resolve(screenshots, `${demo}.png`) });
          await page.goto('about:blank');
          cachedWasm = false;
          await page.goto(url, { waitUntil: 'domcontentloaded' });
          await ready(page);
          await playing(page, demo);
          assert.equal(wasmRequests, 2, 'one WASM fetch per navigation');
          assert(cachedWasm, 'warm run must actually reuse cached WASM (memory/disk or HTTP 304)');
        }
        assert.deepEqual(errors, [], 'no unexpected console, JavaScript or browser errors');
        assert(!warnings.some(message => /WASM function|Error calling WASM/.test(message)), 'no missing or failing WASM exports');
        console.log(JSON.stringify({ result: 'PASS', demo, scenario, url, pixels, geometry, activity, motion, cachedWasm, networkErrors, warnings }));
      } catch (error) {
        process.exitCode = 1;
        console.error(JSON.stringify({ result: 'FAIL', demo, scenario, url, message: error.message, errors, warnings }));
        if (screenshots) await page.screenshot({ path: resolve(screenshots, `${demo}-${scenario}-failed.png`) })
          .catch(err => console.error(`Screenshot failed for ${demo}/${scenario}: ${err.message}`));
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
