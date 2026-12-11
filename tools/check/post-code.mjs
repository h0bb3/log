import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18772/log/');
const real = new URL('2024/07/31/python-and-solana.html', base).href;
const response = await fetch(real);
assert(response.ok);
const template = await response.text();
const expected = '  Räksmörgås 🦋 <tag>& "quote"\n\tsecond line  \n';
const fixture = `<pre id="plain">${expected.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</pre>
<div class="language-js highlighter-rouge"><div class="highlight"><pre id="rouge"><code><span>first</span>\n  second\n</code></pre></div></div>
<pre id="empty"><code></code></pre><pre id="spaces">  \n</pre>
<pre id="long"><code>${'very_long_line_'.repeat(100)}\n${'    more lines\n'.repeat(70)}</code></pre>
<aside><pre>Excluded aside</pre></aside><div class="cmp"><pre>Excluded comparison</pre></div>`;
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });
const shots = process.env.CODE_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
await browser.defaultBrowserContext().overridePermissions(base.origin, ['clipboard-read', 'clipboard-sanitized-write']);
async function open(width, mode = 'real', js = true, fixturePage = true) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width, height: 844, hasTouch: width < 500, isMobile: width < 500 });
  await page.setJavaScriptEnabled(js);
  await page.evaluateOnNewDocument(mode => {
    if (mode === 'absent') Object.defineProperty(navigator, 'clipboard', { value: undefined });
    if (mode === 'denied') Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } });
    if (mode === 'pending') Object.defineProperty(navigator, 'clipboard', { value: { writeText: text => {
      window.writes = (window.writes || 0) + 1;
      window.written = text;
      return new Promise(resolve => { window.finishCopy = resolve; });
    } } });
  }, mode);
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (request.url().endsWith('/code-fixture.html')) return request.respond({ status: 200, contentType: 'text/html', body: template.replace(/(<div class="prose wrap">)[\s\S]*?(?=<\/div>\s*<footer class="post-foot)/, '$1' + fixture) });
    if (request.url().startsWith('https://api.github.com/')) return request.respond({ status: 200, contentType: 'application/json', body: '[]' });
    request.continue();
  });
  await page.goto(fixturePage ? new URL('code-fixture.html', base).href : real, { waitUntil: 'networkidle2' });
  return { page, errors };
}
const copy = '#plain';
async function clickCode(page, selector, keyboard = false) {
  const button = await page.$(`.post-code:has(${selector}) .post-code-bar button`);
  await button.focus();
  if (keyboard) await page.keyboard.press('Enter');
  else await button.click();
}
try {
  for (const width of [320, 390, 1280]) {
    const { page, errors } = await open(width);
    assert.equal(await page.$$('.post-code-bar button').then(x => x.length), 3);
    await clickCode(page, copy, true);
    await page.waitForFunction(() => document.querySelector('.post-code-status').textContent === 'copied ✓', { timeout: 5000 }).catch(async error => {
      console.log(await page.evaluate(async () => ({ status: document.querySelector('.post-code-status').textContent, focused: document.activeElement.outerHTML, write: (await navigator.permissions.query({ name: 'clipboard-write' })).state })));
      throw error;
    });
    assert.deepEqual(Buffer.from(await page.evaluate(() => navigator.clipboard.readText())), Buffer.from(expected));
    assert(await page.evaluate(() => document.activeElement.matches('.post-code-bar button')));
    for (const selector of ['#rouge', '#long']) {
      await clickCode(page, selector);
      await page.waitForFunction(selector => document.querySelector(selector).parentElement.querySelector('[role=status]').textContent === 'copied ✓', {}, selector);
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await page.$eval(selector, el => el.textContent));
    }
    assert(await page.$$eval('.post-code', hosts => hosts.every(host => {
      const pre = host.querySelector('pre'); const b = host.querySelector('button').getBoundingClientRect();
      const p = pre.getBoundingClientRect(); pre.scrollLeft = pre.scrollWidth;
      return b.bottom <= p.top && b.left >= 0 && b.right <= innerWidth && p.right <= innerWidth && pre.scrollLeft > 0 === (pre.scrollWidth > pre.clientWidth);
    })));
    if (shots) { await page.$eval('#long', el => el.parentElement.scrollIntoView()); await page.screenshot({ path: `${shots}/${width}-long.png` }); }
    await page.waitForFunction(() => [...document.querySelectorAll('.post-code-status')].every(el => el.textContent === ''), { timeout: 5000 });
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px: exact UTF-8 bytes, entities, indentation, repeated blocks, long scroll, keyboard, focus, local status`);
    await page.close();
  }
  for (const mode of ['absent', 'denied']) {
    const { page, errors } = await open(390, mode);
    await clickCode(page, copy, true);
    await page.waitForFunction(() => document.activeElement.id === 'plain');
    assert.equal(await page.evaluate(() => getSelection().getRangeAt(0).toString()), expected);
    assert.match(await page.$eval('.post-code-status', el => el.textContent), /Code selected.*Copy command/);
    await page.keyboard.press('Tab');
    assert(await page.evaluate(() => document.activeElement.matches('.post-code-bar button')));
    assert.deepEqual(errors, []);
    console.log(`PASS ${mode}: selection contains only code, manual instructions, focus and onward Tab`);
    await page.close();
  }
  {
    const { page } = await open(390, 'pending');
    await clickCode(page, copy);
    await clickCode(page, copy);
    assert.equal(await page.evaluate(() => window.writes), 1);
    await page.evaluate(() => window.finishCopy());
    await clickCode(page, copy);
    assert.equal(await page.evaluate(() => window.writes), 2);
    assert.equal(await page.evaluate(() => window.written), expected);
    console.log('PASS repeated pending clicks and retry after completion');
    await page.close();
  }
  for (const js of [true, false]) {
    const { page, errors } = await open(390, 'real', js, false);
    const raw = await page.$$eval('.prose pre code', els => els.map(el => el.textContent));
    assert(raw.length > 1, 'real Rouge code blocks');
    if (js) {
      const buttons = await page.$$('.post-code-bar button');
      assert.equal(buttons.length, raw.length);
      for (let i = 0; i < buttons.length; i++) {
        await buttons[i].click();
        await page.waitForFunction(index => document.querySelectorAll('.post-code-status')[index].textContent === 'copied ✓', {}, i);
        assert.deepEqual(Buffer.from(await page.evaluate(() => navigator.clipboard.readText())), Buffer.from(raw[i]));
      }
    } else {
      assert.equal((await page.$$('.post-code-bar')).length, 0);
      assert(raw.every(text => text.length > 0));
      await page.$eval('.prose pre code', el => { const r = document.createRange(); r.selectNodeContents(el); getSelection().removeAllRanges(); getSelection().addRange(r); });
      assert.equal(await page.evaluate(() => getSelection().getRangeAt(0).toString()), raw[0]);
    }
    assert.deepEqual(errors, []);
    console.log(`PASS real Rouge ${js ? 'clipboard bytes for every block' : 'no-JS readability and selection'}`);
    await page.close();
  }
} finally { await browser.close(); }
