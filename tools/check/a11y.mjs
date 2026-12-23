// Accessibility check with axe-core (locked in package-lock, injected from
// node_modules: no CDN) at normal and enlarged browser text sizes.
// A serious or critical violation, or a skipped heading level, fails unless a11y-baseline.json lists it with
// a reason (findings that change the look are proposals, not fixed here).
//
//   node tools/check/a11y.mjs [base-URL] [--baseline file]
//   A11Y_REPORT_DIR   one JSON report per page/viewport/scheme plus summary.json
//
// Exit 1: an unlisted serious/critical violation. Exit 2: a page or axe failed to run.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const baselineArg = args.indexOf('--baseline');
const baselinePath = baselineArg >= 0 ? args.splice(baselineArg, 2)[1] : join(here, 'a11y-baseline.json');
const base = new URL(args[0] || 'http://127.0.0.1:18780/log/');
const reports = process.env.A11Y_REPORT_DIR;
const axeSource = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const axeVersion = JSON.parse(await readFile(require.resolve('axe-core/package.json'), 'utf8')).version;
const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
for (const entry of baseline.accepted) assert(entry.rule && entry.reason && entry.pages?.length, `baseline entry needs rule, pages and reason: ${JSON.stringify(entry)}`);

const pages = [
  ['home', ''],
  ['search', 'search.html?q=noatun'],
  ['not-found', '404.html'],
  ['tags', 'tags.html'],
  ['long-article', '2025/09/15/plasma.html'],         // TOC and seven code blocks
  ['iron-tide', '2026/07/21/the-deep-end.html'],      // series part
  ['comparison', '2026/12/10/one-engine-four-worlds.html'],  // image comparison
];
const views = [[320, 100], [390, 100], [1440, 100], [320, 150], [390, 150], [320, 200], [390, 200]];

const gate = new Set(['serious', 'critical']);
// Only moderate to axe, but every page has its headings in order (t831).
const gatedRules = new Set(['heading-order']);
if (reports) await mkdir(reports, { recursive: true });

const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });
const failures = [], broken = [], used = new Set(), summary = [];
try {
  for (const [name, path] of pages) {
    for (const [width, percent] of views) {
      for (const scheme of ['light', 'dark']) {
        const run = `${name}-${width}-${scheme}${percent === 100 ? '' : '-' + percent}`;
        const page = await browser.newPage();
        try {
          await page.setViewport({ width, height: 900 });
          // Change the browser default so rem breakpoints see the same scale as the text.
          if (percent !== 100) {
            const client = await page.createCDPSession();
            await client.send('Page.setFontSizes', { fontSizes: { standard: 16 * percent / 100, fixed: Math.round(13 * percent / 100) } });
          }
          await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
          // Comments would ask the GitHub API; answer with an empty search so the page settles the same way every run.
          await page.setRequestInterception(true);
          page.on('request', request => {
            if (request.url().startsWith('https://api.github.com/')) return request.respond({ status: 200, contentType: 'application/json', body: '{"total_count":0,"incomplete_results":false,"items":[]}' });
            return request.continue();
          });
          const response = await page.goto(new URL(path, base).href, { waitUntil: 'networkidle2', timeout: 60000 });
          if (name !== 'not-found') assert(response.status() < 400, `${run}: HTTP ${response.status()}`);
          if (name === 'search') await page.waitForFunction(() => /^\d+ posts?/.test(document.querySelector('[role=status]')?.textContent.trim() || ''), { timeout: 20000 });
          if (name === 'long-article') await page.waitForSelector('.post-toc:not([hidden]) a, .post-code-bar', { timeout: 20000 });
          assert.equal(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)), 16 * percent / 100, 'browser text size');
          if (name === 'tags') {
            // axe leaves one-character text undecided. Give the single-digit counts
            // the same look as the two-digit ones, which it does measure.
            const looks = await page.$$eval('.tags small', counts => counts.map(el => {
              const { color, opacity } = getComputedStyle(el);
              return { digits: el.textContent.length, look: `${color} at opacity ${opacity}` };
            }));
            assert(looks.some(({ digits }) => digits > 1), 'a two-digit tag count for axe to measure');
            assert.equal(new Set(looks.map(({ look }) => look)).size, 1, 'tag counts share one colour');
          }
          await page.evaluate(axeSource);
          const result = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations', 'incomplete'] }));
          const violations = result.violations.map(v => ({
            rule: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl,
            nodes: v.nodes.map(n => ({ target: n.target.join(' '), html: n.html.slice(0, 300), summary: n.failureSummary })),
          }));
          const gated = [];
          for (const v of violations.filter(v => gate.has(v.impact) || gatedRules.has(v.rule))) {
            const entry = baseline.accepted.find(e => e.rule === v.rule && (e.pages.includes('*') || e.pages.includes(name)));
            if (entry) { used.add(baseline.accepted.indexOf(entry)); v.baseline = entry.reason; } else gated.push(v);
          }
          const report = { page: name, url: page.url(), width, scheme, percent, axe: axeVersion, violations,
            incomplete: result.incomplete.map(v => ({ rule: v.id, impact: v.impact, nodes: v.nodes.length })), failing: gated.map(v => v.rule) };
          if (reports) await writeFile(join(reports, `${run}.json`), JSON.stringify(report, null, 2));
          summary.push({ run, violations: violations.map(v => `${v.rule}:${v.impact}:${v.nodes.length}`), failing: report.failing });
          for (const v of gated) failures.push(`${run}: ${v.rule} (${v.impact}) ${v.nodes.length}× ${v.help} — ${v.nodes.slice(0, 3).map(n => n.target).join(', ')}`);
          console.log(`${gated.length ? 'FAIL' : 'PASS'} ${run}: ${violations.length ? violations.map(v => `${v.rule}/${v.impact}×${v.nodes.length}${v.baseline ? ' (baseline)' : ''}`).join(', ') : 'no violations'}`);
        } catch (error) {
          broken.push(`${run}: ${error.message}`);
          console.log(`BROKEN ${run}: ${error.message}`);
          if (reports) await writeFile(join(reports, `${run}.json`), JSON.stringify({ page: name, width, scheme, percent, error: error.message }, null, 2));
        } finally {
          await page.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
const stale = baseline.accepted.filter((_, index) => !used.has(index));
for (const entry of stale) console.log(`NOTE baseline entry no longer seen: ${entry.rule} on ${entry.pages.join(', ')}`);
if (reports) await writeFile(join(reports, 'summary.json'), JSON.stringify({ axe: axeVersion, base: base.href, failures, broken, stale, runs: summary }, null, 2));
for (const failure of failures) console.log('FAIL', failure);
console.log(`a11y: ${summary.length} runs, ${failures.length} failing, ${broken.length} broken, axe ${axeVersion}`);
process.exit(broken.length ? 2 : failures.length ? 1 : 0);
