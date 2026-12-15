#!/usr/bin/env node
// Run against a rendered Jekyll site, never the unrendered docs/ directory.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8765/log/');
const selection = process.argv[3];
const live = selection === '--live';
const screenshots = process.env.COMMENTS_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });
const known = '2020/12/07/test-private-and-protected-methods-in-java.html';
const unknown = '2026/12/10/one-engine-four-worlds.html';
const thread = number => `https://github.com/h0bb3/log/issues/${number}`;
const comment = i => ({ id: i, body_html: `<p>Comment ${i}: <strong>rendered HTML</strong></p>`,
  created_at: '2020-12-07T18:01:52Z', author_association: 'OWNER',
  user: { login: 'h0bb3', html_url: 'https://github.com/h0bb3', avatar_url: 'https://avatars.githubusercontent.com/u/3469312?v=4' } });
const faults = ['403-limit', '403-forbidden', '429', '500', '404', 'abort', 'invalid-json', 'invalid-shape', 'invalid-item', 'timeout'];
const cases = ['search-empty', 'search-hit', 'search-hit-empty', 'search-near-match', 'search-incomplete-hit',
  'known-empty', 'known-comments', 'known-deleted-user', 'known-next-page', 'known-full-page', 'known-short-next-page']
  .map(name => ({ name }));
for (const phase of ['search', 'known', 'discovered']) {
  for (const fault of faults) cases.push({ name: `${phase}-${fault}`, phase, fault });
}
for (const fault of ['incomplete', 'truncated', 'next-page']) cases.push({ name: `search-${fault}`, phase: 'search', fault });
for (const phase of ['known', 'discovered']) cases.push({ name: `${phase}-empty-next-page`, phase, fault: 'empty-next-page' });
const selected = live ? [
  { name: 'live-existing-1', path: known, issue: '1' },
  { name: 'live-existing-15', path: '2021/06/03/web_worker_in_react.html', issue: '15' },
  { name: 'live-search', path: unknown }
] : cases.filter(test => !selection || test.name === selection);
assert(selected.length, `unknown scenario: ${selection}`);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  headless: true, defaultViewport: { width: 900, height: 850 }, args: ['--disable-audio-output'] });

try {
  for (const test of selected) {
    const page = await browser.newPage();
    const errors = [], requests = [], expectedNetworkErrors = [];
    let recover = false, title, held;
    const discovered = test.phase === 'discovered';
    const searches = test.name.startsWith('search-') || discovered;
    const path = test.path || (searches ? unknown : known);
    const expectedThread = thread(searches ? 73 : 1);
    page.on('pageerror', error => errors.push(`JavaScript: ${error.message}`));
    page.on('error', error => errors.push(`browser: ${error.message}`));
    page.on('console', message => {
      if (message.type() !== 'error') return;
      if (test.fault && message.location().url?.startsWith('https://api.github.com/') && message.text().startsWith('Failed to load resource:')) {
        expectedNetworkErrors.push(message.text());
      } else errors.push(`console: ${message.text()}`);
    });
    try {
      await page.setCacheEnabled(false);
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      await page.evaluateOnNewDocument(timeoutTest => {
        window.commentRejections = [];
        addEventListener('unhandledrejection', event => commentRejections.push(String(event.reason)));
        if (timeoutTest) {
          const timeout = window.setTimeout.bind(window);
          window.setTimeout = (fn, ms, ...args) => timeout(fn, ms === 20000 ? 400 : ms, ...args);
        }
      }, test.fault === 'timeout');
      await page.setRequestInterception(true);
      page.on('request', request => {
        (async () => {
          const endpoint = new URL(request.url());
          if (endpoint.hostname !== 'api.github.com') {
            // An analytics outage must not fail the fixture's console checks.
            if (!live && endpoint.href === 'https://gc.zgo.at/count.js') return request.respond({ status: 204 });
            // Fixture checks need no remote avatars or large post media. Live
            // checks retain all real resources and API responses.
            if (!live && ['image', 'media'].includes(request.resourceType())) return request.respond({
              status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28"><circle cx="14" cy="14" r="14" fill="#7aa2f7"/></svg>' });
            return request.continue();
          }
          requests.push({ method: request.method(), url: request.url() });
          assert.equal(request.method(), 'GET', 'comments must never write to GitHub');
          if (live) return request.continue();
          const isSearch = endpoint.pathname === '/search/issues';
          assert(isSearch || /\/issues\/(1|73)\/comments$/.test(endpoint.pathname), 'only the intended thread may be fetched');
          assert.equal(endpoint.searchParams.get('per_page'), '100');
          if (isSearch) assert.equal(endpoint.searchParams.get('q'), `repo:h0bb3/log is:issue in:title "${title}"`);
          const hit = { title, number: 73, html_url: thread(73) };
          let data = isSearch ? { total_count: 1, incomplete_results: false, items: [hit] } : [comment(1), comment(2)];
          const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Link, X-RateLimit-Remaining, Retry-After', 'Cache-Control': 'no-store' };
          let status = 200, raw;
          const next = '<https://api.github.com/repos/h0bb3/log/issues/1/comments?per_page=100&page=2>; rel="next"';
          if (!recover && test.fault && (test.phase === 'search' ? isSearch : !isSearch)) {
            if (/^(403|429|500|404)/.test(test.fault)) {
              status = Number(test.fault.slice(0, 3)); data = { message: 'GitHub request failed' };
              if (test.fault === '403-limit') headers['X-RateLimit-Remaining'] = '0';
            } else if (test.fault === 'abort') return request.abort('aborted');
            else if (test.fault === 'timeout') { held = request; return; }
            else if (test.fault === 'invalid-json') raw = '{broken JSON';
            else if (test.fault === 'invalid-shape') data = { message: 'Unexpected payload' };
            else if (test.fault === 'invalid-item') {
              data = isSearch ? { total_count: 1, incomplete_results: false, items: [{ title, number: '73' }] } : [{ ...comment(1), body_html: null }];
            } else if (test.fault === 'empty-next-page') { data = []; headers.Link = next; }
            else {
              data = { total_count: test.fault === 'truncated' ? 101 : 0, incomplete_results: test.fault === 'incomplete', items: [] };
              if (test.fault === 'next-page') headers.Link = next;
            }
          } else if (!test.fault) {
            if (isSearch && test.name === 'search-empty') data = { total_count: 0, incomplete_results: false, items: [] };
            if (isSearch && test.name === 'search-near-match') data.items[0].title += ' — a different post';
            if (isSearch && test.name === 'search-incomplete-hit') data.incomplete_results = true;
            if (!isSearch && test.name.endsWith('-empty')) data = [];
            if (!isSearch && test.name === 'known-deleted-user') data[0].user = null;
            if (!isSearch && ['known-next-page', 'known-full-page'].includes(test.name)) data = Array.from({ length: 100 }, (_, i) => comment(i + 1));
            if (!isSearch && ['known-next-page', 'known-short-next-page'].includes(test.name)) headers.Link = next;
          }
          await request.respond({ status, headers, contentType: 'application/json', body: raw ?? JSON.stringify(data) });
        })().catch(error => errors.push(`interception: ${error.message}`));
      });

      const response = await page.goto(new URL(path, base).href, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 200);
      title = await page.$eval('#comments', section => section.dataset.title);
      assert.equal(requests.length, 0, 'comments remain lazy until their section is approached');
      await page.$eval('#comments', section => section.scrollIntoView());
      const settled = () => page.waitForFunction(() => ['missing', 'empty', 'ready', 'error'].includes(document.getElementById('comments')?.dataset.state), { timeout: 10000 });
      const state = () => page.$eval('#comments', section => ({ state: section.dataset.state,
        status: section.querySelector('.comments-status').textContent, link: section.querySelector('.comments-head .btn').href,
        count: section.querySelector('.count').textContent, comments: section.querySelectorAll('.comment').length,
        more: section.querySelector('.comments-more')?.href, retry: !section.querySelector('.comments-retry').hidden,
        busy: section.getAttribute('aria-busy') }));
      await settled();
      let actual = await state();
      if (live) {
        assert.notEqual(actual.state, 'error', 'live API must load successfully: ' + actual.status);
        if (test.issue) {
          assert.equal(actual.state, 'ready');
          assert.equal(actual.link, thread(test.issue));
          assert(actual.comments > 0, 'existing GitHub comments must actually render');
        } else assert(['missing', 'empty', 'ready'].includes(actual.state));
      } else if (test.fault) {
        assert.equal(actual.state, 'error');
        assert(actual.retry, 'a visible manual retry is required');
        assert.equal(actual.busy, 'false');
        assert.equal(actual.comments, 0);
        assert.equal(actual.count, '');
        assert(!/No comment|Be the first/.test(actual.status), 'an API failure must never claim there are no comments');
        assert(!actual.link.includes('/issues/new'), 'errors must never offer a new issue');
        assert.equal(actual.link, test.phase === 'search' ? 'https://github.com/h0bb3/log/issues' : expectedThread, 'retain a known/discovered thread link');
        if (['403-limit', '429'].includes(test.fault)) assert.match(actual.status, /limit/i);
        const beforeRetry = requests.length;
        await delay(120);
        assert.equal(requests.length, beforeRetry, 'no automatic retries');
        if (screenshots && test.name === 'search-403-limit') await page.$eval('#comments', section => section.scrollIntoView({ block: 'center' }));
        if (screenshots && test.name === 'search-403-limit') await page.screenshot({ path: resolve(screenshots, 'rate-limit.png') });
        recover = true;
        if (held && !held.isInterceptResolutionHandled()) await held.abort();
        await page.click('.comments-retry');
        await settled();
        actual = await state();
        assert.equal(actual.state, 'ready', 'manual retry must recover without a page reload');
        assert.equal(actual.comments, 2);
        assert.equal(actual.link, expectedThread);
        assert.equal(requests.length, beforeRetry + (test.phase === 'search' ? 2 : 1), 'retry a discovered thread without repeating its search');
        assert.equal(await page.$eval('.comments-head .btn', button => document.activeElement === button), true, 'focus survives hiding Retry');
      } else {
        const missing = ['search-empty', 'search-near-match'].includes(test.name);
        const empty = ['known-empty', 'search-hit-empty'].includes(test.name);
        assert.equal(actual.state, missing ? 'missing' : empty ? 'empty' : 'ready');
        if (missing) {
          const link = new URL(actual.link);
          assert.equal(link.pathname, '/h0bb3/log/issues/new');
          assert.equal(link.searchParams.get('title'), title);
          assert.equal(link.searchParams.get('body'), 'Comments for https://h0bb3.github.io/log/' + unknown);
          assert.equal(requests.length, 1, 'a successful empty search does not create an issue or fetch comments');
        } else {
          assert.equal(actual.link, expectedThread);
          const partial = ['known-next-page', 'known-full-page', 'known-short-next-page'].includes(test.name);
          const length = ['known-next-page', 'known-full-page'].includes(test.name) ? 100 : empty ? 0 : 2;
          assert.equal(actual.comments, length);
          assert.equal(actual.count, partial ? `${length} shown` : length ? String(length) : '');
          assert.equal(actual.more, partial ? expectedThread : undefined);
          assert.equal(requests.length, searches ? 2 : 1, 'one comments page; further reading happens on GitHub');
          if (length) assert.equal(await page.$$eval('.comment-text strong', nodes => nodes.length), length, 'preserve GitHub-rendered HTML');
          if (test.name === 'known-deleted-user') assert.match(await page.$eval('.comment header', header => header.textContent), /Deleted user/);
        }
      }
      assert.equal(actual.retry, false);
      assert.equal(actual.busy, 'false');
      assert.deepEqual(await page.evaluate(() => commentRejections), []);
      assert.deepEqual(errors, [], 'no unexpected console, JavaScript or browser errors');
      if (screenshots && (live || test.name === 'known-next-page')) await page.screenshot({ path: resolve(screenshots, `${test.name}.png`), fullPage: false });
      console.log(JSON.stringify({ result: 'PASS', test: test.name, url: page.url(), ...actual, requests: requests.length, expectedNetworkErrors }));
    } catch (error) {
      process.exitCode = 1;
      console.error(JSON.stringify({ result: 'FAIL', test: test.name, message: error.message, errors, requests }));
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
