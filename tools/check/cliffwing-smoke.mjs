#!/usr/bin/env node
// Start the docs server separately; an optional URL also supports the published game.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const target = process.argv[2] || 'http://127.0.0.1:8765/wingsuit/';
const headed = process.env.CLIFFWING_HEADED === '1';
const screenshots = process.env.CLIFFWING_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });

for (const backend of ['webgpu', 'webgl2']) {
  const url = new URL(target);
  if (backend === 'webgl2') url.searchParams.set('backend', 'webgl2');
  else url.searchParams.delete('backend');
  let browser;
  const errors = [], warnings = [];
  try {
    // Separate processes avoid ANGLE/Vulkan conflicts when switching rendering backends.
    browser = await puppeteer.launch({
      executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
      headless: !headed,
      args: [
        '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=gl',
        '--disable-audio-output',
        '--autoplay-policy=no-user-gesture-required',
        ...(headed ? ['--ozone-platform=wayland'] : []),
        ...(backend === 'webgpu' ? ['--enable-features=Vulkan',
          ...(headed ? [] : ['--disable-vulkan-surface'])] : [])
      ],
      defaultViewport: { width: 800, height: 600 },
      protocolTimeout: 45000
    });
    const page = await browser.newPage();
    let rejectError;
    const browserError = new Promise((_, reject) => { rejectError = reject; });
    const fail = message => {
      errors.push(message);
      rejectError(new Error(message));
    };
    page.on('console', message => {
      if (message.type() === 'error') fail(`console: ${message.text()}`);
      if (message.type() === 'warn') warnings.push(message.text());
    });
    page.on('pageerror', error => fail(`JavaScript: ${error.message}`));
    page.on('error', error => fail(`page crashed: ${error.message}`));

    const run = async () => {
      const response = await page.goto(url.href, { waitUntil: 'networkidle0', timeout: 30000 });
      assert.equal(response?.status(), 200, 'game URL must respond with HTTP 200');
      await page.waitForFunction(() => window.__CLIFFWING_TEST__, { timeout: 30000 });
      const checks = await page.evaluate(() => {
        const api = window.__CLIFFWING_TEST__;
        const comfort = api.verifyXRComfortInvariant();
        api.reset();
        api.jump();
        api.stepFrames(20);
        const launched = api.getState();

        // A controlled approach isolates ring detection from steering and course layout.
        // The crossing itself uses flight physics, without modifying the ring or score.
        const ring = api.getRings()[0];
        api.teleportFlight(ring.x, ring.y + 2, ring.z + 8, 0, -0.2, 45);
        api.stepFrames(30, { turn: 0, spreadTarget: 0.58 }, 1 / 72);
        const crossed = api.getState();
        const cleared = api.getRings()[0].cleared;
        api.reset();
        api.jump();
        api.teleportFlight(0, 440, -220, 0, -0.2, 50);
        return { backend: launched.backend, comfort, launchMode: launched.mode,
          flightMode: crossed.mode, ringsCleared: crossed.ringsCleared, cleared };
      });
      assert.equal(checks.backend, backend, `expected ${backend}; warnings: ${warnings.join('; ')}`);
      assert.equal(checks.comfort.ok, true, JSON.stringify(checks.comfort));
      assert.equal(checks.launchMode, 'flying', 'jump + stepFrames must enter flight');
      assert.equal(checks.flightMode, 'flying', 'ring crossing must stay in flight');
      assert.equal(checks.ringsCleared, 1, 'stepFrames must clear exactly one ring');
      assert.equal(checks.cleared, true, 'the first ring must be marked cleared');
      // Allow deferred GPU/console errors to arrive without depending on Wayland frame
      // callbacks, which can pause even for a visible page when the desktop is inactive.
      await new Promise(resolve => setTimeout(resolve, 250));
      if (screenshots) await page.screenshot({ path: resolve(screenshots, `${backend}.png`) });
      assert.deepEqual(errors, [], 'no console or page errors');
      return checks;
    };
    const checks = await Promise.race([run(), browserError]);
    console.log(JSON.stringify({ result: 'PASS', url: url.href, ...checks, errors, warnings }));
  } catch (error) {
    process.exitCode = 1;
    console.error(JSON.stringify({ result: 'FAIL', backend, url: url.href, message: error.message, errors, warnings }));
  } finally {
    if (browser) await browser.close();
  }
}
