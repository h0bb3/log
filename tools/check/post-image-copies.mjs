#!/usr/bin/env node
// Lighter WebP copies of article images (t1478): which file each screen gets, that `sizes`
// matches the layout, that the picture keeps its box, and that the image viewer,
// sharing and the page without JavaScript still have the originals. Also that
// every film waits for Play on touch screens and starts by itself elsewhere (t1486).
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8765/log/');
const shots = process.env.COPIES_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const wide = 1440, face = [720, 1080];
const sheet = [720, 1088, 1920], layer = [720, 1080, 1296], sail = [720, 1080, 1600];
const posts = [
  { path: '2026/12/20/local-open-source-ai-avatar.html', viewer: 5, share: 'avatar-narrator-hero.jpg', images: {
    'avatar-narrator-hero.jpg': [720, 1080, 1280], 'avatar-ditto-vs-latentsync-post.jpg': [720, 1080, wide],
    'avatar-bass-horn-post.jpg': [720, 1080, wide], 'avatar-mouth-fix-post.jpg': [720, 1080, wide],
    'avatar-square-bug-post.jpg': [720, 1080, wide], 'avatar-two-machines-post.jpg': [720, 1080, wide] } },
  { path: '2026/12/23/sir-avatar.html', viewer: 4, share: 'sir-avatar-hero.jpg', images: {
    'sir-avatar-timeline-post.png': [wide], 'sir-avatar-versions.jpg': [720, 1080, 1624],
    'sir-avatar-face-v30.jpg': face, 'sir-avatar-face-studio.jpg': face, 'sir-avatar-bugs.jpg': [720, 1080, 1624],
    'sir-avatar-jaw-v30.jpg': face, 'sir-avatar-jaw-v29.jpg': face, 'sir-avatar-app.jpg': [720, 1080, 1376] } },
  { path: '2026/07/19/one-week-at-full-sail.html', viewer: 14, share: 'irontide-day1-pair.jpg', images: {
    'irontide-day1-pair.jpg': sail, 'irontide-sailing-spray.jpg': sail, 'irontide-p12-sailing.jpg': sail,
    'irontide-p12-combat.jpg': sail, 'irontide-crew-roster.png': [780], 'irontide-v0-lighthouse.jpg': sail,
    'irontide-altv2-island.jpg': sail, 'irontide-start-menu.jpg': [720, 1080, 1280], 'irontide-sea-cave.jpg': [720, 999],
    'irontide-storm-lighthouses.jpg': sail, 'irontide-port-parchment.jpg': [720, 1080, 1680],
    'irontide-dusk-lighthouse.jpg': sail, 'irontide-hero-lighthouse.jpg': sail, 'irontide-sunset-underway.jpg': sail } },
  { path: '2026/12/03/corecad.html', viewer: 2, share: 'corecad-start.jpg', repeatedPoster: true, images: {
    'corecad-start.jpg': [720, 1080, 1400], 'corecad-agent-at-work.jpg': [720, 1080, 1400] } },
  { path: '2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html', viewer: 4,
    share: 'noatun-neural-quad-c5.jpg', repeatedPoster: true, images: {
    'noatun-neural-quad-c5.jpg': sheet, 'noatun-neural-gbuffers.jpg': sheet,
    'noatun-neural-ablation-c4.jpg': sheet, 'noatun-neural-cfg-c3.jpg': sheet } },
  { path: '2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html', viewer: 2,
    share: 'noatun-g3-c6-neural.jpg', repeatedPoster: true, images: {
    'noatun-g3-c5-gate3.jpg': layer, 'noatun-g3-c5-gate2.jpg': layer, 'noatun-g3-seam-f160-f161.jpg': sheet,
    'noatun-g3-c6-neural.jpg': layer, 'noatun-g3-c6-albedo.jpg': layer, 'noatun-g3-c6-butterfly-5buf.jpg': sheet,
    'noatun-g3-c4-gate3.jpg': layer, 'noatun-g3-c4-gate2.jpg': layer,
    'noatun-g3-c3-gate3.jpg': layer, 'noatun-g3-c3-gate2.jpg': layer } },
];
const views = [
  { width: 390, height: 844, dpr: 1 }, { width: 390, height: 844, dpr: 3 }, { width: 320, height: 568, dpr: 2, text: 200 },
  { width: 768, height: 1024, dpr: 2 }, { width: 1440, height: 900, dpr: 1 }, { width: 1440, height: 900, dpr: 2 },
];
// Posts with looping films, and how many each has.
const films = { '2026/07/19/one-week-at-full-sail.html': 5, '2026/07/22/the-shallows.html': 4, '2026/07/24/the-glass-falls.html': 1,
  '2026/07/27/the-engine-room.html': 2, '2026/07/28/the-agent-points-the-camera.html': 1, '2026/07/29/the-wind-has-an-opinion.html': 2,
  '2026/08/15/the-sea-gets-its-close-up.html': 2, '2026/12/14/dust-protocol-afterlight.html': 1, '2026/12/23/sir-avatar.html': 1 };
const selector = '.prose img:not(.print-poster)';
const name = url => new URL(url, base).pathname.split('/').pop();
const copy = (file, width) => file.replace(/\.\w+$/, `-${width}.webp`);
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--disable-audio-output'] });

async function open(path, { width, height, dpr, text = 100, touch = width < 500 }, { js = true, fail, reduced = true } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (!fail && message.type() === 'error') errors.push(message.text()); });
  await page.setViewport({ width, height, deviceScaleFactor: dpr, isMobile: touch, hasTouch: touch });
  await page.setJavaScriptEnabled(js);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }]);
  if (text !== 100) await (await page.createCDPSession()).send('Page.setFontSizes',
    { fontSizes: { standard: 16 * text / 100, fixed: 13 * text / 100 } });
  const broken = new Set();
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.hostname !== base.hostname) return request.respond({ status: 200, contentType: 'text/javascript', body: '' });
    if (/\/assets\/(img|vid)\//.test(url.pathname)) requests.push(name(url));
    if (broken.has(name(url))) return request.respond({ status: 404, contentType: 'text/plain', body: 'Missing test image' });
    return request.continue();
  });
  await page.goto(new URL(path, base).href, { waitUntil: 'load' });
  return { page, errors, requests, broken, close: () => context.close() };
}

// naturalWidth of an image with srcset follows the descriptor, not the file: decode the file alone.
const pixels = (page, url) => page.evaluate(async url => {
  const image = new Image(); image.src = url; await image.decode();
  return [image.naturalWidth, image.naturalHeight];
}, url);
function checkPixels([width, height], expected, [fullWidth, fullHeight], label) {
  assert.equal(width, expected, `${label}: real width of the copy`);
  assert(Math.abs(height - expected * fullHeight / fullWidth) < 1, `${label}: ratio of the copy, ${width}×${height}`);
}

// Some posters also appear later as a wide sheet or comparison layer.
const imageList = ({ repeatedPoster, share, images }) => [...(repeatedPoster ? [share] : []), ...Object.keys(images)];
async function checkImages(post, view) {
  const { path, images, share } = post;
  const label = `${path} ${view.width}px DPR ${view.dpr} text ${view.text || 100}%`;
  const { page, errors, requests, close } = await open(path, view);
  assert.equal(name(await page.$eval('meta[property="og:image"]', meta => meta.content)), share, `${label}: sharing image`);
  const elements = await page.$$(selector);
  assert.deepEqual(await page.$$eval(selector, all => all.map(img => img.getAttribute('src').split('/').pop())), imageList(post), label);
  for (const element of elements) {
    const reserved = await element.evaluate(img => { const r = img.getBoundingClientRect(); return [r.width, r.height]; });
    await element.evaluate(img => img.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await page.waitForFunction(img => img.complete && img.naturalWidth, {}, element);
    const data = await element.evaluate(async img => {
      await img.decode();
      const parts = img.sizes.split(/, (?=\(|\d)/);
      const matching = parts.map(part => part.match(/^(\(max-width: [\d.]+rem\)) (.+)$/) || [null, null, part])
        .find(([, media]) => !media || matchMedia(media).matches)[2];
      const probe = document.createElement('div');
      probe.style.cssText = `position:absolute;visibility:hidden;width:${matching}`;
      document.body.append(probe);
      const slot = probe.getBoundingClientRect().width; probe.remove();
      const box = img.getBoundingClientRect();
      return { src: img.getAttribute('src'), used: img.currentSrc, slot, box: [box.width, box.height],
        declared: [+img.getAttribute('width'), +img.getAttribute('height')], srcset: img.srcset, lazy: img.loading };
    });
    const file = name(data.src), widths = images[file];
    assert.deepEqual(data.srcset.split(', ').map(entry => entry.split(' ')).map(([url, w]) => [name(url), w]),
      widths.map(width => [copy(file, width), `${width}w`]), `${label}: ${file} copies`);
    assert(Math.abs(data.slot - data.box[0]) <= 1, `${label}: ${file} sizes says ${data.slot}, drawn ${data.box[0]}`);
    // The smallest copy with a pixel for every device pixel, or else the largest. Chromium may round down a hair.
    const needed = data.slot * view.dpr;
    const wanted = widths.find(width => width >= needed * .98) || widths.at(-1);
    assert(name(data.used) === copy(file, wanted), `${label}: ${file} needs ${needed}px, got ${name(data.used)}`);
    // A copy's height is a whole pixel, so its ratio can differ from the original's by a fraction of one.
    assert(data.box.every((side, i) => Math.abs(side - reserved[i]) < .5), `${label}: ${file} moved from ${reserved} to ${data.box}`);
    checkPixels(await pixels(page, data.used), wanted, data.declared, `${label}: ${file}`);
    assert.equal(data.lazy, 'lazy', file);
  }
  assert.deepEqual(requests.filter(file => file in images), [], `${label}: no original is fetched for the page itself`);
  assert(!requests.some(file => file.endsWith('.mp4')), `${label}: no film without playback`);
  if (shots) await page.screenshot({ path: `${shots}/${path.split('/').pop()}-${view.width}-${view.dpr}.png` });

  // The viewer shows the original at its full size, fetched when opened and not before.
  const openers = await page.$$('.post-image-open');
  assert.equal(openers.length, post.viewer, label);
  for (const opener of openers) {
    const file = name(await opener.evaluate(img => img.src));
    assert(!requests.includes(file), `${label}: ${file} fetched before opening`);
    await opener.evaluate(img => img.focus());
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => { const img = document.querySelector('.post-image-viewer[open] .post-image-canvas img'); return img && !img.hidden; });
    await page.click('[data-action="original"]');
    const [shown, size, declared] = await opener.evaluate(opened => {
      const img = document.querySelector('.post-image-viewer .post-image-canvas img');
      return [img.currentSrc, [img.width, img.height, img.naturalWidth, img.naturalHeight], [+opened.getAttribute('width'), +opened.getAttribute('height')]];
    });
    assert.equal(name(shown), file, label);
    assert.deepEqual(size, [...declared, ...declared], `${label}: ${file} at 1:1`);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.post-image-viewer').open);
  }
  assert.deepEqual(errors, [], label);
  console.log(`PASS ${label}: copies, sizes, reserved boxes, originals in the viewer`);
  await close();
}

// Exercise even the layers the budget never requests, including switching back to the initial one.
async function checkStage3({ path }, view) {
  const { page, errors, requests, close } = await open(path, view);
  const figures = await page.$$('.cmp');
  assert.equal(figures.length, 4);
  for (const figure of figures) {
    await figure.evaluate(el => el.scrollIntoView({ block: 'center' }));
    const buttons = await figure.$$('button[data-src]');
    const width = layer.find(w => w >= view.dpr * Math.min(view.width - 40, 928)) || layer.at(-1);
    for (const button of [...buttons.slice(1), buttons[0]]) {
      const file = await button.evaluate(el => { el.click(); return el.dataset.src; });
      await page.waitForFunction(el => el.getAttribute('aria-pressed') === 'true', {}, button);
      const [original, used] = await figure.$eval('.cmp-before', img => [img.src, img.currentSrc]);
      assert.equal(name(original), name(file));
      assert.equal(name(used), copy(name(file), width));
      checkPixels(await pixels(page, used), width, [1296, 720], file);
    }
  }
  assert(!requests.some(file => /^noatun-g3-.*\.jpg$/.test(file)), 'no original for comparison choices');
  assert.deepEqual(errors, []);
  console.log(`PASS Stage 3 ${view.width}px DPR ${view.dpr}: all four comparison switchers use WebP`);
  await close();
}

async function checkChoices(view) {
  const label = `comparison ${view.width}px DPR ${view.dpr}`;
  const { page, requests, broken, close } = await open(posts[1].path, view, { fail: true });
  await page.$eval('.cmp', figure => figure.scrollIntoView({ behavior: 'instant', block: 'center' }));
  const state = () => page.$eval('.cmp', figure => {
    const image = figure.querySelector('.cmp-before'), box = image.getBoundingClientRect();
    return { src: image.getAttribute('src'), used: image.currentSrc, alt: image.alt, label: figure.querySelector('.cmp-tag.left').textContent,
      pressed: figure.querySelector('[aria-pressed="true"]').dataset.key, state: figure.querySelector('.cmp-tabs').dataset.state,
      box: [box.width, box.height] };
  });
  await page.waitForFunction(() => { const image = document.querySelector('.cmp-before'); return image.complete && image.naturalWidth; });
  const first = await state();
  const keys = await page.$$eval('.cmp button[data-src]', buttons => buttons.map(button => button.dataset.key));
  assert.deepEqual(keys, ['studio', 'v5', 'v9', 'v14', 'v19', 'v25']);
  const choose = key => page.$eval(`.cmp button[data-key="${key}"]`, button => button.click());
  const settled = wanted => page.waitForFunction(wanted => document.querySelector('.cmp-tabs').dataset.state === wanted, {}, wanted);
  const width = view.width * view.dpr < 800 ? 720 : 1080;

  const failing = copy('sir-avatar-face-v05.jpg', width);
  broken.add(failing);
  await choose('v5'); await settled('error');
  assert.deepEqual(await state(), { ...first, state: 'error' }, `${label}: a missing copy keeps the last picture`);
  broken.clear();
  for (const key of [...keys.slice(1), 'studio']) {
    await choose(key); await settled('ready');
    const now = await state();
    const choice = await page.$eval(`.cmp button[data-key="${key}"]`, ({ dataset }) => ({ ...dataset }));
    assert.deepEqual({ ...now, used: name(now.used) }, { src: now.src, used: copy(name(choice.src), width), alt: choice.alt,
      label: choice.label, pressed: key, state: 'ready', box: first.box }, label);
    checkPixels(await pixels(page, now.used), width, [1080, 720], `${label}: ${key}`);
    assert.equal(name(now.src), name(choice.src), label);
  }
  assert(!requests.some(file => /-face-.*\.jpg$/.test(file)), `${label}: only copies are fetched`);
  console.log(`PASS ${label}: every choice, missing copy and retry`);
  await close();
}

async function checkFilms([path, count], view, touch) {
  const label = `${path} films ${view.width}px ${touch ? 'touch' : 'mouse'}`;
  const { page, errors, requests, close } = await open(path, view, { reduced: false });
  assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), touch, label);
  const elements = await page.$$('.prose video[data-autoplay]');
  assert.equal(elements.length, count, label);
  const fetched = () => requests.filter(file => file.endsWith('.mp4'));
  const playing = film => page.waitForFunction(film => !film.paused && film.currentTime > 0, {}, film);
  const show = film => film.evaluate(film => film.scrollIntoView({ behavior: 'instant', block: 'center' }));
  for (const film of elements) {
    await show(film);
    if (!touch) { await playing(film); continue; }
    await new Promise(resolve => setTimeout(resolve, 600));
    assert(await film.evaluate(film => film.paused && film.controls && film.poster), `${label}: waits for Play with its poster`);
  }
  if (touch) {
    assert.deepEqual(fetched(), [], `${label}: no film before Play`);
    const last = elements.at(-1);
    await last.evaluate(film => film.play());
    await playing(last);
    assert.equal(new Set(fetched()).size, 1, `${label}: only the chosen film`);
  }
  assert.deepEqual(errors, [], label);
  if (shots) { await show(elements[0]); await page.screenshot({ path: `${shots}/film-${path.split('/').pop()}-${view.width}.png` }); }
  console.log(`PASS ${label}: ${touch ? 'none before Play, then only that one' : 'each starts by itself'}`);
  await close();
}

try {
  // Independent pages; two at a time keeps the timing of lazy loading ordinary.
  const jobs = [...posts.flatMap(post => views.map(view => () => checkImages(post, view))),
    ...[views[0], views[1], views[4]].map(view => () => checkChoices(view)),
    ...[views[0], views[1], views[5]].map(view => () => checkStage3(posts.find(post => post.path.includes('stage-3')), view)),
    ...Object.entries(films).flatMap(post => [() => checkFilms(post, views[1], true), () => checkFilms(post, views[4], false)]),
    () => checkFilms(Object.entries(films).at(-1), { width: 844, height: 390, dpr: 3, touch: true }, true),
    ...posts.map(post => async () => {
      const { page, close } = await open(post.path, views[1], { js: false });
      assert.equal(await page.$$eval(selector, all => all.filter(img => img.getAttribute('src') && img.srcset).length), imageList(post).length);
      assert.equal((await page.$$('.post-image-viewer')).length, 0);
      console.log(`PASS ${post.path} without JavaScript: ordinary images with originals as fallback`);
      await close();
    })];
  await Promise.all([0, 1].map(async () => { while (jobs.length) await jobs.shift()(); }));
} finally { await browser.close(); }
