#!/usr/bin/env node
// Copy link for image comparisons (t327). Use a rendered Jekyll site (see AGENTS.md).
// Copies a chosen view, opens the copied address in a new tab at 390 and 1440 px and compares
// pixels, labels, aria-pressed and aria-valuenow with the view that was copied.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8765/log/');
const selected = process.argv[3];
const live = selected === '--live';
const screenshots = process.env.COMPARE_LINK_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });
const paths = {
  single: '2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html',
  dual: '2026/12/10/one-engine-four-worlds.html'
};
const viewports = {
  phone: { width: 390, height: 844, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  desktop: { width: 1440, height: 900 }
};
const scenarios = ['round-trip', 'layout', 'keyboard', 'touch', 'denied', 'no-clipboard', 'unknown-key', 'late-image', 'no-js', 'print'];
assert(!selected || live || scenarios.includes(selected), `unknown scenario: ${selected}`);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  headless: true, args: ['--disable-audio-output'] });

// The state a reader sees in one figure: images (pixels), labels, alt, pressed buttons and slider.
function inspect(index) {
  const figure = document.querySelectorAll('.cmp')[index];
  const side = side => {
    const group = [...figure.querySelectorAll('.cmp-tabs')].find(group => (group.dataset.side || 'left') === side);
    const image = side === 'left' ? figure.querySelector('.cmp-before') : figure.querySelector('.cmp-after, .cmp-stage > img:not(.cmp-before)');
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
    const context = canvas.getContext('2d'); context.drawImage(image, 0, 0, 32, 32);
    let hash = 2166136261;
    for (const value of context.getImageData(0, 0, 32, 32).data) hash = Math.imul(hash ^ value, 16777619);
    const buttons = group ? [...group.querySelectorAll('button[data-src]')] : [];
    return { src: image.currentSrc || image.src, alt: image.alt, hash: hash >>> 0, complete: image.complete && image.naturalWidth > 0,
      label: figure.querySelector(`.cmp-tag.${side}`).textContent, state: group?.dataset.state,
      pressed: buttons.map(button => button.getAttribute('aria-pressed')),
      keys: buttons.map(button => button.dataset.key) };
  };
  return { key: figure.dataset.cmpKey, left: side('left'), right: side('right'),
    pos: figure.querySelector('.cmp-knob').getAttribute('aria-valuenow') };
}

async function open(url, viewport, options = {}) {
  const page = await browser.newPage();
  const errors = [], requests = [], gates = new Set(), held = new Map();
  page.on('pageerror', error => errors.push(`JavaScript: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
  await page.setViewport(viewport);
  await page.setCacheEnabled(false);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  if (options.javaScript === false) await page.setJavaScriptEnabled(false);
  await page.evaluateOnNewDocument(mode => {
    window.copied = [];
    window.compareRejections = [];
    addEventListener('unhandledrejection', event => compareRejections.push(String(event.reason)));
    if (mode === 'none') { try { Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => undefined }); } catch {} return; }
    const clipboard = navigator.clipboard;
    if (!clipboard) return;
    // Record what would be copied; 'denied' rejects like a refused permission.
    clipboard.writeText = async text => {
      if (mode === 'denied') throw new DOMException('Write permission denied.', 'NotAllowedError');
      window.copied.push(text);
    };
  }, options.clipboard || 'ok');
  await page.setRequestInterception(true);
  page.on('request', request => {
    requests.push(request.url());
    if (gates.has(request.url())) held.set(request.url(), request);
    else request.continue().catch(() => {});
  });
  page.gate = url => gates.add(url);
  page.release = async url => {
    for (let i = 0; i < 200 && !held.has(url); i++) await delay(20);
    assert(held.has(url), `expected pending request: ${url}`);
    const request = held.get(url); gates.delete(url); held.delete(url); await request.continue();
  };
  page.requests = requests; page.errors = errors;
  if (options.before) await options.before(page);
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  // Let the first lazy comparison load. A shared link must still scroll itself.
  if (!new URL(url).hash) await page.$eval('.cmp', figure => figure.scrollIntoView({ block: 'center' }));
  return page;
}

const settled = (page, index) => page.waitForFunction(index => {
  const figure = document.querySelectorAll('.cmp')[index];
  return [...figure.querySelectorAll('.cmp-stage img')].every(image => image.complete && image.naturalWidth > 0) &&
    [...figure.querySelectorAll('.cmp-tabs')].every(group => group.dataset.state === 'ready');
}, { timeout: 15000 }, index);
const choose = (page, index, side, key) => page.evaluate((index, side, key) => {
  const figure = document.querySelectorAll('.cmp')[index];
  const group = [...figure.querySelectorAll('.cmp-tabs')].find(group => (group.dataset.side || 'left') === side);
  group.querySelector(`button[data-key="${key}"]`).click();
}, index, side, key);
// Put the slider at an exact percentage with the real pointer (or keys for 0/100).
async function slide(page, index, pct, viewport) {
  const knob = (await page.$$('.cmp-knob'))[index];
  if (pct === 0 || pct === 100) { await knob.focus(); await page.keyboard.press(pct ? 'End' : 'Home'); return; }
  const stage = (await page.$$('.cmp-stage'))[index];
  await stage.evaluate(stage => stage.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const box = await stage.boundingBox();
  const x = box.x + box.width * pct / 100, y = box.y + box.height * .5;
  if (viewport.hasTouch) await page.touchscreen.tap(x, y);
  else { await page.mouse.click(x, y); }
  assert.equal(Number(await knob.evaluate(knob => knob.getAttribute('aria-valuenow'))), pct);
}
async function copy(page, index, how = 'click') {
  const button = (await page.$$('.cmp .cmp-link'))[index];
  assert(button, 'copy link button exists');
  await page.evaluate(() => { copied.length = 0; });
  if (how === 'keyboard') { await button.focus(); await page.keyboard.press('Enter'); }
  else if (how === 'touch') {
    await button.evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const box = await button.boundingBox(); await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  } else await button.click();
}
async function copiedURL(page) {
  await page.waitForFunction(() => copied.length > 0);
  return page.evaluate(() => copied.at(-1));
}
// The restored view must equal the copied one and sit just below the sticky header.
async function restored(url, viewport, expected, index) {
  const page = await open(url, viewport);
  try {
    await settled(page, index);
    await page.waitForFunction(() => document.readyState === 'complete');
    await delay(100);
    const view = await page.evaluate(inspect, index);
    for (const side of ['left', 'right']) {
      for (const field of ['src', 'alt', 'hash', 'label', 'pressed']) assert.deepEqual(view[side][field], expected[side][field], `${side} ${field} restored`);
      assert(view[side].complete || !expected[side].complete);
    }
    assert.equal(view.pos, expected.pos, 'aria-valuenow restored');
    const place = await page.evaluate(index => {
      const header = document.querySelector('.site-head');
      const figure = document.querySelectorAll('.cmp')[index];
      return { header: header.getBoundingClientRect().bottom, top: figure.getBoundingClientRect().top, height: innerHeight };
    }, index);
    assert(place.top >= place.header - 1 && place.top <= place.header + 48, `figure opens below the header (${JSON.stringify(place)})`);
    assert.deepEqual(await page.evaluate(() => compareRejections), []);
    assert.deepEqual(page.errors, []);
    if (screenshots) await page.screenshot({ path: resolve(screenshots, `restored-${expected.key}-${viewport.width}.png`) });
    return view;
  } finally { await page.close(); }
}

// t332: the fallback field is the bar's own last row; the copy link and the hint never move.
const where = (page, index) => page.evaluate(index => {
  const figure = document.querySelectorAll('.cmp')[index];
  const box = el => { if (!el.getClientRects().length) return null; const r = el.getBoundingClientRect(); return { x: r.left, y: r.top + scrollY, bottom: r.bottom + scrollY, width: r.width }; };
  const manual = figure.querySelector('.cmp-link-manual');
  return { link: box(figure.querySelector('.cmp-link')), hint: box(figure.querySelector('.cmp-hint')), bar: box(figure.querySelector('.cmp-bar')),
    manual: box(manual), parent: manual.parentElement.className };
}, index);
async function staysPut(page, index, click) {
  const before = await where(page, index);
  await click();
  await page.waitForFunction(index => !document.querySelectorAll('.cmp-link-manual')[index].hidden, {}, index);
  const after = await where(page, index);
  for (const part of ['link', 'hint']) for (const axis of ['x', 'y']) if (before[part]) {
    assert(Math.abs(after[part][axis] - before[part][axis]) < .5, `${part} keeps its ${axis} when the field opens (${before[part][axis]} → ${after[part][axis]})`);
  }
  assert.equal(after.parent, 'cmp-bar', 'the field belongs to the bar, not the share row');
  assert(after.manual.y >= after.link.bottom - 12, `the field takes its own row below the link ${JSON.stringify(after)}`);
  assert(Math.abs(after.manual.width - after.bar.width) < 1, 'the field row spans the bar');
}

const cases = [];
for (const [vpName, viewport] of Object.entries(viewports)) {
  const add = (scenario, run) => { if (live ? ['round-trip', 'layout'].includes(scenario) : !selected || selected === scenario) cases.push({ name: `${vpName}:${scenario}`, run: () => run(viewport) }); };

  add('round-trip', async viewport => {
    // Single switcher: last figure, a changed layer and the slider at 37 %.
    // Dual switcher: last figure, both layers changed, slider at 0 and then 100 %.
    for (const [type, path, choices, positions] of [
      ['single', paths.single, { left: 'depth' }, [37]],
      ['dual', paths.dual, { left: 'ink', right: 'stylized' }, [0, 100]],
      ['dual-first', paths.dual, { right: 'gouache' }, [37]]]) {
      const page = await open(new URL(path, base).href, viewport);
      try {
        const index = type === 'dual-first' ? 0 : await page.$$eval('.cmp', figures => figures.length - 1);
        await page.$$eval('.cmp', (figures, i) => figures[i].scrollIntoView({ block: 'center' }), index);
        await settled(page, index);
        for (const [side, key] of Object.entries(choices)) { await choose(page, index, side, key); await settled(page, index); }
        for (const pct of positions) {
          await slide(page, index, pct, viewport);
          const expected = await page.evaluate(inspect, index);
          await copy(page, index);
          const url = await copiedURL(page);
          const hash = new URL(url).hash;
          assert.match(hash, new RegExp(`^#compare=${expected.key}&`));
          for (const [side, key] of Object.entries(choices)) assert.match(hash, new RegExp(`&${side}=${key}(&|$)`));
          assert.match(hash, new RegExp(`&pos=${pct}$`));
          assert.equal(new URL(url).pathname, new URL(path, base).pathname);
          await page.waitForFunction(index => document.querySelectorAll('.cmp-link-status')[index].textContent === 'link copied ✓', {}, index);
          assert(await page.$$eval('.cmp-link-manual', all => all.every(label => label.hidden)), 'no manual field after success');
          if (screenshots && pct === positions[0]) await page.screenshot({ path: resolve(screenshots, `copied-${type}-${viewport.width}.png`) });
          if (viewport.hasTouch && pct === positions[0]) {
            const button = (await page.$$('.cmp-link'))[index];
            assert.equal(await button.evaluate(async link => {
              await Promise.all(link.getAnimations().map(animation => animation.finished));
              return getComputedStyle(link).borderTopColor;
            }), 'rgba(0, 0, 0, 0)', 'no lingering hover border on touchscreens');
            await button.evaluate(link => link.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await page.keyboard.press('Tab');
            await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift');
            assert(await button.evaluate(link => {
              const style = getComputedStyle(link), box = link.getBoundingClientRect();
              const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
              return link.matches(':focus-visible') && ring > 0 &&
                [...link.closest('.cmp-bar').querySelectorAll('button[data-src]')].every(tab => {
                  const r = tab.getBoundingClientRect();
                  if (r.right <= box.left - ring || r.left >= box.right + ring) return true;
                  const x = (Math.max(r.left, box.left) + Math.min(r.right, box.right)) / 2;
                  return r.bottom <= box.top - ring && document.elementFromPoint(x, r.bottom - 1) !== link;
                });
            }), `${type}: focus ring and touch target clear the choices`);
            if (screenshots) await page.screenshot({ path: resolve(screenshots, `focus-${type}-${viewport.width}.png`) });
          }
          await restored(url, viewport, expected, index);
        }
        assert.deepEqual(page.errors, []);
      } finally { await page.close(); }
    }
  });

  add('keyboard', async viewport => {
    const page = await open(new URL(paths.single, base).href, viewport);
    try {
      await settled(page, 0);
      const before = await page.evaluate(() => location.href);
      await choose(page, 0, 'left', 'engine'); await settled(page, 0);
      await slide(page, 0, 100, viewport);
      await page.keyboard.down('Shift'); await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Shift');
      await copy(page, 0, 'keyboard');
      const url = await copiedURL(page);
      assert.match(url, /#compare=shark-c5&left=engine&pos=90$/);
      assert.equal(await page.evaluate(() => document.activeElement.className), 'cmp-link', 'focus stays on the button');
      assert.equal(await page.evaluate(() => location.href), before, 'copying and dragging never change the address');
    } finally { await page.close(); }
  });

  // t329: on phones the link shares the last row of choices (no row of its own); wide screens keep it by the hint.
  add('layout', async viewport => {
    for (const path of [paths.single, paths.dual]) {
      const page = await open(new URL(path, base).href, viewport);
      try {
        await settled(page, 0);
        const rows = await page.$$eval('.cmp', figures => figures.map(figure => {
          const link = figure.querySelector('.cmp-link').getBoundingClientRect();
          const groups = figure.querySelectorAll('.cmp-tabs');
          const tabs = [...groups[groups.length - 1].querySelectorAll('button[data-src]')];
          const last = tabs[tabs.length - 1].getBoundingClientRect();
          const hint = figure.querySelector('.cmp-hint').getBoundingClientRect();
          const bar = figure.querySelector('.cmp-bar').getBoundingClientRect();
          return { linkMid: (link.top + link.bottom) / 2, lastTop: last.top, lastBottom: last.bottom, linkRight: link.right, barRight: bar.right,
            linkLeft: link.left, lastRight: last.right, hintMid: (hint.top + hint.bottom) / 2, hintShown: hint.width > 0 };
        }));
        rows.forEach((row, i) => {
          assert(row.linkRight <= row.barRight + 1, `figure ${i}: link inside the bar`);
          if (viewport.width <= 600) {
            assert(!row.hintShown);
            if (row.lastRight + 110 < row.barRight) assert(row.linkMid > row.lastTop && row.linkMid < row.lastBottom, `figure ${i}: link shares the last row ${JSON.stringify(row)}`);
          } else assert(Math.abs(row.linkMid - row.hintMid) < 4, `figure ${i}: link sits on the hint row ${JSON.stringify(row)}`);
        });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal scroll');
        if (screenshots) {
          await page.$eval('.cmp', figure => figure.scrollIntoView({ block: 'start', behavior: 'instant' }));
          await page.screenshot({ path: resolve(screenshots, `layout-${path.includes('four') ? 'dual' : 'single'}-${viewport.width}.png`) });
        }
      } finally { await page.close(); }
    }
  });

  add('touch', async viewport => {
    if (!viewport.hasTouch) return;
    const page = await open(new URL(paths.dual, base).href, viewport);
    try {
      await settled(page, 1);
      await slide(page, 1, 37, viewport);
      await copy(page, 1, 'touch');
      assert.match(await copiedURL(page), /#compare=shark-c5&left=stylized&right=ink&pos=37$/);
      const height = await page.$$eval('.cmp-link', links => {
        const button = links[1], rect = button.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        let pixels = 0;
        for (let y = Math.floor(rect.top) - 12; y < rect.bottom + 12; y++) {
          if (document.elementFromPoint(x, y) === button) pixels++;
        }
        return pixels;
      });
      assert(height >= 44, `touch target is at least 44 px high (got ${height})`);
    } finally { await page.close(); }
  });

  for (const scenario of ['denied', 'no-clipboard']) add(scenario, async viewport => {
    // Single-side bars are one flex row on wide screens; there the field once pushed the link under the choices.
    const single = await open(new URL(paths.single, base).href, viewport, { clipboard: scenario === 'denied' ? 'denied' : 'none' });
    try {
      await settled(single, 0);
      await staysPut(single, 0, () => copy(single, 0));
      assert.deepEqual(await single.evaluate(() => compareRejections), []);
    } finally { await single.close(); }
    const page = await open(new URL(paths.dual, base).href, viewport, { clipboard: scenario === 'denied' ? 'denied' : 'none' });
    try {
      await settled(page, 2);
      assert(await page.$$eval('.cmp-link-manual', all => all.every(label => label.hidden && getComputedStyle(label).display === 'none')), 'manual field hidden until needed');
      await staysPut(page, 2, () => copy(page, 2));
      const state = await page.evaluate(() => {
        const field = document.querySelectorAll('.cmp-link-manual input')[2];
        return { value: field.value, focused: document.activeElement === field,
          selected: field.selectionStart === 0 && field.selectionEnd === field.value.length,
          status: document.querySelectorAll('.cmp-link-status')[2].textContent,
          visible: field.getBoundingClientRect().width > 100 };
      });
      assert.match(state.value, /#compare=deep-c3&left=gouache&right=biolum&pos=50$/);
      // t331: the label matches the mono controls and the field keeps clear of the image.
      const look = await page.evaluate(() => {
        const label = document.querySelectorAll('.cmp-link-manual')[2], field = label.querySelector('input');
        const stage = label.closest('.cmp').querySelector('.cmp-stage');
        return { label: getComputedStyle(label).fontFamily, button: getComputedStyle(label.closest('.cmp').querySelector('.cmp-link')).fontFamily,
          gap: stage.getBoundingClientRect().top - field.getBoundingClientRect().bottom, text: label.firstChild.textContent };
      });
      assert.equal(look.label, look.button, 'manual label uses the control font');
      assert.equal(look.text, 'copy this link:');
      assert(look.gap >= 14, `field keeps clear of the image (${look.gap} px)`);
      assert(state.focused && state.selected && state.visible, `selectable address shown: ${JSON.stringify(state)}`);
      assert.equal(state.status, '');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal scroll');
      if (screenshots) await page.screenshot({ path: resolve(screenshots, `${scenario}-${viewport.width}.png`) });
      assert.deepEqual(await page.evaluate(() => compareRejections), []);
    } finally { await page.close(); }
  });

  add('unknown-key', async viewport => {
    for (const hash of ['#compare=reef-c6&left=bogus&right=ink&pos=37', '#compare=reef-c6&left=../x&pos=500', '#compare=nope&left=ink&pos=37']) {
      const page = await open(new URL(paths.dual, base).href + hash, viewport);
      try {
        await settled(page, 0);
        await page.waitForFunction(() => document.readyState === 'complete');
        await delay(300);
        const view = await page.evaluate(inspect, 0);
        const known = hash.includes('right=ink');
        // The figure's authored images, plus the one valid choice in the first address.
        const allowed = ['albedo', 'biolum', ...(known ? ['moebius'] : [])].map(name => `noatun-g4-c6-${name}.jpg`);
        assert.equal(view.left.pressed[0], 'true', 'unknown left key keeps the default');
        assert.equal(view.right.pressed[known ? 3 : 1], 'true');
        assert.equal(view.pos, hash.includes('pos=37') && !hash.startsWith('#compare=nope') ? '37' : '46');
        const extra = page.requests.filter(url => url.includes('noatun-g4-c6-') && !allowed.some(name => url.endsWith(`/${name}`)));
        assert.deepEqual(extra, [], 'an unknown key requests no extra image');
      } finally { await page.close(); }
    }
  });

  add('late-image', async viewport => {
    const width = viewport.hasTouch ? 720 : 1080;
    const engine = new URL(`assets/img/noatun-g3-c5-engine-${width}.webp`, base).href;
    // A late restored image loses to a newer manual choice …
    let page = await open(new URL(paths.single, base).href + '#compare=shark-c5&left=engine&pos=20', viewport, { before: page => page.gate(engine) });
    try {
      await page.waitForFunction(() => document.querySelector('.cmp .cmp-tabs').dataset.state === 'loading');
      const pending = await page.evaluate(inspect, 0);
      assert.equal(pending.left.pressed[0], 'true', 'active stays on the shown image while pending');
      await copy(page, 0);
      assert.match(await copiedURL(page), /left=gate2&pos=20$/, 'a pending choice is not in the link');
      await choose(page, 0, 'left', 'normals');
      await settled(page, 0);
      await page.release(engine);
      await delay(400);
      const view = await page.evaluate(inspect, 0);
      assert.equal(view.left.pressed[3], 'true'); assert(view.left.src.endsWith(`c5-normal-${width}.webp`));
      assert.equal(view.left.label, 'INPUT · Camera Normals');
    } finally { await page.close(); }
    // … and is shown once it arrives when nobody chose anything else.
    page = await open(new URL(paths.single, base).href + '#compare=shark-c5&left=engine&pos=20', viewport, { before: page => page.gate(engine) });
    try {
      await page.waitForFunction(() => document.querySelector('.cmp .cmp-tabs').dataset.state === 'loading');
      await delay(200); await page.release(engine); await settled(page, 0);
      const view = await page.evaluate(inspect, 0);
      assert.equal(view.left.pressed[1], 'true'); assert.equal(view.left.label, 'ENGINE · PC-Ultra GT'); assert.equal(view.pos, '20');
    } finally { await page.close(); }
  });

  add('no-js', async viewport => {
    const page = await open(new URL(paths.dual, base).href + '#compare=reef-c6&left=ink&pos=10', viewport, { javaScript: false });
    try {
      assert.equal(await page.$$eval('.cmp-link, .cmp-tools, .cmp-share', all => all.length), 0, 'no control without JavaScript');
      assert.equal(await page.$eval('.cmp-knob', knob => knob.getAttribute('aria-valuenow')), '46');
    } finally { await page.close(); }
  });

  add('print', async viewport => {
    const page = await open(new URL(paths.single, base).href, viewport);
    try {
      await settled(page, 0);
      await page.emulateMediaType('print');
      assert(await page.$$eval('.cmp-link, .cmp-tools, .cmp-share', all => all.length > 0 && all.every(node => !node.getClientRects().length)), 'hidden in print');
    } finally { await page.close(); }
  });
}

// t894: comparison chrome and compare.js switch at 37.5rem (600px at 100% text),
// so enlarged text gets the compact bar and shared copy-link row on tablets too.
if (live || !selected || selected === 'layout') cases.push({ name: 'text-size:layout', run: async () => {
  const measure = () => [...document.querySelectorAll('.cmp')].map(figure => {
    const link = figure.querySelector('.cmp-link').getBoundingClientRect();
    const groups = figure.querySelectorAll('.cmp-tabs');
    const tabs = [...groups[groups.length - 1].querySelectorAll('button[data-src]')];
    const last = tabs[tabs.length - 1].getBoundingClientRect();
    const hint = figure.querySelector('.cmp-hint').getBoundingClientRect();
    const bar = figure.querySelector('.cmp-bar').getBoundingClientRect();
    const share = figure.querySelector('.cmp-share');
    const tools = figure.querySelector('.cmp-tools');
    return {
      linkMid: (link.top + link.bottom) / 2, linkWidth: link.width, linkRight: link.right,
      lastTop: last.top, lastBottom: last.bottom, lastRight: last.right, barRight: bar.right,
      hintMid: (hint.top + hint.bottom) / 2, hintShown: hint.width > 0,
      shareParent: share.parentElement.className, toolsShown: getComputedStyle(tools).display !== 'none'
    };
  });
  for (const path of [paths.single, paths.dual]) {
    const page = await open(new URL(path, base).href, { width: 1201, height: 900 }, { clipboard: 'denied' });
    try {
      const client = await page.createCDPSession();
      await settled(page, 0);
      for (const [width, percent, narrow] of [[600, 100, true], [601, 100, false], [768, 100, false], [768, 200, true], [900, 150, true], [901, 150, false], [1200, 200, true], [1201, 200, false]]) {
        const standard = 16 * percent / 100;
        await client.send('Page.setFontSizes', { fontSizes: { standard, fixed: Math.round(13 * percent / 100) } });
        await page.setViewport({ width, height: 900 });
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const rows = await page.evaluate(measure);
        rows.forEach((row, i) => {
          const ctx = `${path} fig ${i} ${width}px ${percent}%`;
          assert(row.linkRight <= row.barRight + 1, `${ctx}: link inside the bar`);
          if (narrow) {
            assert(!row.hintShown, `${ctx}: hint hidden`);
            assert.equal(row.shareParent, 'cmp-tabs', `${ctx}: share moved into last tabs row`);
            assert(!row.toolsShown, `${ctx}: empty tools hidden`);
            if (row.lastRight + row.linkWidth + 8 < row.barRight) {
              assert(row.linkMid > row.lastTop && row.linkMid < row.lastBottom, `${ctx}: link shares last choice row ${JSON.stringify(row)}`);
            }
          } else {
            assert(row.hintShown, `${ctx}: hint shown`);
            assert.equal(row.shareParent, 'cmp-tools', `${ctx}: share sits in tools`);
            assert(Math.abs(row.linkMid - row.hintMid) < 4, `${ctx}: link sits on hint row ${JSON.stringify(row)}`);
          }
        });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${path} ${width}px ${percent}%: no horizontal scroll`);
        if (screenshots && width === 768 && percent === 200) {
          await page.$eval('.cmp', figure => figure.scrollIntoView({ block: 'start', behavior: 'instant' }));
          await page.screenshot({ path: resolve(screenshots, `layout-${path.includes('four') ? 'dual' : 'single'}-768-text-200.png`) });
        }
      }
      // Moving the focused link between rows must not drop keyboard focus, whether text size or width changes (t956).
      const focusStays = async (parent, change) => {
        await change();
        await page.waitForFunction(parent => document.querySelector('.cmp-share').parentElement.className === parent, { timeout: 5000 }, parent);
        assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.cmp-link')), true, `${path}: copy link keeps focus when moved to ${parent}`);
      };
      const text = standard => client.send('Page.setFontSizes', { fontSizes: { standard, fixed: 13 } });
      await page.setViewport({ width: 768, height: 900 });
      await text(16);
      await page.waitForFunction(() => document.querySelector('.cmp-share').parentElement.className === 'cmp-tools');
      await page.focus('.cmp-link');
      await focusStays('cmp-tabs', () => text(32));
      await focusStays('cmp-tools', () => text(16));
      await focusStays('cmp-tabs', () => page.setViewport({ width: 600, height: 900 }));
      // Verify the manual copy fallback keeps the link in place at 768px 200% text too.
      await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
      await page.setViewport({ width: 768, height: 900 });
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await staysPut(page, 0, () => copy(page, 0));
      assert.deepEqual(page.errors, []);
    } finally { await page.close(); }
    // Also verify a cold load that already starts at 768px and 200% text (without a later resize).
    const cold = await open(new URL(path, base).href, { width: 768, height: 900 }, {
      before: async page => {
        const client = await page.createCDPSession();
        await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
      }
    });
    try {
      await settled(cold, 0);
      for (const row of await cold.evaluate(measure)) {
        assert(!row.hintShown && row.shareParent === 'cmp-tabs' && !row.toolsShown, `cold 768px 200%: ${JSON.stringify(row)}`);
      }
      assert.deepEqual(cold.errors, []);
    } finally { await cold.close(); }
  }
} });

try {
  for (const test of cases) {
    try { await test.run(); console.log(JSON.stringify({ result: 'PASS', case: test.name })); }
    catch (error) { process.exitCode = 1; console.error(JSON.stringify({ result: 'FAIL', case: test.name, message: error.message })); }
  }
} finally { await browser.close(); }
