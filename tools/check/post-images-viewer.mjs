import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import axe from 'axe-core';
import puppeteer from 'puppeteer-core';
const base = new URL(process.argv[2] || 'http://127.0.0.1:18772/log/');
const realPaths = ['2026/11/24/image-forge.html', '2026/07/19/one-week-at-full-sail.html'];
const template = await (await fetch(new URL(realPaths[0], base))).text();
const svg = (width, height) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#17304a"/><rect x="50%" y="50%" width="50%" height="50%" fill="#d5a145"/><text x="50" y="100" fill="white" font-size="64">${width} × ${height}</text></svg>`;
const single = `<p><img id="landscape" src="viewer-landscape.svg" alt="Wide diagram"><br><em>A caption with &lt;literal&gt; text.</em></p>
<p><a href="#landscape"><img id="linked" src="viewer-landscape.svg" alt="Authored link"></a></p>
<div class="cmp"><img src="viewer-landscape.svg" alt="Comparison"></div>
<div class="youtube-preview"><img src="viewer-landscape.svg" alt="Poster"></div>
<div class="print-media"><img src="viewer-landscape.svg" alt="Film still"></div>
<div class="card"><img src="viewer-landscape.svg" alt="Card"></div>`;
const fixture = `${single}
<figure><img id="portrait" src="viewer-portrait.svg" alt="Tall diagram"><figcaption>Portrait caption</figcaption></figure>
<p style="margin-top:500vh"><img id="square" loading="lazy" src="viewer-square.svg" width="900" height="900" alt="Square diagram"></p>`;
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });
const shots = process.env.VIEWER_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
async function open({ width = 390, height = 844, js = true, support = true, viewer = true, fault, content = fixture, path = 'viewer-fixture.html', reduced = false, context = browser, touch = width < 500 } = {}) {
  const page = await context.newPage();
  const errors = [], imageRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (!fault && msg.type() === 'error') errors.push(msg.text()); });
  await page.setViewport({ width, height, hasTouch: touch, isMobile: touch });
  await page.setJavaScriptEnabled(js);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }]);
  await page.evaluateOnNewDocument((support, fault) => {
    if (!support) HTMLDialogElement.prototype.showModal = undefined;
    if (fault === 'decode' || fault === 'stale') {
      const original = HTMLImageElement.prototype.decode;
      window.decodes = [];
      HTMLImageElement.prototype.decode = function () {
        if (!this.closest('.post-image-viewer')) return original.call(this);
        if (fault === 'decode') return this.src.endsWith('viewer-portrait.svg') ?
          Promise.reject(new Error('Fixture decode failure')) : original.call(this);
        return original.call(this).then(() => new Promise((resolve, reject) => window.decodes.push({ resolve, reject })));
      };
    }
  }, support, fault);
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const url = new URL(request.url());
    if (request.resourceType() === 'image' && /^https?:/.test(url.protocol)) imageRequests.push(url.pathname);
    if (!viewer && url.pathname.endsWith('post-images-viewer.js')) return request.respond({ status: 200, contentType: 'text/javascript', body: '' });
    if (url.pathname.endsWith('/viewer-fixture.html')) return request.respond({ status: 200, contentType: 'text/html', body: template.replace(/(<div class="prose wrap">)[\s\S]*?(?=<\/div>\s*<footer class="post-foot)/, '$1' + content) });
    if (url.pathname.endsWith('viewer-square.svg')) return request.respond({ status: 200, contentType: 'image/svg+xml', body: svg(900, 900) });
    if (url.pathname.endsWith('viewer-landscape.svg') || url.pathname.endsWith('viewer-portrait.svg')) return request.respond({ status: 200, contentType: 'image/svg+xml', body: url.pathname.includes('portrait') ? svg(1200, 2400) : svg(2400, 1200) });
    if (url.pathname.endsWith('viewer-fail.svg')) return request.respond({ status: 404, body: '' });
    if (url.pathname.endsWith('viewer-abort.svg')) return request.abort();
    if (url.pathname.endsWith('viewer-timeout.svg')) return; // closed with the page
    if (fault === 'timeout' && url.pathname.endsWith('post-images-viewer.js')) {
      const body = await (await fetch(url)).text();
      return request.respond({ status: 200, contentType: 'text/javascript', body: body.replace('20_000', '250') });
    }
    if (url.hostname === 'gc.zgo.at') return request.respond({ status: 200, contentType: 'text/javascript', body: '' });
    if (url.hostname === 'api.github.com') return request.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '[]' });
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
async function checkViewerAxe(page) {
  await page.evaluate(axe.source);
  const violations = await page.$eval('.post-image-viewer', async dialog =>
    (await window.axe.run(dialog)).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
  assert.deepEqual(violations, [], 'axe in the open viewer');
}
async function checkViewerBounds(page, label, { hintScrolls = false } = {}) {
  // The dialog hides its overflow, so document dimensions alone miss clipped controls.
  const issues = await page.$eval('dialog.post-image-viewer[open]', (dialog, { width, height, hintScrolls }) => {
    const issues = [], rects = [dialog.querySelector('.post-image-stage').getBoundingClientRect()];
    if (dialog.scrollWidth > dialog.clientWidth) issues.push(`dialog ${dialog.scrollWidth} > ${dialog.clientWidth}px`);
    if (dialog.scrollHeight > dialog.clientHeight) issues.push(`dialog ${dialog.scrollHeight} > ${dialog.clientHeight}px high`);
    for (const el of dialog.querySelectorAll('button, .post-image-count, .post-image-caption, .post-image-status')) {
      const name = el.dataset.action || el.className;
      const r = el.getBoundingClientRect();
      const min = el.matches('button') ? 44 : 1;
      if (r.width < min || r.height < min) issues.push(`${name} too small`);
      if (el.matches('.post-image-caption') && (el.scrollHeight > el.clientHeight) !== (el.tabIndex === 0))
        issues.push('caption should be a Tab stop only when scrollable');
      if (el.matches('.post-image-caption')) {
        // A cut line used to be the only sign of more text (t837).
        const lines = el.clientHeight / parseFloat(getComputedStyle(el).lineHeight);
        if (Math.abs(lines - Math.round(lines)) > .1) issues.push(`caption shows ${lines.toFixed(2)} lines`);
        const bar = getComputedStyle(el).backgroundImage !== 'none';
        if (bar !== (el.scrollHeight > el.clientHeight && el.clientWidth === el.offsetWidth)) issues.push('caption scroll bar should show exactly when text is hidden');
      }
      if (el.matches('.post-image-status') && el.scrollHeight > el.clientHeight && !(hintScrolls && el.tabIndex === 0)) issues.push('zoom hint clipped');
      if (r.left < 0 || r.right > width || r.top < 0 || r.bottom > height || el.scrollWidth > el.clientWidth)
        issues.push(`${name} clipped`);
      if (rects.some(b => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top))
        issues.push(`${name} overlaps another item`);
      rects.push(r);
    }
    return issues;
  }, { ...page.viewport(), hintScrolls });
  assert.deepEqual(issues, [], `${label}: ${issues.join(', ')}`);
}
// Where in the image the middle of the visible area lies: [.5, .5] is its centre.
const viewCentre = page => page.$eval('.post-image-viewer img', img => {
  const stage = img.closest('.post-image-stage');
  const r = img.getBoundingClientRect(), s = stage.getBoundingClientRect();
  return [(s.left + stage.clientWidth / 2 - r.left) / r.width, (s.top + stage.clientHeight / 2 - r.top) / r.height];
});
async function checkCentre(page, expected, label) {
  const [centre, size] = [await viewCentre(page), await page.$eval('.post-image-viewer img', img => [img.width, img.height])];
  // Scroll positions and fitted images land on whole pixels.
  centre.forEach((value, i) => assert(Math.abs(value - expected[i]) * size[i] < 3,
    `${label}: ${((value - expected[i]) * size[i]).toFixed(1)}px from the expected ${'xy'[i]} position`));
}
async function selected(page, source, count, caption) {
  await ready(page);
  const [src, alt] = await page.$eval(source, el => [el.srcset ? el.src : el.currentSrc || el.src, el.alt]);
  assert.deepEqual(await page.$eval('.post-image-viewer[open]', dialog => {
    const img = dialog.querySelector('img');
    const stage = dialog.querySelector('.post-image-stage');
    return {
      src: img.currentSrc, alt: img.alt, count: dialog.querySelector('.post-image-count').textContent,
      caption: dialog.querySelector('.post-image-caption').textContent,
      fit: stage.scrollWidth <= stage.clientWidth + 1 && stage.scrollHeight <= stage.clientHeight + 1,
    };
  }), { src, alt, count, caption, fit: true });
}
async function close(page, selector, scroll) {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.post-image-viewer').open);
  assert(await page.$eval(selector, el => el === document.activeElement), 'focus restored to the opener');
  assert(Math.abs(await page.evaluate(() => scrollY) - scroll) < 2, 'background scroll restored');
  assert.equal(await page.$eval('html', el => el.style.overflow), '');
}

// Check each sheet and open its original at full size, including beyond the film.
const fourWorldsPath = '2026/12/10/one-engine-four-worlds.html';
const noatun = [
  ['2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html', 'neural-quad-c5',
    ['neural-quad-c5', 'neural-gbuffers', 'neural-ablation-c4', 'neural-cfg-c3']],
  ['2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html', 'g3-c6-neural',
    ['g3-seam-f160-f161', 'g3-c6-butterfly-5buf']],
  [fourWorldsPath, 'g4-hero-split', ['g4-how-it-works', 'g4-pilot-evolution']],
];
async function checkCaptionScroll(page) {
  const caption = await page.$('.post-image-caption');
  await page.focus('.post-image-stage');
  await page.keyboard.press('Tab');
  assert(await caption.evaluate(el => el === document.activeElement), 'Tab reaches the long caption');
  await page.keyboard.press('End');
  await page.waitForFunction(el => el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1, {}, caption);
  await page.waitForFunction(el => parseFloat(el.style.getPropertyValue('--thumb-at')) > 99, {}, caption);
  const { x, y, width, height } = await caption.boundingBox();
  const finger = await page.touchscreen.touchStart(x + width / 2, y + 8);
  for (let i = 1; i <= 5; i++) await finger.move(x + width / 2, y + 8 + (height - 16) * i / 5);
  await finger.end();
  await page.waitForFunction(el => el.scrollTop + el.clientHeight < el.scrollHeight - 1, {}, caption);
}
async function checkViewerReflow() {
  const { page, errors } = await open({ path: fourWorldsPath, reduced: true });
  const client = await page.createCDPSession();
  const imageWidth = () => page.$eval('.post-image-viewer img', img => img.width);
  const images = await page.$$eval('.post-image-open', imgs => imgs.map(img => ({
    selector: `img.post-image-open[src="${img.getAttribute('src')}"]`,
    caption: img.parentElement.querySelector('em').textContent.trim(),
  })));
  assert.equal(images.length, 2);
  for (const [width, height] of [[280, 568], [300, 568], [320, 568], [360, 740], [390, 844], [568, 320], [667, 375], [844, 390]]) {
    await page.setViewport({ width, height, hasTouch: true, isMobile: true });
    for (const percent of width >= 320 ? [100, 150, 175, 200] : width === 280 ? [175, 187.5] : [200]) {
      const standard = 16 * percent / 100;
      await client.send('Page.setFontSizes', { fontSizes: { standard, fixed: Math.round(13 * percent / 100) } });
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${standard}px`);
      await show(page, images[0].selector);
      for (const [i, { selector, caption }] of images.entries()) {
        if (i) await page.tap('[data-action="next"]');
        await selected(page, selector, `${i + 1} of 2`, caption);
        const label = `${width}×${height} ${percent}% image ${i + 1}`;
        await checkViewerBounds(page, label);
        if (shots && !i) await page.screenshot({ path: `${shots}/four-worlds-${width}-text-${percent}.png` });
        const fittedWidth = await imageWidth();
        // The hint's own height must not leave the image smaller than its space (t841).
        const room = await page.$eval('.post-image-viewer img', img => {
          const stage = img.closest('.post-image-stage');
          return Math.min(stage.clientWidth - 24, (stage.clientHeight - 24) * img.naturalWidth / img.naturalHeight);
        });
        assert(room - fittedWidth < 2, `${label}: Fit is ${fittedWidth}px wide with room for ${Math.round(room)}px`);
        if (width > height) {
          assert(fittedWidth >= width * .6, `${label}: Fit only ${fittedWidth}px wide`);
          // The article image can be taller than the screen. One + must already show more detail.
          const articleWidth = await page.$eval(selector, img => img.width);
          await page.tap('[data-action="in"]');
          assert(await imageWidth() > articleWidth, `${label}: still no larger than in the article after one +`);
        }
        await page.tap('[data-action="original"]');
        assert(await page.$eval('.post-image-viewer img', img => img.width === img.naturalWidth), `${label}: 1:1 zoom`);
        await checkCentre(page, [.5, .5], `${label} at 1:1`);
        await checkViewerBounds(page, `${label} at 1:1`);
        if (!i && percent === 200 && [320, 390].includes(width)) {
          await checkViewerAxe(page);
          await checkCaptionScroll(page);
        }
        if (width > height) {
          const panHeight = await page.$eval('.post-image-stage', el => el.clientHeight);
          assert(panHeight >= height * .75, `${label}: only ${panHeight}px high at 1:1`);
          if (!i && percent === 200) {
            if (width === 568) await checkViewerAxe(page);
            await checkCaptionScroll(page);
          }
        }
        await page.tap('[data-action="fit"]');
        assert.equal(await imageWidth(), fittedWidth, `${label}: one tap on Fit restores the opening size`);
        assert(await page.$eval('.post-image-stage', el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight), `${label}: Fit shows the whole image`);
        if (!i && percent === 200 && [320, 390].includes(width)) await checkViewerAxe(page);
      }
      await page.tap('[data-action="close"]');
      await page.waitForSelector('.post-image-viewer:not([open])');
    }
  }
  for (const [width, height] of [[568, 320], [1280, 450]]) {
    await page.setViewport({ width, height, hasTouch: false, isMobile: false });
    for (const percent of [100, 200]) {
      const standard = 16 * percent / 100;
      await client.send('Page.setFontSizes', { fontSizes: { standard, fixed: Math.round(13 * percent / 100) } });
      await show(page, images[0].selector);
      await selected(page, images[0].selector, '1 of 2', images[0].caption);
      const label = `mouse ${width}×${height} ${percent}%`;
      assert.equal(await page.$eval('.post-image-viewer', el =>
        el.querySelector('.post-image-description').getBoundingClientRect().top <
        el.querySelector('.post-image-stage').getBoundingClientRect().bottom), true, `${label}: side-column layout`);
      await checkViewerBounds(page, label);
      if (shots && width === 568 && percent === 200) await page.screenshot({ path: `${shots}/four-worlds-mouse-${width}-text-${percent}.png` });
      const statusText = await page.$eval('.post-image-status', el => el.textContent);
      assert(!statusText.startsWith('-'), `${label}: non-negative scale (${statusText})`);
      const fittedWidth = await imageWidth();
      if (width === 568) assert(fittedWidth >= width * .6, `${label}: Fit only ${fittedWidth}px wide`);
      const room = await page.$eval('.post-image-viewer img', img => {
        const stage = img.closest('.post-image-stage');
        return Math.min(stage.clientWidth - 24, (stage.clientHeight - 24) * img.naturalWidth / img.naturalHeight);
      });
      assert(room - fittedWidth < 2, `${label}: Fit is ${fittedWidth}px wide with room for ${Math.round(room)}px`);
      await page.click('[data-action="original"]');
      assert(await page.$eval('.post-image-viewer img', img => img.width === img.naturalWidth), `${label}: 1:1 zoom`);
      await checkCentre(page, [.5, .5], `${label} at 1:1`);
      await checkViewerBounds(page, `${label} at 1:1`);
      if (width === 568 && percent === 200) await checkViewerAxe(page);
      await page.click('[data-action="fit"]');
      assert.equal(await imageWidth(), fittedWidth, `${label}: one click on Fit restores the opening size`);
      await page.click('[data-action="close"]');
      await page.waitForSelector('.post-image-viewer:not([open])');
    }
  }
  // Square and portrait windows this low also need the side column: stacked, 1:1 left the image 0px (t948).
  // The hint may scroll in the narrow column, but only as a Tab stop.
  for (const [width, height] of [[320, 320], [320, 384]]) {
    await page.setViewport({ width, height, hasTouch: false, isMobile: false });
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await show(page, images[0].selector);
    await ready(page);
    const label = `mouse ${width}×${height} 200%`;
    await checkViewerBounds(page, label, { hintScrolls: true });
    if (shots) await page.screenshot({ path: `${shots}/four-worlds-mouse-${width}x${height}-text-200.png` });
    const fittedWidth = await imageWidth();
    assert(fittedWidth >= width * .5, `${label}: Fit only ${fittedWidth}px wide`);
    await page.click('[data-action="original"]');
    assert(await page.$eval('.post-image-stage', el => el.clientHeight >= innerHeight * .5), `${label}: image area at 1:1`);
    await checkCentre(page, [.5, .5], `${label} at 1:1`);
    await checkViewerBounds(page, `${label} at 1:1`, { hintScrolls: true });
    await checkViewerAxe(page);
    await page.click('[data-action="fit"]');
    assert.equal(await imageWidth(), fittedWidth, `${label}: one click on Fit restores the opening size`);
    await page.click('[data-action="close"]');
    await page.waitForSelector('.post-image-viewer:not([open])');
  }
  // A stage of 24px or less must never show a negative scale (t893).
  await page.setViewport({ width: 320, height: 72, hasTouch: false, isMobile: false });
  await show(page, images[0].selector);
  await ready(page);
  assert(await page.$eval('.post-image-stage', el => el.clientHeight <= 24), '320×72 exercises the <= 24px stage floor');
  assert.equal(await page.$eval('.post-image-status', el => el.textContent), '0%. Zoom in to pan.');
  await page.click('[data-action="in"]');
  assert.equal(await page.$eval('.post-image-status', el => el.textContent), '5%. Drag, scroll or swipe to pan.');
  await page.click('[data-action="fit"]');
  assert.equal(await page.$eval('.post-image-status', el => el.textContent), '0%. Zoom in to pan.');
  await page.click('[data-action="close"]');
  await page.waitForSelector('.post-image-viewer:not([open])');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS Four Worlds in portrait and landscape (touch and mouse), 100–200% text: controls, whole caption lines and scrolling, axe, Fit, Next, Close and non-negative scale floor');
}
async function checkNoatun([path, preview, names], width, js) {
  const context = await browser.createBrowserContext();
  const { page, errors, imageRequests } = await open({ context, path, width, height: width === 390 ? 844 : 900, js, reduced: true });
  const selector = 'article.post > .prose > p > img';
  const imagePath = name => new URL(`assets/img/noatun-${name}.jpg`, base).pathname;
  const expected = names.map(imagePath);
  const images = await page.$$(selector);
  assert.deepEqual(await page.$$eval(selector, imgs => imgs.map(img => new URL(img.src).pathname)), expected);
  if (js) assert.deepEqual(await page.$$eval('.post-image-open', imgs => imgs.map(img => new URL(img.src).pathname)), expected);
  const poster = imagePath(preview);
  assert.equal(await page.$eval('.youtube-play img', img => new URL(img.src).pathname), poster);
  assert.equal(await page.$eval('meta[property="og:image"]', el => el.content), 'https://h0bb3.github.io' + poster);
  // With scripting disabled Chrome loads even distant images immediately.
  const sheet = url => url.replace(/-\d+\.webp$/, '.jpg');
  const top = imageRequests.filter(url => expected.includes(sheet(url)));
  if (js) assert.deepEqual(top.map(sheet), expected.filter(url => url === poster), `${path} at ${width}px before scrolling`);
  const boxes = () => page.$$eval(selector, imgs => imgs.map(img => {
    const r = img.getBoundingClientRect();
    return [r.left, r.top + scrollY, r.width, r.height];
  }));
  const reserved = await boxes();
  for (const [i, image] of images.entries()) {
    const url = expected[i];
    await image.evaluate(img => img.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForFunction(img => img.complete, {}, image);
    await assert.doesNotReject(image.evaluate(img => img.decode()), `Failed to decode ${url} after scrolling`);
    const data = await image.evaluate(img => ({
      src: img.src, used: new URL(img.currentSrc).pathname, loading: img.loading, alt: img.alt, caption: img.parentElement.querySelector('em')?.textContent.trim(),
      declared: [+img.getAttribute('width'), +img.getAttribute('height')], natural: [img.naturalWidth, img.naturalHeight],
    }));
    assert.equal(data.loading, 'lazy', url);
    if (path === fourWorldsPath) assert.deepEqual(data.declared, data.natural, url);
    else {
      assert.equal(data.used, url.replace('.jpg', width === 390 ? '-720.webp' : '-1088.webp'));
      // Without scripting, even the hidden print poster (the original JPEG) loads.
      if (js || url !== poster) assert(!imageRequests.includes(url), 'no original sheet before opening');
    }
    assert(data.alt && data.caption && reserved[i][3] > 0, url);
    assert.equal(imageRequests.filter(request => request === data.used).length, 1, url);
    if (!js) continue;
    const scroll = await page.evaluate(() => scrollY);
    await image.click();
    // A working WebP sheet can hide a missing original until the viewer opens.
    await page.waitForFunction(() => {
      const dialog = document.querySelector('.post-image-viewer[open]');
      return dialog && (!dialog.querySelector('img').hidden || dialog.querySelector('.post-image-status').textContent.startsWith('Could not load'));
    });
    assert.equal(await page.$eval('.post-image-viewer img', img => img.hidden), false, `Failed to open original ${url}`);
    await selected(page, `img.post-image-open[src="${url}"]`, `${i + 1} of ${images.length}`, data.caption);
    const fourWorlds = preview === 'g4-hero-split' && i === 0;
    if (fourWorlds) {
      if (shots) await page.screenshot({ path: `${shots}/four-worlds-${width}-1.png` });
      assert.deepEqual(imageRequests.filter(url => expected.includes(url)), [url], 'no fetch of the next sheet on open');
    }
    await page.click('[data-action="original"]');
    assert.deepEqual(await page.$eval('.post-image-viewer img', img => [img.src, img.alt, img.width, img.height, img.naturalWidth, img.naturalHeight]),
      [data.src, data.alt, ...data.declared, ...data.declared], url);
    assert.equal(await page.$eval('.post-image-caption', el => el.textContent), data.caption);
    if (fourWorlds) {
      const next = `img.post-image-open[src="${expected[1]}"]`;
      const nextCaption = await page.$eval(next, img => img.parentElement.querySelector('em').textContent.trim());
      if (width === 390) await page.tap('[data-action="next"]');
      else await page.click('[data-action="next"]');
      await selected(page, next, '2 of 2', nextCaption);
      assert.deepEqual(imageRequests.filter(url => expected.includes(url)), expected, 'only fetch the selected sheet');
      if (shots) await page.screenshot({ path: `${shots}/four-worlds-${width}-2.png` });
      await checkViewerAxe(page);
      await close(page, selector, scroll);
      console.log(`PASS Four Worlds ${width}px: 0 → 1 → 2 sheets, navigation from 1:1 to Fit, axe, Escape to first`);
      continue;
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('.post-image-viewer:not([open])');
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  assert.deepEqual(await boxes(), reserved, `${path} reserved geometry at ${width}px`);
  assert.deepEqual(errors, []);
  console.log(`PASS ${path} ${width}px ${js ? 'zoom' : 'no-JS'}: ${new Set(top.map(sheet)).size} of ${images.length} at top, all decoded with reserved geometry`);
  await context.close();
}
async function checkNavigation() {
  const { page, errors, imageRequests } = await open({ reduced: true });
  const scroll = await show(page);
  const dialog = await page.$('dialog.post-image-viewer');
  await selected(page, '#landscape', '1 of 3', 'A caption with <literal> text.');
  assert.deepEqual(await page.$$eval('.post-image-nav button', buttons => buttons.map(b => b.getAttribute('aria-label'))),
    ['Previous image', 'Next image']);
  await page.keyboard.press('ArrowRight');
  await selected(page, '#portrait', '2 of 3', 'Portrait caption');
  await page.keyboard.press('ArrowLeft');
  await selected(page, '#landscape', '1 of 3', 'A caption with <literal> text.');
  assert(!imageRequests.some(url => url.endsWith('viewer-square.svg')), 'no prefetch in either direction');

  await page.click('[data-action="original"]');
  const left = await page.$eval('.post-image-stage', el => el.scrollLeft);
  await page.keyboard.press('ArrowLeft');
  assert(await page.$eval('.post-image-stage', (el, left) => el.scrollLeft < left, left), 'pan from zoom controls');
  await page.$eval('.post-image-stage', el => { el.scrollTop = 0; });
  await page.keyboard.press('ArrowDown');
  assert(await page.$eval('.post-image-stage', el => el.scrollTop > 0), 'pan down from zoom controls');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.$eval('.post-image-stage', el => el.scrollTop), 0);
  await page.focus('.post-image-stage');
  // Chromium can reach the last pixel before it accepts another scroll key.
  await page.$eval('.post-image-stage', el => el.addEventListener('scrollend', () => {
    el.dataset.panEnd = el.scrollTop;
  }));
  await page.keyboard.press('End');
  await page.waitForFunction(() => {
    const el = document.querySelector('.post-image-stage');
    return Number(el.dataset.panEnd) + el.clientHeight >= el.scrollHeight - 1;
  });
  await page.keyboard.press('Home');
  await page.waitForFunction(() => document.querySelector('.post-image-stage').dataset.panEnd === '0');
  await page.$eval('.post-image-stage', el => { el.scrollLeft = 0; });
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('.post-image-stage').scrollLeft > 0);
  assert.equal(await page.$eval('.post-image-count', el => el.textContent), '1 of 3', 'pan never selects another image');

  await page.click('[data-action="fit"]');
  await page.keyboard.press('ArrowLeft');
  await selected(page, '#square', '3 of 3', 'Square diagram');
  assert(await page.$eval('.post-image-stage', el => {
    const style = getComputedStyle(el);
    return el.matches(':focus-visible') && parseFloat(style.outlineWidth) > 0 &&
      parseFloat(style.outlineOffset) <= -parseFloat(style.outlineWidth);
  }), 'the focus ring must fit inside the full-width image area');
  if (shots) await page.screenshot({ path: `${shots}/stage-focus.png` });
  await page.keyboard.press('ArrowRight');
  await selected(page, '#landscape', '1 of 3', 'A caption with <literal> text.');
  await page.focus('[data-action="previous"]');
  await page.keyboard.press('Space');
  await selected(page, '#square', '3 of 3', 'Square diagram');
  assert(await dialog.evaluate(el => el.open && document.querySelectorAll('dialog.post-image-viewer').length === 1));
  await close(page, '#landscape', scroll);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS one dialog, named buttons, arrow navigation, lazy fetch, zoom pan, Fit, wrap and return to opener');
}
async function checkJumpKeysIgnored(page, modifiers = [{}]) {
  const intercepted = await page.$eval('.post-image-stage', (stage, modifiers) => {
    const intercepted = [];
    for (const modifier of modifiers) for (const key of ['Home', 'End']) {
      const event = new KeyboardEvent('keydown', { key, ...modifier, bubbles: true, cancelable: true });
      if (!stage.dispatchEvent(event)) intercepted.push({ key, ...modifier });
    }
    return intercepted;
  }, modifiers);
  assert.deepEqual(intercepted, [], 'Home and End keep their browser defaults');
}
async function checkSwipes(page, check) {
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const stage = '.post-image-stage';
  const centre = selector => page.$eval(selector, el => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function swipe(dx, dy = 0, target = stage, finish = 'touchEnd', { steps = 3, ms = 0 } = {}) {
    const { x: middle, y } = await centre(target);
    const x = target === stage ? middle - Math.round(dx / 2) : middle;
    await send('touchStart', { x, y });
    for (let i = 1; i <= steps; i++) {
      if (ms) await wait(ms);
      await send('touchMove', { x: Math.round(x + dx * i / steps), y: Math.round(y + dy * i / steps) });
    }
    await send(finish);
  }
  async function checkPinchPan() {
    // The first movement can be followed by a long fling. Measure the reverse
    // pan from the settled offset, not a frame halfway through the first pan.
    const start = await page.evaluate(() => {
      window.panEnded = false;
      visualViewport.addEventListener('scrollend', () => { window.panEnded = true; }, { once: true });
      return visualViewport.offsetLeft;
    });
    await swipe(-90);
    await page.waitForFunction(x => window.panEnded && visualViewport.offsetLeft > x, {}, start);
    const panned = await page.evaluate(() => visualViewport.offsetLeft);
    await swipe(90);
    await page.waitForFunction(x => visualViewport.offsetLeft < x, {}, panned);
  }
  const before = await page.evaluate(() => window.selections);
  await swipe(-47);
  await swipe(-90, 100);
  await swipe(-80, 0, '[data-action="next"]');
  await swipe(-80, 0, '.post-image-caption');
  await swipe(-90, 0, stage, 'touchCancel');
  assert.equal(await page.evaluate(() => window.selections), before, 'ignore short, diagonal, toolbar, caption and cancelled gestures');
  await swipe(-48);
  await check(2);
  if (shots) await page.screenshot({ path: `${shots}/full-sail-swipe-${page.viewport().width}.png` });
  // Fast flicks can activate browser Back/Forward even if the image also changes.
  await swipe(220, 0, stage, 'touchEnd', { steps: 3, ms: 5 });
  await check(1);
  await swipe(-220, 0, stage, 'touchEnd', { steps: 3, ms: 5 });
  await check(2);
  await swipe(110, 20);
  await check(1);
  await swipe(100);
  await check(14);

  await page.keyboard.press('1');
  const articleURL = page.url();
  const stageMetrics = () => page.$eval(stage, el => ({
    left: el.scrollLeft,
    top: el.scrollTop,
    maxLeft: el.scrollWidth - el.clientWidth,
    maxTop: el.scrollHeight - el.clientHeight,
    ta: getComputedStyle(el).touchAction,
    open: !!document.querySelector('.post-image-viewer')?.open,
  }));
  const left = (await stageMetrics()).left;
  await swipe(-110);
  await page.waitForFunction(left => document.querySelector('.post-image-stage').scrollLeft > left, {}, left);
  assert.equal(await page.$eval('.post-image-count', el => el.textContent), '14 of 14', 'native touch pan at 1:1');

  // Edge swipes at 1:1 with Back and Forward history (t1245):
  // Left edge: fast right flick and slow right swipe stay in the viewer, while panning into the image
  // (left, vertically and diagonally) and pinch-zoom + 1-finger pan still work natively.
  if ((await stageMetrics()).maxLeft > 10) {
    const stillHere = async label => {
      await wait(400);
      assert.equal(page.url(), articleURL, `${label}: stays on article`);
      assert.equal(await page.$eval('.post-image-viewer', d => d.open), true, `${label}: viewer stays open`);
      assert.equal(await page.$eval('.post-image-count', el => el.textContent), '14 of 14', `${label}: image unchanged`);
    };

    const settleAndScroll = async (targetLeft, targetTop = 0) => {
      // Wait for any compositor touch-fling momentum from the previous swipe to finish
      // before jumping to an edge, otherwise the fling can push scrollLeft back off-edge.
      await page.evaluate(() => new Promise(resolve => {
        const s = document.querySelector('.post-image-stage');
        let lastL = s.scrollLeft, lastT = s.scrollTop, still = 0;
        const step = () => {
          if (Math.abs(s.scrollLeft - lastL) < 0.5 && Math.abs(s.scrollTop - lastT) < 0.5) {
            if (++still >= 3) return resolve();
          } else {
            still = 0;
            lastL = s.scrollLeft;
            lastT = s.scrollTop;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }));
      await page.$eval(stage, (el, { l, t }) => {
        el.scrollTo({ left: l === 'max' ? el.scrollWidth : l, top: t, behavior: 'instant' });
      }, { l: targetLeft, t: targetTop });
    };

    // Left edge (scrollLeft = 0): fast right flick (t1245 exact repro: 220px, 3 steps, 5ms) + slow right swipe.
    await settleAndScroll(0, 0);
    await page.waitForFunction(() => {
      const ta = getComputedStyle(document.querySelector('.post-image-stage')).touchAction;
      return ta.includes('pan-right') && !ta.includes('pan-left');
    });
    await swipe(220, 0, stage, 'touchEnd', { steps: 3, ms: 5 });
    await stillHere('1:1 left-edge fast right flick');
    await swipe(220, 0, stage, 'touchEnd', { steps: 10, ms: 12 });
    await stillHere('1:1 left-edge slow right swipe');

    // Vertical & diagonal panning from the left edge still work, and leaving the edge restores touch-action: auto.
    if ((await stageMetrics()).maxTop > 10) {
      await swipe(0, -120, stage, 'touchEnd', { steps: 6, ms: 10 });
      await page.waitForFunction(() => document.querySelector('.post-image-stage').scrollTop > 0);
      await settleAndScroll(0, 0);
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.post-image-stage')).touchAction.includes('pan-right'));
      await swipe(-110, -110, stage, 'touchEnd', { steps: 6, ms: 10 });
      await page.waitForFunction(() => {
        const s = document.querySelector('.post-image-stage');
        return s.scrollLeft > 0 && s.scrollTop > 0 && getComputedStyle(s).touchAction === 'auto';
      });
    } else {
      await swipe(-140, 0, stage, 'touchEnd', { steps: 6, ms: 10 });
      await page.waitForFunction(() => {
        const s = document.querySelector('.post-image-stage');
        return s.scrollLeft > 0 && getComputedStyle(s).touchAction === 'auto';
      });
    }

    // Real touch pan all the way back to the left edge, then immediately fast right flick.
    for (let i = 0; i < 6 && (await stageMetrics()).left > 1; i++) {
      await swipe(180, 0, stage, 'touchEnd', { steps: 5, ms: 10 });
      await wait(120);
    }
    await page.waitForFunction(() => {
      const s = document.querySelector('.post-image-stage');
      return s.scrollLeft <= 1 && getComputedStyle(s).touchAction.includes('pan-right');
    });
    await swipe(220, 0, stage, 'touchEnd', { steps: 3, ms: 5 });
    await stillHere('1:1 touch-panned left-edge fast right flick');

    // Pinch-zoom from the left edge in 1:1 restores touch-action: auto for 1-finger panning in both directions.
    const { x: px, y: py } = await centre(stage);
    const pinchFingers = span => [{ x: px - span, y: py, id: 1 }, { x: px + span, y: py, id: 2 }];
    await send('touchStart', ...pinchFingers(35));
    for (let i = 1; i <= 6; i++) await send('touchMove', ...pinchFingers(35 + i * 15));
    await send('touchEnd');
    await page.waitForFunction(() => visualViewport.scale > 1 &&
      getComputedStyle(document.querySelector('.post-image-stage')).touchAction === 'auto');
    await checkPinchPan();
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    await page.waitForFunction(() => visualViewport.scale === 1 &&
      getComputedStyle(document.querySelector('.post-image-stage')).touchAction.includes('pan-right'));
    await swipe(220, 0, stage, 'touchEnd', { steps: 3, ms: 5 });
    await stillHere('1:1 left-edge flick after pinch reset');

    // Right edge (scrollLeft = maxLeft) with Forward history: fast left flick stays in viewer, right pan works.
    await settleAndScroll('max', 0);
    await page.waitForFunction(() => {
      const ta = getComputedStyle(document.querySelector('.post-image-stage')).touchAction;
      return ta.includes('pan-left') && !ta.includes('pan-right');
    });
    await swipe(-220, 0, stage, 'touchEnd', { steps: 3, ms: 5 });
    await stillHere('1:1 right-edge fast left flick');
    const rightBefore = (await stageMetrics()).left;
    await swipe(140, 0, stage, 'touchEnd', { steps: 6, ms: 10 });
    await page.waitForFunction(prev => {
      const s = document.querySelector('.post-image-stage');
      return s.scrollLeft < prev && getComputedStyle(s).touchAction === 'auto';
    }, {}, rightBefore);
  }

  await page.keyboard.press('0');
  await page.keyboard.press('-');
  await checkJumpKeysIgnored(page);
  await swipe(-110);
  assert.equal(await page.$eval('.post-image-count', el => el.textContent), '14 of 14', 'manual zoom remains distinct from Fit even without overflow');
  await page.keyboard.press('0');
  await swipe(-110);
  await check(1);

  // Spread two fingers, then pan the magnified page with one finger.
  const { x, y } = await centre(stage);
  const fingers = span => [{ x: x - span, y, id: 1 }, { x: x + span, y, id: 2 }];
  await send('touchStart', ...fingers(35));
  for (let i = 1; i <= 6; i++) await send('touchMove', ...fingers(35 + i * 15));
  await send('touchEnd');
  await page.waitForFunction(() => visualViewport.scale > 1 &&
    getComputedStyle(document.querySelector('.post-image-stage')).touchAction === 'auto');
  await checkPinchPan();
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  await page.waitForFunction(() => visualViewport.scale === 1 &&
    getComputedStyle(document.querySelector('.post-image-stage')).touchAction.includes('pan-y'));
  await check(1);
  console.log(`PASS ${page.viewport().width}px Fit swipes with history in both directions, wrap, ignored gestures, native pan and browser pinch zoom`);
}
async function checkFitNavigation(width, height) {
  // Put the article between real entries in the tab's history.
  const { page, errors } = await open({ path: '', width, height, reduced: true });
  const article = new URL(realPaths[1], base).href;
  await page.goto(article);
  await page.goto(new URL('tags.html', base).href);
  await page.goBack();
  const images = await page.$$eval('.post-image-open', imgs => imgs.map(img => ({
    selector: `img.post-image-open[src="${img.getAttribute('src')}"]`,
    caption: img.parentElement.querySelector('em')?.textContent.trim() || img.alt,
  })));
  assert.equal(images.length, 14);
  const check = n => selected(page, images[n - 1].selector, `${n} of 14`, images[n - 1].caption);
  const scroll = await show(page, images[1].selector);
  await check(2);
  // A cached image can be reselected without a network request. Count src assignments.
  await page.$eval('.post-image-viewer img', img => {
    window.selections = 0;
    new MutationObserver(records => { window.selections += records.length; }).observe(img, { attributeFilter: ['src'] });
  });
  await checkJumpKeysIgnored(page, [{ shiftKey: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }]);
  for (const [key, number] of [['End', 14], ['Home', 1]]) {
    await page.keyboard.press(key);
    await check(number);
    await page.keyboard.press(key);
    await check(number);
  }
  assert.equal(await page.evaluate(() => window.selections), 2, 'only one selection per jump, none at endpoints');
  await checkViewerAxe(page);
  await checkSwipes(page, check);
  assert.equal(page.url(), article, 'swiping keeps the article open');
  await close(page, images[1].selector, scroll);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`PASS Full Sail ${width}px: Home/End, modifiers, no reload at endpoints, axe and return to opener`);
}
async function checkZoomCentre() {
  for (const [width, height] of [[390, 844], [844, 390], [1440, 900]]) {
    const { page, errors } = await open({ path: fourWorldsPath, width, height, reduced: true, touch: width < 900 });
    if (width === 844) assert.equal(await page.$eval('.post-image-viewer', el => {
      el.show();
      const beside = el.querySelector('.post-image-description').getBoundingClientRect().top < el.querySelector('.post-image-stage').getBoundingClientRect().bottom;
      el.close();
      return beside;
    }), true, 'landscape phone layout');
    const press = action => page.click(`[data-action="${action}"]`);
    await show(page, '.post-image-open');
    await ready(page);
    const fittedWidth = await page.$eval('.post-image-viewer img', img => img.width);
    await press('original');
    await checkCentre(page, [.5, .5], `${width}px 1:1 from Fit`);
    if (shots) await page.screenshot({ path: `${shots}/four-worlds-${width}-centre.png` });
    // Pan, then keep that point through further zooming.
    await page.$eval('.post-image-stage', el => el.scrollBy({ left: -60, top: -40, behavior: 'instant' }));
    const panned = await viewCentre(page);
    assert(panned[0] < .49, 'panned away from the centre');
    for (const action of ['in', 'in', 'out', 'out']) {
      await press(action);
      await checkCentre(page, panned, `${width}px ${action} after panning`);
    }
    await press('fit');
    assert.equal(await page.$eval('.post-image-viewer img', img => img.width), fittedWidth);
    await checkCentre(page, [.5, .5], `${width}px Fit`);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS zoom keeps the middle of the view on phone, landscape and desktop, also after panning');
}
async function checkSingle() {
  const { page, errors } = await open({ content: single, path: '', width: 390, height: 844, reduced: true });
  // Put the fixture between real Back (home) and Forward (tags) history entries (t1245).
  const singleURL = new URL('viewer-fixture.html', base).href;
  await page.goto(singleURL, { waitUntil: 'networkidle2' });
  await page.goto(new URL('tags.html', base).href);
  await page.goBack();
  assert(await page.evaluate(() => history.length >= 3), 'single-image check has Back and Forward history');
  const scroll = await show(page);
  await ready(page);
  assert.equal((await page.$$('.post-image-open')).length, 1);
  assert.equal((await page.$$('.post-image-count, [data-action="previous"], [data-action="next"]')).length, 0);
  await checkJumpKeysIgnored(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.$eval('.post-image-viewer img', img => img.alt), 'Wide diagram');

  // Single-image fast edge flicks in Fit and 1:1 (left and right edges) must not navigate through history.
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // Wait for any cross-document @view-transition from goBack() to finish before hit-testing touches.
  await page.waitForFunction(() => {
    const s = document.querySelector('.post-image-stage');
    const r = s.getBoundingClientRect();
    return s.contains(document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)));
  });
  const flick = async dx => {
    const { x, y } = await page.$eval('.post-image-stage', (el, dx) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2 - dx / 2), y: Math.round(r.top + r.height / 2) };
    }, dx);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 3; i++) {
      await wait(5);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(x + dx * i / 3), y }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(350);
    assert.equal(page.url(), singleURL, `single-image flick ${dx}: stays on page`);
    assert.equal(await page.$eval('.post-image-viewer', d => d.open), true, `single-image flick ${dx}: viewer stays open`);
  };
  await flick(220);
  await flick(-220);
  await page.keyboard.press('1');
  await page.$eval('.post-image-stage', el => el.scrollTo({ left: 0, top: 0, behavior: 'instant' }));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.post-image-stage')).touchAction.includes('pan-right'));
  await flick(220);
  // Pinch-zoom on a single-image article also restores touch-action: auto for 1-finger panning.
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  await page.waitForFunction(() => visualViewport.scale > 1 &&
    getComputedStyle(document.querySelector('.post-image-stage')).touchAction === 'auto');
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  await page.waitForFunction(() => visualViewport.scale === 1 &&
    getComputedStyle(document.querySelector('.post-image-stage')).touchAction.includes('pan-right'));
  await page.$eval('.post-image-stage', el => el.scrollTo({ left: el.scrollWidth, top: 0, behavior: 'instant' }));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.post-image-stage')).touchAction.includes('pan-left'));
  await flick(-220);
  await page.keyboard.press('0');

  if (shots) await page.screenshot({ path: `${shots}/single.png` });
  await close(page, '#landscape', scroll);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS single article image without navigation or count, including history-safe edge swipes');
}
async function checkLoadingAndErrorSwipes() {
  // Equal-height captions prevent ResizeObserver from masking stale edge classes when
  // moving from 1:1 at the left edge to a hanging or failing image (Opus review t1245).
  const equalCaptions = `<p><img id="img1" src="viewer-landscape.svg" alt="Same caption"><br><em>Same caption.</em></p>
<p><img id="img2" src="viewer-landscape.svg" alt="Same caption"><br><em>Same caption.</em></p>
<p><img id="img3" src="viewer-landscape.svg" alt="Same caption"><br><em>Same caption.</em></p>`;
  const { page, errors } = await open({ content: equalCaptions, path: '', width: 390, height: 844, reduced: true, fault: 'fail' });
  const fixtureURL = new URL('viewer-fixture.html', base).href;
  await page.goto(fixtureURL, { waitUntil: 'networkidle2' });
  await page.goto(new URL('tags.html', base).href);
  await page.goBack();
  // img2 hangs on load, img3 returns 404; both keep identical caption text and height as img1.
  await page.evaluate(() => {
    Object.defineProperty(document.getElementById('img2'), 'currentSrc', { get: () => new URL('viewer-timeout.svg', location.href).href });
    Object.defineProperty(document.getElementById('img3'), 'currentSrc', { get: () => new URL('viewer-fail.svg', location.href).href });
  });
  const scroll = await show(page, '#img1');
  await ready(page);
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await page.waitForFunction(() => {
    const s = document.querySelector('.post-image-stage');
    const r = s.getBoundingClientRect();
    return s.contains(document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)));
  });
  const flickLeft = async label => {
    const { x, y } = await page.$eval('.post-image-stage', el => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2 + 110), y: Math.round(r.top + r.height / 2) };
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 3; i++) {
      await wait(5);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(x - 220 * i / 3), y }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(350);
    assert.equal(page.url(), fixtureURL, `${label}: stays on fixture`);
    assert.equal(await page.$eval('.post-image-viewer', d => d.open), true, `${label}: viewer stays open`);
  };

  // Start at 1:1 left edge (only .at-left), then Next to hanging img2.
  await page.keyboard.press('1');
  await page.$eval('.post-image-stage', el => el.scrollTo({ left: 0, top: 0, behavior: 'instant' }));
  await page.waitForFunction(() => {
    const ta = getComputedStyle(document.querySelector('.post-image-stage')).touchAction;
    return ta.includes('pan-right') && !ta.includes('pan-left');
  });
  await page.click('[data-action="next"]');
  await page.waitForFunction(() => document.querySelector('.post-image-count')?.textContent === '2 of 3');
  assert.equal(await page.$eval('.post-image-stage', el => getComputedStyle(el).touchAction), 'pan-y pinch-zoom',
    'loading image from 1:1 left edge resets touch-action to pan-y pinch-zoom');
  await flickLeft('1:1 left edge -> Next hanging image');

  // Return to img1 (Home jumps directly to 1 of 3 even if flickLeft advanced to 3 of 3),
  // then wrap from 1:1 left edge to failing img3 via Previous.
  await page.keyboard.press('Home');
  await ready(page);
  await page.keyboard.press('1');
  await page.$eval('.post-image-stage', el => el.scrollTo({ left: 0, top: 0, behavior: 'instant' }));
  await page.waitForFunction(() => {
    const ta = getComputedStyle(document.querySelector('.post-image-stage')).touchAction;
    return ta.includes('pan-right') && !ta.includes('pan-left');
  });
  await page.click('[data-action="previous"]');
  await page.waitForFunction(() => document.querySelector('.post-image-status')?.textContent.startsWith('Could not load'));
  assert.equal(await page.$eval('.post-image-stage', el => getComputedStyle(el).touchAction), 'pan-y pinch-zoom',
    'failed image from 1:1 left edge keeps touch-action pan-y pinch-zoom');
  await flickLeft('1:1 left edge -> Previous failed image');

  await close(page, '#img1', scroll);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS 1:1 left edge -> loading/failed image resets touch-action to pan-y pinch-zoom and blocks history flicks');
}
async function checkKeyboardWheelAndDrag() {
  const { page, errors } = await open({ path: fourWorldsPath, width: 1440, height: 900, reduced: true, touch: false });
  const scroll = await show(page, '.post-image-open');
  await ready(page);
  const imageWidth = () => page.$eval('.post-image-viewer img', img => img.width);
  const stageState = () => page.$eval('.post-image-stage', el => ({
    pannable: el.classList.contains('is-pannable'),
    dragging: el.classList.contains('is-dragging'),
    cursor: getComputedStyle(el).cursor,
    left: el.scrollLeft,
    top: el.scrollTop,
    maxLeft: el.scrollWidth - el.clientWidth,
    maxTop: el.scrollHeight - el.clientHeight,
  }));
  const fittedWidth = await imageWidth();
  assert.equal(await page.$eval('.post-image-viewer img', img => img.draggable), false, 'viewer img disables native drag');
  let state = await stageState();
  assert.equal(state.pannable, false, 'Fit is not pannable');
  assert.notEqual(state.cursor, 'grab', 'Fit does not show grab cursor');

  // Dragging in Fit mode must not start a drag.
  const stageBox = await page.$eval('.post-image-stage', el => {
    const r = el.getBoundingClientRect();
    return { x: r.left + el.clientWidth / 2, y: r.top + el.clientHeight / 2, rightEdge: r.left + el.clientLeft + el.clientWidth };
  });
  await page.mouse.move(stageBox.x, stageBox.y);
  await page.mouse.down();
  assert.equal((await stageState()).dragging, false, 'mouse drag inactive in Fit');
  await page.mouse.move(stageBox.x - 80, stageBox.y - 60);
  await page.mouse.up();

  // Keyboard zoom: 1 (1:1), + (Shift+= and unshifted), =, -, −, 0 (Fit).
  await page.keyboard.press('1');
  const naturalWidth = await page.$eval('.post-image-viewer img', img => img.naturalWidth);
  assert.equal(await imageWidth(), naturalWidth, 'key 1 zooms to 1:1');
  await checkCentre(page, [.5, .5], 'key 1 keeps centre');
  state = await stageState();
  assert.equal(state.pannable, true, '1:1 overflowing image is pannable');
  assert.equal(state.cursor, 'grab', 'pannable stage shows grab cursor');
  await checkViewerAxe(page);
  if (shots) await page.screenshot({ path: `${shots}/four-worlds-1440-zoomed.png` });

  // Shift+= (US +), unshifted =, unshifted + (Swedish/Numpad), - and Unicode minus.
  await page.keyboard.down('Shift');
  await page.keyboard.press('Equal');
  await page.keyboard.up('Shift');
  assert.equal(await imageWidth(), Math.round(naturalWidth * 1.5), 'Shift+= (+) zooms in 1.5x');
  await page.keyboard.press('=');
  assert.equal(await imageWidth(), Math.round(naturalWidth * 2.25), '= zooms in 1.5x');
  await page.keyboard.press('-');
  assert.equal(await imageWidth(), Math.round(naturalWidth * 1.5), '- zooms out by 1/1.5');
  await page.$eval('.post-image-viewer', d => d.dispatchEvent(new KeyboardEvent('keydown', { key: '−', bubbles: true, cancelable: true })));
  assert.equal(await imageWidth(), naturalWidth, 'Unicode minus zooms out by 1/1.5');

  // Modifier combinations must not be hijacked by keyboard zoom.
  const modifiedPrevented = await page.$eval('.post-image-viewer', d => {
    const ev = new KeyboardEvent('keydown', { key: '0', ctrlKey: true, bubbles: true, cancelable: true });
    d.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  assert.equal(modifiedPrevented, false, 'Ctrl+0 is not intercepted');
  assert.equal(await imageWidth(), naturalWidth, 'Ctrl+0 leaves zoom unchanged');

  // Arrow keys still pan (not switch image) after keyboard zoom, both from stage and from a button.
  const beforeArrow = (await stageState()).left;
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(prev => document.querySelector('.post-image-stage').scrollLeft < prev, {}, beforeArrow);
  assert.equal(await page.$eval('.post-image-count', el => el.textContent), '1 of 2', 'ArrowLeft pans instead of switching image');
  await page.focus('[data-action="close"]');
  const beforeButtonArrow = (await stageState()).left;
  await page.keyboard.press('ArrowRight');
  assert((await stageState()).left > beforeButtonArrow, 'ArrowRight still pans from a button after keyboard zoom');

  // Mouse drag pans smoothly in both axes, updates cursor to grabbing and ends cleanly.
  // Instant scrollTo cancels any remaining compositor animation from the native ArrowLeft scroll above.
  await page.$eval('.post-image-stage', el => el.scrollTo({ left: 0, top: 0, behavior: 'instant' }));
  await page.mouse.move(stageBox.x, stageBox.y);
  await page.mouse.down();
  const duringDrag = await stageState();
  assert.equal(duringDrag.dragging, true, 'mousedown starts drag');
  assert.equal(duringDrag.cursor, 'grabbing', 'active drag shows grabbing cursor');
  const dragX = Math.min(110, Math.floor(duringDrag.maxLeft - duringDrag.left) - 4);
  const dragY = Math.min(75, Math.floor(duringDrag.maxTop - duringDrag.top) - 4);
  assert(dragX >= 40 && dragY >= 40, `image overflows enough to drag in both axes (${dragX}, ${dragY})`);
  await page.mouse.move(stageBox.x - dragX, stageBox.y - dragY, { steps: 6 });
  const movedDrag = await stageState();
  assert(Math.abs((movedDrag.left - duringDrag.left) - dragX) <= 2, `dragged x by ${movedDrag.left - duringDrag.left}px, expected ${dragX}px`);
  assert(Math.abs((movedDrag.top - duringDrag.top) - dragY) <= 2, `dragged y by ${movedDrag.top - duringDrag.top}px, expected ${dragY}px`);
  await page.mouse.up();
  const afterDrag = await stageState();
  assert.equal(afterDrag.dragging, false, 'mouseup ends drag');
  assert.equal(afterDrag.cursor, 'grab', 'cursor returns to grab');

  // Right click and scrollbar-edge clicks must not start drag; blur ends an active drag.
  await page.mouse.click(stageBox.x, stageBox.y, { button: 'right' });
  assert.equal((await stageState()).dragging, false, 'right click does not drag');
  const scrollbarDrag = await page.$eval('.post-image-stage', (el, rightEdge) => {
    el.dispatchEvent(new PointerEvent('pointerdown', {
      pointerId: 99, pointerType: 'mouse', button: 0, buttons: 1,
      clientX: rightEdge + 2, clientY: el.getBoundingClientRect().top + 40, bubbles: true, cancelable: true,
    }));
    return el.classList.contains('is-dragging');
  }, stageBox.rightEdge);
  assert.equal(scrollbarDrag, false, 'clicks outside clientWidth (scrollbar) do not drag');
  await page.mouse.move(stageBox.x, stageBox.y);
  await page.mouse.down();
  assert.equal((await stageState()).dragging, true);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal((await stageState()).dragging, false, 'window blur ends drag');
  await page.mouse.up();
  for (const type of ['pointercancel', 'lostpointercapture']) {
    await page.mouse.move(stageBox.x, stageBox.y);
    await page.mouse.down();
    assert.equal((await stageState()).dragging, true, `active drag before ${type}`);
    await page.$eval('.post-image-stage', (el, type) => {
      el.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', bubbles: true }));
    }, type);
    assert.equal((await stageState()).dragging, false, `${type} ends drag`);
    await page.mouse.up();
  }

  // Plain wheel pans normally without zooming.
  const beforeWheel = await stageState();
  const widthBeforeWheel = await imageWidth();
  await page.mouse.move(stageBox.x, stageBox.y);
  await page.mouse.wheel({ deltaX: 0, deltaY: 120 });
  await page.waitForFunction(prev => document.querySelector('.post-image-stage').scrollTop > prev, {}, beforeWheel.top);
  assert.equal(await imageWidth(), widthBeforeWheel, 'plain wheel scrolls without zooming');

  // Ctrl+wheel zooms around the cursor without letting the browser page zoom.
  const anchor = { x: stageBox.x + 180, y: stageBox.y - 90 };
  const imagePointAt = ({ x, y }) => page.$eval('.post-image-viewer img', (img, p) => {
    const r = img.getBoundingClientRect();
    return [(p.x - r.left) / r.width, (p.y - r.top) / r.height];
  }, { x, y });
  const beforePoint = await imagePointAt(anchor);
  const wheelIn = await page.$eval('.post-image-stage', (el, p) => {
    const ev = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    return ev.defaultPrevented;
  }, anchor);
  assert.equal(wheelIn, true, 'Ctrl+wheel calls preventDefault');
  const zoomedInWidth = await imageWidth();
  assert(Math.abs(zoomedInWidth - Math.round(naturalWidth * 1.5)) <= 1, 'Ctrl+wheel -100px zooms in ~1.5x');
  const afterPoint = await imagePointAt(anchor);
  const afterSize = await page.$eval('.post-image-viewer img', img => [img.width, img.height]);
  afterPoint.forEach((v, i) => assert(Math.abs(v - beforePoint[i]) * afterSize[i] < 3,
    `Ctrl+wheel zoom anchor drifted by ${((v - beforePoint[i]) * afterSize[i]).toFixed(1)}px on ${'xy'[i]}`));

  // Trackpad pinch (small Ctrl+wheel deltas) zooms smoothly in and back out.
  for (let i = 0; i < 4; i++) {
    await page.$eval('.post-image-stage', (el, p) => {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: -15, ctrlKey: true, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }));
    }, anchor);
  }
  assert(await imageWidth() > zoomedInWidth, 'small trackpad Ctrl+wheel steps zoom in');
  for (let i = 0; i < 4; i++) {
    await page.$eval('.post-image-stage', (el, p) => {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 15, ctrlKey: true, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }));
    }, anchor);
  }
  assert(Math.abs(await imageWidth() - zoomedInWidth) <= 2, 'matching opposite trackpad steps return to prior scale');

  // Ctrl+wheel at max scale still prevents browser zoom; zooming way out clears pannable cursor.
  for (let i = 0; i < 8; i++) {
    await page.$eval('.post-image-stage', (el, p) => {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, ctrlKey: true, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }));
    }, anchor);
  }
  const atMaxPrevented = await page.$eval('.post-image-stage', (el, p) => {
    const ev = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    return ev.defaultPrevented;
  }, anchor);
  assert.equal(atMaxPrevented, true, 'Ctrl+wheel at max zoom still prevents browser zoom');
  assert.equal(await imageWidth(), Math.round(naturalWidth * 4), 'Ctrl+wheel clamps at 400%');
  for (let i = 0; i < 12; i++) await page.keyboard.press('-');
  assert.equal((await stageState()).pannable, false, 'zooming smaller than viewport removes grab cursor');
  assert.equal(await page.$eval('.post-image-status', el => el.textContent), '5%. Zoom in to pan.', 'non-overflowing zoomed view updates pan hint');
  const atMinPrevented = await page.$eval('.post-image-stage', (el, p) => {
    const ev = new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    return ev.defaultPrevented;
  }, anchor);
  assert.equal(atMinPrevented, true, 'Ctrl+wheel at min zoom still prevents browser zoom');

  // Key 0 restores Fit and arrow browsing; Esc still closes and restores focus/scroll.
  await page.keyboard.press('0');
  assert.equal(await imageWidth(), fittedWidth, 'key 0 restores Fit');
  assert.equal((await stageState()).pannable, false, 'key 0 clears pannable state');
  await page.keyboard.press('ArrowRight');
  await ready(page);
  assert.equal(await page.$eval('.post-image-count', el => el.textContent), '2 of 2', 'ArrowRight browses again after key 0');
  await close(page, '.post-image-open', scroll);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS keyboard zoom (+/=/-/0/1), Ctrl+wheel/pinch anchor zoom, plain wheel scroll and mouse drag-to-pan');
}
try {
  await checkFitNavigation(390, 844);
  await checkFitNavigation(1440, 900);
  await checkViewerReflow();
  await checkZoomCentre();
  await checkKeyboardWheelAndDrag();
  await checkSingle();
  await checkLoadingAndErrorSwipes();
  await checkNavigation();
  for (const post of noatun) {
    for (const [width, js] of [[390, true], [1440, true], [390, false]]) await checkNoatun(post, width, js);
  }
  for (const [width, height] of [[320, 568], [390, 844], [580, 520], [640, 520], [667, 375], [1280, 900]]) {
    const { page, errors } = await open({ width, height, reduced: true });
    assert.deepEqual(await page.$$eval('.prose [aria-haspopup="dialog"]', imgs => imgs.map(img => img.id)), ['landscape', 'portrait', 'square']);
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
      await checkViewerBounds(page, `${width}×${height} ${selector}`);
      const shortLandscape = width > height && height <= 500;
      assert(await page.$eval('.post-image-nav', (el, shortLandscape) => {
        const nav = el.getBoundingClientRect();
        const zoom = document.querySelector('[data-action="original"]').getBoundingClientRect();
        return Math.abs(nav.left + nav.width / 2 - innerWidth / 2) < 1 &&
          (!shortLandscape && innerWidth <= 640 ? nav.top >= zoom.bottom : nav.left >= zoom.right + (shortLandscape ? 8 : 16) && nav.top === zoom.top);
      }, shortLandscape), 'navigation stays centred and clear of the zoom buttons');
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
      assert.equal(await page.$eval('.post-image-stage', el => el.classList.contains('is-dragging')), false, 'touch uses native scroll, not mouse drag');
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
    const { page, errors } = await open({ fault, reduced: true });
    if (['fail', 'abort', 'timeout'].includes(fault)) await page.$eval('#portrait', (el, fault) => { Object.defineProperty(el, 'currentSrc', { get: () => new URL(`viewer-${fault}.svg`, location.href).href }); }, fault);
    const scroll = await show(page);
    if (fault === 'stale') {
      const pending = n => page.waitForFunction(n => window.decodes.length === n, {}, n);
      await pending(1);
      const loadingWheelPrevented = await page.$eval('.post-image-stage', el => {
        const ev = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
        return ev.defaultPrevented;
      });
      assert.equal(loadingWheelPrevented, true, 'Ctrl+wheel during loading still prevents browser zoom');
      await checkViewerAxe(page);
      await close(page, '#landscape', scroll);
      const reopened = await show(page, '#portrait');
      await pending(2);
      await page.evaluate(() => window.decodes[0].resolve());
      assert(await page.$eval('.post-image-viewer img', el => el.hidden));
      await page.keyboard.press('ArrowRight');
      await pending(3);
      await page.click('[data-action="next"]');
      await pending(4);
      await page.evaluate(() => window.decodes[1].resolve());
      assert(await page.$eval('.post-image-viewer img', el => el.hidden), 'earlier decode cannot reveal a pending image');
      await page.evaluate(() => window.decodes[3].resolve());
      await ready(page);
      await page.evaluate(() => window.decodes[2].reject(new Error('Late decode failure')));
      await selected(page, '#landscape', '1 of 3', 'A caption with <literal> text.');
      await close(page, '#portrait', reopened);
    } else {
      await ready(page);
      await page.click('[data-action="next"]');
      await page.waitForFunction(() => document.querySelector('.post-image-status').textContent.startsWith('Could not load'));
      assert.equal(await page.$eval('.post-image-count', el => el.textContent), '2 of 3');
      assert(await page.$eval('.post-image-viewer img', el => el.hidden && el.alt === 'Tall diagram'));
      assert(await page.$$eval('.post-image-zoom button', buttons => buttons.every(b => b.disabled)));
      assert(await page.$$eval('.post-image-nav button', buttons => buttons.every(b => !b.disabled)));
      if (fault === 'fail') {
        for (const key of ['+', '=', '-', '0', '1']) await page.keyboard.press(key);
        assert(await page.$eval('.post-image-viewer img', el => el.hidden), 'keyboard zoom ignored while broken');
        await checkViewerAxe(page);
        if (shots) await page.screenshot({ path: `${shots}/error.png` });
      }
      if (fault === 'fail') await page.click('[data-action="next"]');
      else await page.keyboard.press('ArrowRight');
      await selected(page, '#square', '3 of 3', 'Square diagram');
      await close(page, '#landscape', scroll);
    }
    assert.deepEqual(errors, []);
    console.log(`PASS ${fault}: ${fault === 'stale' ? 'late success and failure ignored' : 'navigated past broken image'}, focus/scroll restored`);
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
    const source = await page.$eval('.post-image-open', el => el.srcset ? el.src : el.currentSrc || el.src);
    await page.focus('.post-image-open'); await page.keyboard.press('Enter'); await ready(page);
    assert.equal(await page.$eval('.post-image-viewer img', el => el.src), source);
    if (shots) await page.screenshot({ path: `${shots}/real-${path.split('/').pop()}.png` });
    if (path.endsWith('/one-week-at-full-sail.html')) {
      const positions = () => page.$$eval('.post-image-nav button', buttons => buttons.map(b => b.getBoundingClientRect().x));
      const first = await positions();
      assert.equal(await page.$eval('.post-image-count', el => el.textContent), '1 of 14');
      await page.tap('[data-action="previous"]');
      await ready(page);
      assert.equal(await page.$eval('.post-image-count', el => el.textContent), '14 of 14');
      assert.deepEqual(await positions(), first, 'two-digit image numbers must not move either button');
    }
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
