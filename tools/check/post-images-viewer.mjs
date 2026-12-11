import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
const base = new URL(process.argv[2] || 'http://127.0.0.1:18772/log/');
const realPaths = ['2026/11/24/image-forge.html', '2026/07/19/one-week-at-full-sail.html'];
const template = await (await fetch(new URL(realPaths[0], base))).text();
const svg = (width, height) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#17304a"/><rect x="50%" y="50%" width="50%" height="50%" fill="#d5a145"/><text x="50" y="100" fill="white" font-size="64">${width} × ${height}</text></svg>`;
const fixture = `<p><img id="landscape" src="viewer-landscape.svg" alt="Wide diagram"><br><em>A caption with &lt;literal&gt; text.</em></p>
<figure><img id="portrait" src="viewer-portrait.svg" alt="Tall diagram"><figcaption>Portrait caption</figcaption></figure>
<p><a href="#landscape"><img id="linked" src="viewer-landscape.svg" alt="Authored link"></a></p>
<div class="cmp"><img src="viewer-landscape.svg" alt="Comparison"></div>
<div class="youtube-preview"><img src="viewer-landscape.svg" alt="Poster"></div>
<div class="card"><img src="viewer-landscape.svg" alt="Card"></div>`;
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });
const shots = process.env.VIEWER_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
async function open({ width = 390, height = 844, js = true, support = true, viewer = true, fault, path = 'viewer-fixture.html', reduced = false } = {}) {
  const page = await browser.newPage();
  const errors = [], imageRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width, height, hasTouch: width < 500, isMobile: width < 500 });
  await page.setJavaScriptEnabled(js);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }]);
  await page.evaluateOnNewDocument((support, fault) => {
    if (!support) HTMLDialogElement.prototype.showModal = undefined;
    if (fault === 'decode' || fault === 'stale') {
      const original = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = function () {
        if (!this.closest('.post-image-viewer')) return original.call(this);
        if (fault === 'decode') return Promise.reject(new Error('Fixture decode failure'));
        return new Promise(resolve => { window.finishDecode = () => original.call(this).then(resolve, resolve); });
      };
    }
  }, support, fault);
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const url = new URL(request.url());
    if (request.resourceType() === 'image' && /^https?:/.test(url.protocol)) imageRequests.push(url.pathname);
    if (!viewer && url.pathname.endsWith('post-images-viewer.js')) return request.respond({ status: 200, contentType: 'text/javascript', body: '' });
    if (url.pathname.endsWith('/viewer-fixture.html')) return request.respond({ status: 200, contentType: 'text/html', body: template.replace(/(<div class="prose wrap">)[\s\S]*?(?=<\/div>\s*<footer class="post-foot)/, '$1' + fixture) });
    if (url.pathname.endsWith('viewer-landscape.svg') || url.pathname.endsWith('viewer-portrait.svg')) return request.respond({ status: 200, contentType: 'image/svg+xml', body: url.pathname.includes('portrait') ? svg(1200, 2400) : svg(2400, 1200) });
    if (url.pathname.endsWith('viewer-fail.svg')) return request.respond({ status: 404, body: '' });
    if (url.pathname.endsWith('viewer-abort.svg')) return request.abort();
    if (url.pathname.endsWith('viewer-timeout.svg')) return; // closed with the page
    if (fault === 'timeout' && url.pathname.endsWith('post-images-viewer.js')) {
      const body = await (await fetch(url)).text();
      return request.respond({ status: 200, contentType: 'text/javascript', body: body.replace('20_000', '250') });
    }
    if (url.hostname === 'api.github.com') return request.respond({ status: 200, contentType: 'application/json', body: '[]' });
    request.continue();
  });
  await page.goto(new URL(path, base).href, { waitUntil: 'networkidle2' });
  return { page, errors, imageRequests };
}
async function show(page, selector = '#landscape', key = 'Enter') {
  await page.focus(selector);
  const scroll = await page.evaluate(() => scrollY);
  await page.keyboard.press(key);
  await page.waitForSelector('.post-image-viewer[open]');
  return scroll;
}
async function ready(page) { await page.waitForFunction(() => !!document.querySelector('.post-image-viewer img')?.naturalWidth && !document.querySelector('.post-image-viewer img').hidden); }
async function close(page, selector, scroll) {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.post-image-viewer').open);
  assert.equal(await page.evaluate(() => document.activeElement.id), selector.slice(1));
  assert(Math.abs(await page.evaluate(() => scrollY) - scroll) < 2, 'background scroll restored');
  assert.equal(await page.$eval('html', el => el.style.overflow), '');
}
try {
  for (const [width, height] of [[320, 568], [390, 844], [1280, 900], [640, 450]]) {
    const { page, errors } = await open({ width, height, reduced: true });
    assert.equal((await page.$$('.prose [aria-haspopup="dialog"]')).length, 2);
    assert.equal(await page.$eval('#linked', el => el.getAttribute('role')), null);
    for (const selector of ['#landscape', '#portrait']) {
      const scroll = await show(page, selector, selector === '#portrait' ? 'Space' : 'Enter');
      await ready(page);
      assert(await page.evaluate(() => document.activeElement.matches('[data-action="close"]')));
      assert.equal(await page.$eval('.post-image-caption', el => el.textContent), selector === '#landscape' ? 'A caption with <literal> text.' : 'Portrait caption');
      assert(await page.$eval('.post-image-stage', el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1), 'Fit contains the image');
      await page.click('[data-action="original"]');
      const dimensions = await page.$eval('.post-image-viewer img', el => [el.getBoundingClientRect().width, el.naturalWidth]);
      assert.equal(dimensions[0], dimensions[1]);
      await page.focus('.post-image-stage');
      await page.keyboard.press('ArrowDown');
      await page.waitForFunction(() => document.querySelector('.post-image-stage').scrollTop > 0);
      await page.click('[data-action="in"]');
      assert.equal(await page.$eval('.post-image-viewer img', el => el.getBoundingClientRect().width / el.naturalWidth), 1.5);
      await page.click('[data-action="out"]');
      await page.click('[data-action="fit"]');
      assert(await page.$$eval('.post-image-controls button', buttons => buttons.every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })), 'controls reachable, including 200% equivalent viewport');
      if (shots) await page.screenshot({ path: `${shots}/${width}-${selector.slice(1)}.png` });
      await close(page, selector, scroll);
    }
    if (width === 390) {
      await page.tap('#landscape'); await ready(page);
      await page.tap('[data-action="original"]');
      const cdp = await page.createCDPSession();
      const box = await page.$eval('.post-image-stage', el => { const r = el.getBoundingClientRect(); return { x: r.x + 150, y: r.y + 180 }; });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] });
      for (let n = 1; n <= 6; n++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x - n * 12, y: box.y - n * 14 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForFunction(() => document.querySelector('.post-image-stage').scrollTop > 0);
      await page.tap('[data-action="close"]');
      console.log('PASS real CDP touch opening, zoom, panning and Close');
    }
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}×${height}: landscape/portrait, caption, keyboard, zoom/pan, Escape, focus/scroll, exclusions, reduced motion`);
    await page.close();
  }
  for (const fault of ['fail', 'abort', 'timeout', 'decode', 'stale']) {
    const { page, errors } = await open({ fault });
    if (['fail', 'abort', 'timeout'].includes(fault)) await page.$eval('#landscape', (el, fault) => { Object.defineProperty(el, 'currentSrc', { get: () => new URL(`viewer-${fault}.svg`, location.href).href }); }, fault);
    const scroll = await show(page);
    if (fault === 'stale') {
      await page.waitForFunction(() => typeof window.finishDecode === 'function');
      await close(page, '#landscape', scroll);
      await page.evaluate(() => { window.oldDecode = window.finishDecode; });
      await show(page, '#portrait');
      await page.waitForFunction(() => window.finishDecode !== window.oldDecode);
      await page.evaluate(() => window.oldDecode());
      assert(await page.$eval('.post-image-viewer img', el => el.hidden));
      await page.evaluate(() => window.finishDecode());
      await ready(page);
      assert.equal(await page.$eval('.post-image-caption', el => el.textContent), 'Portrait caption');
    } else {
      await page.waitForFunction(() => document.querySelector('.post-image-status').textContent.startsWith('Could not load'));
      await close(page, '#landscape', scroll);
    }
    assert.deepEqual(errors, []);
    console.log(`PASS ${fault}: recoverable status, close/focus/scroll, stale decode isolation`);
    await page.close();
  }
  for (const path of realPaths) {
    const noJS = await open({ path, js: false });
    assert.equal((await noJS.page.$$('.post-image-viewer, .post-image-open')).length, 0);
    await noJS.page.close();
    // Disabling all JavaScript also disables native lazy image loading. Keep
    // other scripts enabled for a like-for-like cold network comparison.
    const baseline = await open({ path, viewer: false });
    const expectedRequests = [...baseline.imageRequests].sort();
    assert.equal((await baseline.page.$$('.post-image-viewer, .post-image-open')).length, 0);
    await baseline.page.close();
    const { page, errors, imageRequests } = await open({ path });
    assert.deepEqual([...imageRequests].sort(), expectedRequests, 'no extra initial image requests');
    const source = await page.$eval('.post-image-open', el => el.currentSrc || el.src);
    await page.focus('.post-image-open'); await page.keyboard.press('Enter'); await ready(page);
    assert.equal(await page.$eval('.post-image-viewer img', el => el.src), source);
    if (shots) await page.screenshot({ path: `${shots}/real-${path.split('/').pop()}.png` });
    assert.deepEqual(errors, []);
    console.log(`PASS ${path}: actual image/caption, no-JS, identical initial image requests, original candidate`);
    await page.close();
  }
  const { page } = await open({ support: false });
  assert.equal((await page.$$('.post-image-viewer, .post-image-open')).length, 0);
  assert(await page.$eval('#landscape', el => el.naturalWidth > 0));
  console.log('PASS missing native dialog support: unchanged readable images');
  await page.close();
} finally { await browser.close(); }
