#!/usr/bin/env node
// Compare the actual embedded ForestData implementations, without browser/GPU timing noise.
// Usage: node tools/check/cliffwing-forest.mjs [baseline-git-ref]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const path = 'docs/wingsuit/index.html';
const baseline = process.argv[2] || '903eede';
const beforeHTML = execFileSync('git', ['show', `${baseline}:${path}`], { cwd: root, encoding: 'utf8' });
const afterHTML = readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

function extract(html) {
  const terrain = html.slice(html.indexOf('const WATER_LEVEL ='), html.indexOf('// 2. PRE-BAKED'));
  const forest = html.slice(html.indexOf('class ForestData {'), html.indexOf('class RingCourseData {'));
  assert.ok(terrain.includes('function terrainHeight(') && forest.includes('update(camX, camZ)'));
  // Compile both in the same realm: vm contexts would distort Math/terrain timings.
  return new Function(`${terrain}\n${forest}\nreturn { ForestData, canyonCenterX };`)();
}

const before = extract(beforeHTML), after = extract(afterHTML);
const flightPath = Array.from({ length: 241 }, (_, i) => {
  const z = -7.2 - i * 25;
  return [before.canyonCenterX(z) + Math.sin(i * 0.17) * 52, z];
});
const pathCases = [
  ...flightPath, ...flightPath.toReversed(),
  [0, -7.2], [0, -7.2], [0, 0], [-0.001, -0.001],
  [111.999, 111.999], [112, 112], [-112, -112], [-112.001, -112.001],
  [100000, -100000], [-100000, 100000], [0, -7.2]
];
const oldForest = new before.ForestData(), newForest = new after.ForestData();
const tileBuffers = newForest.tiles.map(tile => tile.data);
const buildTile = newForest.buildTile;
let builds = 0, totalBuilds = 0, totalTrees = 0;
newForest.buildTile = function (...args) { builds++; return buildTile.apply(this, args); };
let prevTX, prevTZ;
for (const [x, z] of pathCases) {
  builds = 0;
  assert.equal(newForest.update(x, z), oldForest.update(x, z), `update result at ${x}, ${z}`);
  assert.equal(newForest.count, oldForest.count, `tree count at ${x}, ${z}`);
  assert.equal(newForest.version, oldForest.version, `upload version at ${x}, ${z}`);
  const bytes = oldForest.count * 8 * Float32Array.BYTES_PER_ELEMENT;
  assert.ok(Buffer.from(newForest.data.buffer, 0, bytes).equals(Buffer.from(oldForest.data.buffer, 0, bytes)),
    `tree attributes/order at ${x}, ${z}`);
  const tx = Math.floor(x / 112), tz = Math.floor(z / 112);
  const expectedBuilds = prevTX === undefined ? 81 :
    81 - Math.max(0, 9 - Math.abs(tx - prevTX)) * Math.max(0, 9 - Math.abs(tz - prevTZ));
  assert.equal(builds, expectedBuilds, `only entering tiles rebuilt at ${x}, ${z}`);
  assert.equal(newForest.tiles.length, 81);
  newForest.tiles.forEach((tile, i) => assert.equal(tile.data, tileBuffers[i], 'tile buffers stay allocated'));
  totalBuilds += builds;
  totalTrees += oldForest.count;
  prevTX = tx; prevTZ = tz;
}

// Single-axis crossings and cache wrapping. Constructor and
// initial 81-tile fill are outside the measured interval; update includes packing the GPU buffer.
const crossings = Array.from({ length: 160 }, (_, i) => [0, -56 - (i + 1) * 112]);
const samples = { before: [], after: [] };
for (let round = 0; round < 7; round++) {
  const forests = { before: new before.ForestData(), after: new after.ForestData() };
  for (const forest of Object.values(forests)) forest.update(0, -56);
  const order = round % 2 ? ['after', 'before'] : ['before', 'after'];
  for (const [x, z] of crossings) {
    for (const key of order) {
      const start = performance.now();
      forests[key].update(x, z);
      const ms = performance.now() - start;
      if (round >= 2) samples[key].push(ms);
    }
  }
}

function stats(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const round = n => +n.toFixed(3);
  return {
    samples: sorted.length,
    medianMs: round(sorted[Math.floor(sorted.length * 0.5)]),
    p95Ms: round(sorted[Math.floor(sorted.length * 0.95)]),
    maxMs: round(sorted.at(-1))
  };
}
const beforeStats = stats(samples.before), afterStats = stats(samples.after);
console.log(JSON.stringify({
  baseline, node: process.version,
  parity: { positions: pathCases.length, treeInstancesCompared: totalTrees, rebuiltTiles: totalBuilds,
    exactFloat32Order: true, cacheTiles: 81, tileBufferBytes: tileBuffers.reduce((n, b) => n + b.byteLength, 0) },
  crossings: { before: beforeStats, after: afterStats,
    medianSpeedup: +(beforeStats.medianMs / afterStats.medianMs).toFixed(2) }
}, null, 2));
