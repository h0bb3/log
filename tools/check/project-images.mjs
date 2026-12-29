import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = process.argv[2] || 'http://127.0.0.1:18769/log/';
const baseline = process.argv.includes('--baseline');
const shots = process.env.PROJECT_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const waitFor = async (page, fn, ...args) => {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await page.evaluate(fn, ...args)) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for ${fn}`);
};
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--disable-audio-output'] });
try {
  for (const [width, dpr, js, percent = 100] of [[320, 2, true, 200], [390, 3, true, 200], [768, 1, true, 200], [1440, 1, true, 200], [2400, 1, true, 200], [390, 1, true], [390, 2, true], [390, 3, true], [560, 1, true], [561, 1, true], [1000, 1, true], [1001, 1, true], [1440, 1, true], [1440, 2, true], [390, 3, false]]) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({ width, height: 900, deviceScaleFactor: dpr });
    await page.setJavaScriptEnabled(js);
    await page.setCacheEnabled(false);
    if (percent !== 100) await (await page.createCDPSession()).send('Page.setFontSizes', { fontSizes: { standard: 16 * percent / 100, fixed: Math.round(13 * percent / 100) } });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const pending = [], requests = [], errors = [];
    let released = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', request => {
      if (request.resourceType() === 'image') {
        requests.push(request.url());
        if (!released) { pending.push(request); return; }
      }
      request.continue();
    });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await waitFor(page, () => [...document.querySelectorAll('link[rel="stylesheet"]')].every(link => link.sheet));
    const geometry = () => page.$$eval('.bento .tile', tiles => tiles.map(tile => {
      const r = tile.getBoundingClientRect();
      return [r.left, r.top + scrollY, r.width, r.height];
    }));
    const before = await geometry();
    if (!baseline) {
      assert.equal(before.length, 10);
      // The tiles must fill the grid exactly: no lone tile and no hole in the last row (t1445).
      const grid = await page.$eval('.bento', el => {
        const r = el.getBoundingClientRect(), css = getComputedStyle(el);
        return { left: r.left, top: r.top + scrollY, width: r.width, height: r.height, gap: parseFloat(css.columnGap), columns: css.gridTemplateColumns.split(' ').length };
      });
      const filled = before.reduce((sum, [, , w, h]) => sum + (w + grid.gap) * (h + grid.gap), 0) / ((grid.width + grid.gap) * (grid.height + grid.gap));
      assert(Math.abs(filled - 1) < .002, `${width}px ${percent}%: ${before.length} tiles fill ${(filled * 100).toFixed(1)}% of the ${grid.columns}-column grid`);
      // The area alone would count two tiles in one cell as filling two.
      before.forEach(([x, y, w, h], i) => {
        assert(x >= grid.left - 1 && y >= grid.top - 1 && x + w <= grid.left + grid.width + 1 && y + h <= grid.top + grid.height + 1, `${width}px ${percent}%: tile ${i + 1} lies inside the grid`);
        before.slice(0, i).forEach(([x2, y2, w2, h2], j) => assert(x >= x2 + w2 - 1 || x2 >= x + w - 1 || y >= y2 + h2 - 1 || y2 >= y + h - 1, `${width}px ${percent}%: tiles ${j + 1} and ${i + 1} overlap`));
      });
    }
    if (!baseline) {
      assert.equal(await page.$$eval('.bento a', links => links.filter(link => /cliffwing|wingsuit/i.test(link.href + link.textContent)).length), 0, 'unpublished Cliffwing has no project link');
      const liveStat = await page.$$eval('.hero .stats li', items => {
        const item = items.find(li => {
          const label = [...li.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
          return /^live$/i.test(label);
        });
        return item ? item.querySelector('b')?.textContent.trim() : null;
      });
      assert.equal(liveStat, String(before.length), `hero live count (${liveStat}) must match visible project tiles (${before.length})`);
      const liveCards = await page.$$eval('.bento .tile .live', els => els.length);
      assert.equal(liveCards, before.length, `visible Live project badges (${liveCards}) must match project tiles (${before.length})`);
    }
    released = true;
    await Promise.all(pending.map(request => request.continue()));
    const selected = [];
    for (let i = 0; i < before.length; i++) {
      await page.$$eval('.bento .tile', (tiles, i) => tiles[i].scrollIntoView({ behavior: 'instant', block: 'center' }), i);
      await waitFor(page, i => { const img = document.querySelectorAll('.bento img')[i]; return img.complete && img.naturalWidth > 0; }, i);
      const data = await page.$$eval('.bento img', (imgs, i) => {
        const img = imgs[i], rect = img.getBoundingClientRect();
        let sizesWidth = null;
        if (img.sizes) {
          let depth = 0, start = 0;
          const parts = [];
          for (let j = 0; j < img.sizes.length; j++) {
            const ch = img.sizes[j];
            if (ch === '(') depth++;
            else if (ch === ')') depth--;
            else if (ch === ',' && depth === 0) { parts.push(img.sizes.slice(start, j).trim()); start = j + 1; }
          }
          parts.push(img.sizes.slice(start).trim());
          let length = parts.at(-1);
          for (const part of parts) {
            if (part.startsWith('(')) {
              let d = 0, end = -1;
              for (let j = 0; j < part.length; j++) {
                if (part[j] === '(') d++;
                else if (part[j] === ')') { d--; if (d === 0) { end = j; break; } }
              }
              if (end > 0 && matchMedia(part.slice(0, end + 1)).matches) { length = part.slice(end + 1).trim(); break; }
            } else { length = part; break; }
          }
          const probe = document.createElement('div');
          probe.style.cssText = `position:fixed;visibility:hidden;width:${length}`;
          document.documentElement.append(probe);
          sizesWidth = probe.getBoundingClientRect().width;
          probe.remove();
        }
        return { src: img.currentSrc, srcset: img.srcset, sizes: img.sizes, sizesWidth, width: img.getAttribute('width'), height: img.getAttribute('height'), slot: rect.width, alt: img.alt, loading: img.loading, priority: img.fetchPriority, fit: getComputedStyle(img).objectFit };
      }, i);
      assert.equal(data.alt, '');
      assert.equal(data.loading, i === 0 ? 'eager' : 'lazy');
      assert.equal(data.fit, 'cover');
      if (!baseline) {
        assert(Number(data.width) > 0 && Number(data.height) > 0);
        assert(data.sizes);
        assert(Math.abs(data.sizesWidth - data.slot) < 1, `${width}px DPR${dpr} ${percent}%, tile ${i + 1}: sizes (${data.sizesWidth}px) must match its actual grid width (${data.slot}px)`);
        const candidates = data.srcset.split(',').map(part => { const [path, width] = part.trim().split(/\s+/); return { path: new URL(path, base).href, width: parseInt(width) }; });
        const wanted = candidates.find(candidate => candidate.width >= data.slot * dpr - .01) || candidates.at(-1);
        assert.equal(data.src, wanted.path, `${width}px DPR${dpr} ${percent}%, tile ${i + 1}: sizes must match its actual grid width`);
        if (!i) assert.equal(data.priority, 'high');
      }
      selected.push(new URL(data.src).pathname.split('/').pop());
    }
    const after = await geometry();
    before.forEach((rect, i) => rect.forEach((value, j) => assert(Math.abs(value - after[i][j]) < 1, `tile ${i + 1} geometry shifts when images arrive`)));
    await page.$eval('.latest', el => el.scrollIntoView({ behavior: 'instant' }));
    await waitFor(page, () => [...document.querySelectorAll('.latest img')].every(img => img.complete && img.naturalWidth));
    if (!baseline) {
      assert(selected.every(name => name.endsWith('.webp')), `all project tiles should select WebP candidates, got ${selected.join(', ')}`);
      assert.equal(requests.filter(url => url.endsWith('/corecad.jpg')).length, 0, 'CoreCAD tile uses responsive WebP candidates instead of corecad.jpg');
      const links = await page.$$eval('.bento .tile', tiles => Object.fromEntries(tiles.map(tile => {
        const link = tile.querySelector('.actions a.link');
        return [tile.querySelector('h3').textContent.trim(), { url: tile.querySelector('.actions a.btn').href, text: link?.textContent.trim(), href: link?.href }];
      })));
      for (const [name, url, post] of [
        ['CoreCAD', 'https://corecad.vibedit.app/', '2026/12/03/corecad.html'],
        ['Armada', 'https://h0bb3.github.io/armada/', '2026/12/23/twenty-games-for-a-decided-battle.html'],
        ['Wreckwright', 'https://h0bb3.github.io/wreckwright/', '2026/12/24/two-games-i-dont-understand.html'],
        ['T.W.T.P.B.', 'https://h0bb3.github.io/twtpb/', '2026/12/26/the-ending-nobody-found.html'],
      ]) assert.deepEqual(links[name], { url, text: 'Read the story', href: new URL(post, base).href }, name);
      for (const [name, url, source] of [
        ['Armada Fleet', 'https://h0bb3.github.io/armada/fleet/', 'https://github.com/h0bb3/armada/tree/fleet'],
        ['Avatar Studio', 'https://h0bb3.github.io/avatar-studio/', 'https://github.com/h0bb3/avatar-studio'],
      ]) assert.deepEqual(links[name], { url, text: 'Source', href: source }, name);
    }
    if (shots && js && ((width === 390 && dpr === 3) || (width === 1440 && dpr === 1))) {
      await (await page.$('.bento')).screenshot({ path: `${shots}/${width}.png` });
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ width, dpr, js, percent, selected, reservedGeometry: true, webpTiles: !baseline, ok: true }));
    await context.close();
  }
} finally { await browser.close(); }
