import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import puppeteer from 'puppeteer-core';

let server;
let base = process.argv[2] || 'http://127.0.0.1:8765/log/';
if (base === '--site-dir') {
  const root = resolve(process.argv[3]);
  server = createServer(async (req, res) => {
    let file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname.replace(/^\/log/, '')));
    let status = 200;
    try {
      assert(file === root || file.startsWith(root + sep));
      if ((await stat(file)).isDirectory()) file = resolve(file, 'index.html');
      await stat(file);
    } catch { file = resolve(root, '404.html'); status = 404; }
    try {
      const body = await readFile(file);
      const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.xml': 'application/xml' };
      res.writeHead(status, { 'Content-Type': `${types[extname(file)] || 'application/octet-stream'}; charset=utf-8` });
      res.end(body);
    } catch { res.writeHead(500); res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}/log/`;
}
base = base.replace(/\/?$/, '/');
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox'], headless: true });
try {
  const home = await browser.newPage();
  await home.goto(base, { waitUntil: 'domcontentloaded' });
  const latest = await home.$$eval('.latest .card', cards => cards.map(a => a.href));
  assert.equal(latest.length, 3);
  await home.close();
  for (const [width, js] of [[390, false], [1280, false], [390, true], [1280, true]]) {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 844 });
    await page.setJavaScriptEnabled(js);
    for (const path of ['404.html', 'missing/deep/old-post-t200/']) {
      const response = await page.goto(new URL(path, base).href, { waitUntil: 'networkidle2' });
      assert.equal(response.status(), path === '404.html' ? 200 : 404);
      assert.equal(await page.$eval('h1', el => el.textContent), 'Page not found');
      assert.match(await page.title(), /^Page not found/);
      assert.equal(await page.$eval('link[rel=canonical]', el => el.getAttribute('href')), 'https://h0bb3.github.io/log/404.html');
      assert.match(await page.$eval('meta[name=description]', el => el.content), /could not be found/);
      assert.deepEqual(await page.$$eval('main .list a', links => links.map(a => a.href)), latest);
      const links = await page.$$eval('main a', links => links.map(a => a.href));
      assert.equal(links.length, 6);
      assert(await page.$eval('.site-head', el => getComputedStyle(el).position === 'sticky'), 'stylesheet loads at nested address');
      assert(await page.$$eval('main a', links => links.every(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), 'links fit viewport');
      const visited = new Set();
      for (let i = 0; i < 22 && visited.size < 6; i++) {
        await page.keyboard.press('Tab');
        const focus = await page.evaluate(() => {
          const el = document.activeElement;
          return el.matches('main a') ? { href: el.href, outline: getComputedStyle(el).outlineStyle } : null;
        });
        if (focus) { assert.notEqual(focus.outline, 'none'); visited.add(focus.href); }
      }
      assert.equal(visited.size, 6, 'every recovery link is keyboard reachable');
      if (width === 390 && !js && path.includes('missing')) {
        await page.screenshot({ path: process.env.NOT_FOUND_SCREENSHOT || '/tmp/log-not-found.png', fullPage: true });
        for (const href of links) {
          const result = await fetch(href);
          assert.equal(result.status, 200, href);
          await page.goto(href, { waitUntil: 'domcontentloaded' });
          const hash = new URL(href).hash;
          if (hash) assert(await page.$(hash), `fragment exists: ${hash}`);
        }
      }
    }
    console.log(`PASS ${width}px JavaScript ${js ? 'on' : 'off'}: direct and nested 404, links, focus and metadata`);
    await page.close();
  }
} finally {
  await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
}
