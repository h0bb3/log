#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const target = new URL(process.argv[2] || 'http://127.0.0.1:8765/wingsuit/');
target.searchParams.set('backend', 'webgl2');
const screenshots = process.env.CLIFFWING_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });
const errors = [];
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  headless: true, args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--disable-audio-output',
    '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 45000 });
try {
  const page = await browser.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  page.on('error', e => errors.push(e.message));
  await page.evaluateOnNewDocument(() => {
    // Physics is advanced only through the game's test hook. Keep real rendering available.
    let cb;
    window.requestAnimationFrame = f => { cb = f; return 1; };
    window.__courseFrame = () => cb?.(performance.now());
    window.__boardText = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, ...rest) {
      if (this.canvas.width === 640 && this.canvas.height === 360) window.__boardText.push(String(text));
      return fillText.call(this, text, ...rest);
    };
  });
  const response = await page.goto(target.href, { waitUntil: 'networkidle0' });
  assert.equal(response.status(), 200);
  await page.waitForFunction(() => window.__CLIFFWING_TEST__, { polling: 50 });
  const crossings = await page.evaluate(() => {
    const api = window.__CLIFFWING_TEST__;
    const attempt = (index, radial, startSide = 8, yawOffset = 0, frames = 30) => {
      api.reset();
      const r = api.getRings()[index], [nx, , nz] = r.normal;
      api.teleportFlight(r.x + nx * startSide + nz * radial, r.y + 2,
        r.z + nz * startSide - nx * radial, r.yaw + yawOffset, -0.2, 45, 0.58, 0);
      api.stepFrames(frames, { turn: 0, spreadTarget: 0.58 }, 1 / 72);
      return { ring: api.getRings()[index], state: api.getState(), notice: document.getElementById('callSub').textContent };
    };
    const first = api.getRings()[0];
    const tiltedIndex = api.getRings().reduce((best, r, i, all) => Math.abs(r.yaw) > Math.abs(all[best].yaw) ? i : best, 0);
    const tilted = api.getRings()[tiltedIndex];
    const results = {
      beforePlane: attempt(0, 0, 8, 0, 1),
      centre: attempt(0, 0),
      insideEdge: attempt(0, first.radius - 0.5),
      outsideEdge: attempt(0, first.radius + 0.5),
      oldExtraMargin: attempt(0, first.radius + 2),
      reverse: attempt(0, 0, -8, Math.PI),
      parallel: attempt(0, -8, 8, -Math.PI / 2, 20),
      tiltedCentre: attempt(tiltedIndex, 0),
      tiltedOutside: attempt(tiltedIndex, tilted.radius + 1),
      tiltedYaw: tilted.yaw
    };
    // Both endpoints lie outside the aperture's surrounding sphere: the swept plane still catches it.
    results.fastCrossing = attempt(0, 0, 25, 0, 0);
    const r = api.getRings()[0], [nx, , nz] = r.normal;
    api.teleportFlight(r.x + nx * 25, r.y + 6, r.z + nz * 25, r.yaw, -0.2, 300, 0.58, 0);
    api.stepFrames(1, { turn: 0, spreadTarget: 0.58 }, 0.2);
    results.fastCrossing = { state: api.getState(), ring: api.getRings()[0] };

    attempt(0, 0);
    const comboBefore = api.getState().combo, next = api.getRings()[1];
    api.teleportFlight(next.x + Math.sin(next.yaw) * 8 + Math.cos(next.yaw) * (next.radius + 2), next.y + 2,
      next.z + Math.cos(next.yaw) * 8 - Math.sin(next.yaw) * (next.radius + 2), next.yaw, -0.2, 45);
    api.stepFrames(30, { turn: 0, spreadTarget: 0.58 }, 1 / 72);
    results.miss = { before: comboBefore, after: api.getState(), ring: api.getRings()[1],
      notice: document.getElementById('callTitle').textContent };
    const saved = api.getState();
    // Neither a cleared nor a missed ring can be scored by crossing it again.
    for (const ring of api.getRings().slice(0, 2)) {
      api.teleportFlight(ring.x + Math.sin(ring.yaw) * 8, ring.y + 2, ring.z + Math.cos(ring.yaw) * 8,
        ring.yaw, -0.2, 45);
      api.stepFrames(30, { turn: 0, spreadTarget: 0.58 }, 1 / 72);
    }
    results.repeat = { before: saved, after: api.getState() };
    return results;
  });
  for (const name of ['beforePlane', 'outsideEdge', 'oldExtraMargin', 'reverse', 'parallel', 'tiltedOutside']) {
    assert.equal(crossings[name].ring.cleared, false, `${name} must not score`);
  }
  for (const name of ['centre', 'insideEdge', 'tiltedCentre', 'fastCrossing']) {
    assert.equal(crossings[name].ring.cleared, true, `${name} must score`);
  }
  assert.ok(Math.abs(crossings.tiltedYaw) > 0.15, 'test an appreciably rotated ring');
  assert.ok(crossings.centre.state.score > crossings.insideEdge.state.score + 400, 'centre bonus');
  assert.match(crossings.centre.notice, /CENTRE BONUS/);
  assert.ok(crossings.miss.before > 1);
  assert.equal(crossings.miss.after.combo, 1);
  assert.equal(crossings.miss.after.ringsMissed, 1);
  assert.equal(crossings.miss.ring.missed, true);
  assert.match(crossings.miss.notice, /MISSED/);
  assert.equal(crossings.repeat.after.ringsCleared, crossings.repeat.before.ringsCleared);
  assert.equal(crossings.repeat.after.ringsMissed, crossings.repeat.before.ringsMissed);
  console.log(JSON.stringify({ result: 'PASS', scenario: 'ring-planes', tiltedYaw: crossings.tiltedYaw,
    centreScore: crossings.centre.state.score, edgeScore: crossings.insideEdge.state.score }));

  const finish = await page.evaluate(() => {
    const api = window.__CLIFFWING_TEST__;
    const run = (offset, dt) => {
      api.reset();
      const gate = api.getFinish();
      api.teleportFlight(gate.x + offset, gate.y + 2, gate.z + 8, 0, -0.2, 45, 0.58, 0);
      let before;
      while (api.getState().mode === 'flying') {
        before = api.getState(); api.stepFrames(1, { turn: 0, spreadTarget: 0.58 }, dt);
        if (api.getState().raceTime > 5) throw Error('finish did not stop the flight');
      }
      const ended = api.getState();
      const fraction = (before.rig.z - gate.z) / (before.rig.z - ended.rig.z);
      const expectedTime = before.raceTime + dt * fraction;
      api.stepFrames(200);
      const returned = api.getState();
      api.stepFrames(300);
      return { ended, returned, later: api.getState(), expectedTime, gate };
    };
    return { centre: run(0, 1 / 72), edge: run(api.getFinish().radius + 2, 1 / 60) };
  });
  for (const [name, result] of Object.entries(finish)) {
    assert.equal(result.ended.mode, 'resetting');
    assert.equal(result.ended.lastRun.outcome, name === 'centre' ? 'finished' : 'missed-finish');
    assert.ok(Math.abs(result.ended.lastRun.time - result.expectedTime) < 1e-8, 'interpolated finish time');
    assert.equal(result.returned.mode, 'ledge');
    assert.equal(result.returned.raceTime, 0);
    assert.deepEqual(result.returned.lastRun, result.ended.lastRun, 'reset preserves the complete result');
    assert.deepEqual(result.later.lastRun, result.ended.lastRun, 'result must outlive the reset fade');
    assert.equal(result.gate.z, -2200);
  }
  console.log(JSON.stringify({ result: 'PASS', scenario: 'finish-and-retained-results',
    finishTime: finish.centre.ended.lastRun.time, missedFinish: finish.edge.ended.lastRun.outcome }));

  // A full course using controlled approaches exercises every ring, the finish and the actual VR board.
  const course = await page.evaluate(() => {
    const api = window.__CLIFFWING_TEST__;
    api.reset(); api.jump();
    const rings = api.getRings();
    for (const r of rings) {
      api.teleportFlight(r.x + Math.sin(r.yaw) * 8, r.y + 2, r.z + Math.cos(r.yaw) * 8, r.yaw, -0.2, 45);
      api.stepFrames(30, { turn: 0, spreadTarget: 0.58 }, 1 / 72);
    }
    const gate = api.getFinish();
    api.teleportFlight(gate.x, gate.y + 2, gate.z + 8, 0, -0.2, 45);
    api.stepFrames(200);
    const result = api.getState();
    window.__boardText.length = 0;
    const image = api.benchmarkWebGL2Stereo(1408, 1472, 2, true, 'ledge');
    return { result, after: api.getState(), ringCount: api.getRings().length, image,
      boardText: window.__boardText, storedBest: Number(localStorage.getItem('cliffwing_best')) };
  });
  assert.equal(course.result.lastRun.outcome, 'finished');
  assert.equal(course.result.lastRun.rings, 10);
  assert.equal(course.result.lastRun.missed, 0);
  assert.equal(course.ringCount, 10, 'course must remain finite');
  assert.deepEqual(course.after.lastRun, course.result.lastRun, 'ledge benchmark preserves the latest result');
  assert.ok(course.storedBest >= course.result.lastRun.score);
  assert.equal(course.image.ok, true);
  for (const text of ['FINISH · WELL FLOWN!', 'SCORE', 'TOP KM/H', 'RINGS · 0 MISSED', '10/10', 'DISTANCE', 'TIME', 'RECORD',
    course.result.lastRun.score.toLocaleString(), String(course.result.lastRun.topSpeedKmh), `${course.result.lastRun.distance} m`]) {
    assert.ok(course.boardText.includes(text), `VR board must draw ${text}`);
  }
  if (screenshots) {
    await writeFile(join(screenshots, 'vr-ledge.jpg'), Buffer.from(course.image.dataUrl.split(',')[1], 'base64'));
    await page.evaluate(() => window.__courseFrame());
    await page.screenshot({ path: join(screenshots, 'desktop-results.png') });
  }
  delete course.image.dataUrl;
  console.log(JSON.stringify({ result: 'PASS', scenario: 'full-course-and-vr-board', run: course.result.lastRun, stereo: course.image }));

  // Reach the finish from the launch cliff using flight controls alone. This is a safe
  // glide route, then a late dive/flare through two rings; it is not a perfect-score pilot.
  const continuous = await page.evaluate(() => {
    const api = window.__CLIFFWING_TEST__;
    api.reset(); api.jump();
    for (let frame = 0; frame < 7200 && api.getState().mode === 'flying'; frame++) {
      const s = api.getState(), rings = api.getRings();
      const target = rings.find(r => !r.cleared && !r.missed) || api.getFinish();
      const yaw = Math.atan2(s.rig.x - target.x, s.rig.z - target.z);
      const error = Math.atan2(Math.sin(yaw - s.rig.yaw), Math.cos(yaw - s.rig.yaw));
      const spreadTarget = s.rig.z > -1700 || s.rig.y < rings[8].y + 18 || s.rig.z < rings[8].z ? 1 : 0;
      api.stepFrames(1, { turn: Math.max(-1, Math.min(1, -error * 2)), spreadTarget }, 1 / 72);
    }
    const result = api.getState();
    api.stepFrames(200);
    const image = api.benchmarkWebGL2Stereo(1408, 1472, 2, true, 'ledge');
    return { result, image };
  });
  assert.equal(continuous.result.lastRun?.outcome, 'finished', 'finish must be reachable without teleportation');
  assert.ok(continuous.result.lastRun.distance > 2200);
  assert.ok(continuous.result.lastRun.time > 30 && continuous.result.lastRun.time < 100);
  assert.equal(continuous.image.ok, true);
  if (screenshots) await writeFile(join(screenshots, 'vr-continuous-flight.jpg'),
    Buffer.from(continuous.image.dataUrl.split(',')[1], 'base64'));
  console.log(JSON.stringify({ result: 'PASS', scenario: 'continuous-flight', run: continuous.result.lastRun }));

  const crash = await page.evaluate(() => {
    const api = window.__CLIFFWING_TEST__;
    api.jump(); api.stepFrames(30);
    api.teleportFlight(0, api.terrainHeight(0, -220) + 0.1, -220, 0, -0.2, 45);
    api.stepFrames(1);
    const crashed = api.getState().lastRun;
    api.stepFrames(200); api.reset();
    const returned = api.getState().lastRun;
    api.jump(); api.stepFrames(1);
    return { crashed, returned, afterJump: api.getState().lastRun, comfort: api.verifyXRComfortInvariant() };
  });
  assert.equal(crash.crashed.outcome, 'crashed');
  assert.deepEqual(crash.returned, crash.crashed);
  assert.deepEqual(crash.afterJump, crash.crashed, 'starting a run must not erase the previous result');
  assert.equal(crash.comfort.ok, true);
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.deepEqual(errors, [], 'no console or page errors');
  console.log(JSON.stringify({ result: 'PASS', scenario: 'crash-restart-and-comfort', comfort: crash.comfort, errors }));
} catch (e) {
  process.exitCode = 1;
  console.error(JSON.stringify({ result: 'FAIL', message: e.stack, errors }));
} finally { await browser.close(); }
