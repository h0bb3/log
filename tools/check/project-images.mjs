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
    // The second tile is the latest post (t1522); the others are the published projects.
    const projects = await page.$$eval('.bento .tile', tiles => tiles.map(tile => !tile.classList.contains('tile-post')));
    const projectCount = projects.filter(Boolean).length;
    if (!baseline) {
      assert.equal(before.length, 11);
      assert.deepEqual(projects.map((project, i) => project ? null : i).filter(i => i !== null), [1], 'the latest post is the second tile');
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
          const label = li.textContent.replace(li.querySelector('b')?.textContent || '', '').trim();
          return /^live$/i.test(label);
        });
        return item ? item.querySelector('b')?.textContent.trim() : null;
      });
      assert.equal(liveStat, String(projectCount), `hero live count (${liveStat}) must match visible project tiles (${projectCount})`);
      const liveCards = await page.$$eval('.bento .tile .live', els => els.length);
      assert.equal(liveCards, projectCount, `visible Live project badges (${liveCards}) must match project tiles (${projectCount})`);
      assert.equal(await page.$$eval('.bento .tile-post .live', els => els.length), 0, 'the post tile is not marked Live');
    }
    released = true;
    await Promise.all(pending.map(request => request.continue()));
    const selected = [];
    for (let i = 0; i < before.length; i++) {
      await page.$$eval('.bento .tile', (tiles, i) => tiles[i].scrollIntoView({ behavior: 'instant', block: 'center' }), i);
      // A post without a picture has a tile without one, and then its card has none either.
      if (!projects[i]) {
        const [tileSrc, cardSrc] = await page.evaluate(i => [document.querySelectorAll('.bento .tile')[i].querySelector('img')?.src ?? null,
          document.querySelector('.latest .card img')?.src ?? null], i);
        if (!baseline) assert.equal(tileSrc, cardSrc, 'the post tile and the first recent card show the same picture, or neither shows one');
        if (!tileSrc) continue;
      }
      await waitFor(page, i => { const img = document.querySelectorAll('.bento .tile')[i].querySelector('img'); return img.complete && img.naturalWidth > 0; }, i);
      const data = await page.$$eval('.bento .tile', (tiles, i) => {
        const img = tiles[i].querySelector('img'), rect = img.getBoundingClientRect();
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
      if (!baseline && !projects[i]) {
        // The post's picture is the one its card further down shows, so it is fetched once.
        const card = await page.$eval('.latest .card', el => ({ href: el.href, src: el.querySelector('img')?.src }));
        assert.equal(data.src, card.src, 'the post tile shows the picture of the first recent card');
        continue;
      }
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
      const links = await page.$$eval('.bento .tile:not(.tile-post)', tiles => Object.fromEntries(tiles.map(tile => {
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
      // The post tile: the newest post of the archive, with the card's date, and a way on to the other posts.
      const post = await page.$eval('.bento .tile-post', tile => ({
        mark: tile.querySelector('.kind .fresh').textContent.trim(), date: tile.querySelector('.kind time').textContent.trim(),
        title: tile.querySelector('h3 a').textContent.trim(), href: tile.querySelector('h3 a').href, read: tile.querySelector('.actions a.btn').href,
        more: tile.querySelector('.actions a.link').getAttribute('href'),
        cut: [...tile.querySelectorAll('.blurb')].some(blurb => blurb.scrollHeight > blurb.clientHeight + 1),
        tracked: tile.querySelectorAll('[data-goatcounter-click]').length,
      }));
      const newest = await page.$eval('#archive .list a', a => a.href);
      const card = await page.$eval('.latest .card', el => ({ href: el.href, title: el.querySelector('h3').textContent.trim(), date: el.querySelector('time').textContent.trim() }));
      assert.deepEqual({ mark: post.mark, href: post.href, read: post.read, title: post.title, date: post.date, more: post.more, tracked: post.tracked },
        { mark: 'Latest post', href: newest, read: newest, title: card.title, date: card.date, more: '#posts', tracked: 0 });
      assert.equal(card.href, newest);
      // Which words it shows is post-previews.mjs's to say (the post's own description, or none).
      assert(!post.cut, `${width}px ${percent}%: the post tile's text is cut`);
    }
    if (shots && js && ((width === 390 && dpr === 3) || (width === 1440 && dpr === 1))) {
      await (await page.$('.bento')).screenshot({ path: `${shots}/${width}.png` });
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ width, dpr, js, percent, selected, reservedGeometry: true, webpTiles: !baseline, ok: true }));
    await context.close();
  }
  // The post's picture changes with every post, so its words must be readable over any picture (t1522).
  // With a white picture behind them, every line is measured against the lightest pixel it is drawn on.
  // Each size is measured with the post's own words and with a long title over a long text, which makes the tile
  // taller than the window on a phone.
  const longTitle = 'One Engine, Four Worlds: Swapping Art Direction with a Single Weight File';
  const longText = 'A long description of forty words or so, the most that a stand-in from the first paragraph of a post may be, written here only to see that the words stay readable when they climb far up over the picture.';
  for (const [width, percent, long] of baseline ? [] : [[390, 100], [320, 200], [768, 100], [1001, 100], [1440, 100]].flatMap(size => [[...size, false], [...size, true]])) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({ width, height: 900, deviceScaleFactor: 1 });
    if (percent !== 100) await (await page.createCDPSession()).send('Page.setFontSizes', { fontSizes: { standard: 16 * percent / 100, fixed: Math.round(13 * percent / 100) } });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.goto(base, { waitUntil: 'load' });
    const tile = await page.$('.bento .tile-post');
    await tile.evaluate(async (el, title, text) => {
      if (title) {
        el.querySelector('h3 a').textContent = title;
        let blurb = el.querySelector('.blurb');
        if (!blurb) { blurb = document.createElement('p'); blurb.className = 'blurb'; el.querySelector('.actions').before(blurb); }
        blurb.textContent = text;
      }
      let img = el.querySelector('img');
      if (!img) { img = document.createElement('img'); img.alt = ''; el.prepend(img); }
      img.removeAttribute('loading');
      img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="#fff"/></svg>');
      await img.decode();
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
    }, long && longTitle, longText);
    const texts = await tile.evaluate(el => {
      const box = el.getBoundingClientRect();
      return [...el.querySelectorAll('.fresh, .kind time, h3 a, .blurb, .actions a.link')].map(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return { name: { fresh: 'fresh', time: 'time', a: node.className || 'h3 a', p: 'blurb' }[node.className === 'fresh' ? 'fresh' : node.localName], color: getComputedStyle(node).color,
          rects: [...range.getClientRects()].map(r => [r.left - box.left, r.top - box.top, r.width, r.height]) };
      });
    });
    // The header and the Top button are drawn over the page: a tile taller than the window is captured in
    // parts, and the header then lay across the mark and was measured in its place.
    await page.addStyleTag({ content: '.tile-post * { color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important; transition: none !important; }'
      + ' .site-head, .back-to-top { visibility: hidden !important; }' });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const data = await tile.screenshot({ encoding: 'base64' });
    const measured = await page.evaluate(async (data, texts) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      const luminance = rgb => rgb.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
      return texts.map(({ name, color, rects }) => {
        const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);
        let worst = Infinity, lightest = null;
        for (const [x, y, w, h] of rects) {
          const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
          const x1 = Math.min(image.width, Math.ceil(x + w)), y1 = Math.min(image.height, Math.ceil(y + h));
          if (x1 <= x0 || y1 <= y0) continue;
          const pixels = context.getImageData(x0, y0, x1 - x0, y1 - y0).data;
          for (let i = 0; i < pixels.length; i += 4) {
            const back = [pixels[i], pixels[i + 1], pixels[i + 2]];
            const text = [r, g, b].map((v, c) => v * a + back[c] * (1 - a));
            const [lighter, darker] = [luminance(text), luminance(back)].sort((a, b) => b - a);
            const ratio = (lighter + .05) / (darker + .05);
            if (ratio < worst) { worst = ratio; lightest = back; }
          }
        }
        return { name, ratio: worst, lightest, lines: rects.length };
      });
    }, data, texts);
    // A post without a description has no text in its tile.
    assert.deepEqual(measured.map(text => text.name), ['fresh', 'time', 'h3 a', 'blurb', 'link'].filter(name => name !== 'blurb' || long || measured.length === 5),
      'mark, date, title, text and link of the post tile');
    for (const text of measured) {
      assert(text.lines > 0 && text.lightest, `${width}px ${percent}%: ${text.name} of the post tile has no line to measure`);
      assert(text.ratio >= 4.5, `${width}px ${percent}%${long ? ' long' : ''}: ${text.name} of the post tile is ${text.ratio.toFixed(2)}:1 over a white picture (on rgb ${text.lightest})`);
    }
    if (shots) await tile.screenshot({ path: `${shots}/post-white-${width}-${percent}${long ? '-long' : ''}.png` });
    console.log(JSON.stringify({ width, percent, long, postTileOverWhite: Object.fromEntries(measured.map(text => [text.name, Math.round(text.ratio * 100) / 100])), ok: true }));
    await context.close();
  }
} finally { await browser.close(); }
