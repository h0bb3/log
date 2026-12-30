// Browser checks for the smaller things a reader met (t1509): nothing in an article moves when its
// scripts arrive, the date line never starts a row with a loose dot, Read next says which series a
// post belongs to and shows its whole picture, no project text ends mid-sentence, a two-part series
// has no list of its two parts, code words stay inside their column and plain measurements are no
// code, and the header links, the tags and the choices of a comparison are taller under a finger.
//
//   node tools/check/reading-details.mjs [base-URL]
//   READING_DETAILS_SCREENSHOT_DIR   optional directory for screenshots
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const at = path => new URL(path, base).href;
const avatarURL = at('2026/12/20/local-open-source-ai-avatar.html');   // contents, a two-part series, code
const sirURL = at('2026/12/23/sir-avatar.html');                       // a comparison with seven choices
const thesisURL = at('2026/12/29/where-does-this-file-belong.html');   // contents, no series; Read next has series parts
const javaURL = at('2020/12/07/test-private-and-protected-methods-in-java.html');
const deepURL = at('2026/07/21/the-deep-end.html');                    // a part of the nine-part series
const shots = process.env.READING_DETAILS_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--no-sandbox', '--disable-audio-output'],
});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// hold: a pattern of own script URLs that are kept back until release() is called.
async function setupPage({ width = 390, height = 844, touch = true, js = true, hold = null } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
  await page.setViewport({ width, height, hasTouch: touch, isMobile: touch });
  await page.setJavaScriptEnabled(js);
  await page.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: 'dark' },
    { name: 'prefers-reduced-motion', value: 'reduce' },
  ]);
  await page.setRequestInterception(true);
  const held = [];
  let holding = !!hold;
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.hostname === 'api.github.com') {
      return req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
        body: '{"total_count":0,"incomplete_results":false,"items":[]}' });
    }
    if (url.hostname === 'gc.zgo.at') return req.respond({ status: 200, contentType: 'text/javascript', body: '' });
    if (url.origin !== base.origin) return req.abort();
    if (holding && hold.test(url.pathname)) return held.push(req);
    return req.continue();
  });
  const release = () => { holding = false; for (const req of held.splice(0)) req.continue(); };
  return { page, errors, release, held };
}
const frames = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
const own = errors => errors.filter(text => !/net::ERR_FAILED|ERR_BLOCKED_BY_CLIENT/.test(text));
const textSize = async (page, percent) => {
  const session = await page.createCDPSession();
  await session.send('Page.setFontSizes', { fontSizes: { standard: 16 * percent / 100, fixed: 13 * percent / 100 } });
};

// Where the parts of an article's top stand, in page coordinates.
const places = page => page.evaluate(() => {
  const place = sel => {
    const el = document.querySelector(sel);
    if (!el || !el.getClientRects().length) return null;
    const r = el.getBoundingClientRect();
    return [r.left, r.top + scrollY, r.width, r.height].map(n => Math.round(n * 10) / 10);
  };
  return {
    meta: place('.post-head .meta'), copy: place('.post-copy-link'), title: place('.post-head h1'),
    contents: place('[data-post-toc]'), text: place('article.post > .prose > :first-child'), foot: place('.post-foot'),
  };
});

try {
  // 1. Nothing moves when the article's scripts arrive (they come after the first paint on a slow phone).
  for (const [width, height, touch] of [[390, 844, true], [1440, 900, false]]) {
    for (const [name, url, hasContents] of [['avatar', avatarURL, true], ['thesis', thesisURL, true], ['java', javaURL, false]]) {
      const { page, errors, release, held } = await setupPage({ width, height, touch, hold: /\/assets\/js\/post-/ });
      page.goto(url).catch(() => {});
      await page.waitForSelector('.post-foot');
      await page.waitForFunction(() => document.fonts.status === 'loaded' && [...document.styleSheets].length > 3);
      await frames(page);
      assert(held.length >= 2, `${name} ${width}: the article scripts were not held back`);
      const before = await places(page);
      const pending = await page.evaluate(() => ({
        inert: !!document.querySelector('[data-post-toc] > details[inert]'),
        hidden: document.querySelector('[data-post-toc]').hidden,
        disabled: document.querySelector('.post-copy-link').disabled,
        links: document.querySelectorAll('[data-post-toc] a').length,
      }));
      assert.equal(pending.disabled, true, `${name} ${width}: Copy link takes clicks before its script is there`);
      assert.equal(pending.links, 0);
      assert.equal(pending.inert, hasContents, `${name} ${width}: the contents box before its script`);
      assert.equal(pending.hidden, !hasContents);
      assert(before.copy, `${name} ${width}: Copy link is not in the page from the start`);
      if (hasContents) assert(before.contents, `${name} ${width}: no room kept for the contents`);
      await shot(page, `load-${name}-${width}-1-before-scripts`);
      release();
      await page.waitForFunction(() => !document.querySelector('.post-copy-link').disabled);
      if (hasContents) await page.waitForSelector('[data-post-toc] nav a');
      await page.waitForFunction(() => document.readyState === 'complete');
      await frames(page);
      const after = await places(page);
      await shot(page, `load-${name}-${width}-2-with-scripts`);
      for (const part of ['meta', 'copy', 'title', 'text']) {
        assert.deepEqual(after[part], before[part], `${name} ${width}: ${part} moved when the scripts arrived (${before[part]} to ${after[part]})`);
      }
      // The closed box is the same box; in the margin (wide) the list opens below its heading and moves no text.
      if (hasContents && width < 1400) assert.deepEqual(after.contents, before.contents, `${name} ${width}: the contents box changed size`);
      if (hasContents) {
        const built = await page.evaluate(() => ({
          inert: !!document.querySelector('[data-post-toc] [inert]'),
          count: document.querySelector('.post-toc-count').textContent,
          links: document.querySelectorAll('[data-post-toc] nav a').length,
        }));
        assert.equal(built.inert, false);
        assert.equal(built.count, ` · ${built.links} sections`);
      }
      assert.deepEqual(own(errors), []);
      await page.close();
    }
  }
  console.log('PASS load: title, Copy link, contents box and text stand still when the scripts arrive, at 390 and 1440 px');

  // 2. The layout's count of headings is the script's, in every post: a wrong count would show a box and take it away.
  {
    const index = await (await fetch(at('search-index.json'))).json();
    const posts = index.posts.map(post => new URL(post.url, base).href);
    assert(posts.length >= 54, `only ${posts.length} posts in the index`);
    const { page } = await setupPage({ touch: false, width: 800, height: 700 });
    let withContents = 0;
    for (const url of posts) {
      const html = await (await fetch(url)).text();
      const count = html.match(/class="post-toc-count"> · (\d+) sections/);
      const expected = count ? Number(count[1]) : 0;
      assert.equal(/data-post-toc hidden/.test(html), !count, `${url}: host and count disagree in the layout`);
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      const built = await page.evaluate(() => document.querySelector('[data-post-toc]').hidden ? 0 : document.querySelectorAll('[data-post-toc] nav a').length);
      assert.equal(built, expected, `${url}: the layout promised ${expected} sections, the script built ${built}`);
      if (expected) withContents++;
    }
    await page.close();
    console.log(`PASS contents: the layout and the script agree in all ${posts.length} posts (${withContents} with a list)`);
  }

  // 3. Without JavaScript neither the empty box nor a dead button shows, and the article keeps its plain layout.
  for (const width of [390, 1440]) {
    const { page } = await setupPage({ width, touch: width < 1000, js: false });
    await page.goto(avatarURL, { waitUntil: 'networkidle2' });
    const state = await page.evaluate(() => ({
      contents: document.querySelector('[data-post-toc]').getClientRects().length,
      copy: document.querySelector('.post-copy').getClientRects().length,
      article: getComputedStyle(document.querySelector('article.post')).display,
    }));
    assert.deepEqual(state, { contents: 0, copy: 0, article: 'block' }, `no JavaScript at ${width} px`);
    await page.close();
  }
  console.log('PASS no JavaScript: no contents box, no Copy link button, plain article layout');

  // 4. The date line: a part that starts a row shows no dot, a part that follows another does.
  for (const [width, percent] of [[390, 100], [320, 200], [1440, 100]]) {
    const { page } = await setupPage({ width, touch: width < 1000 });
    await textSize(page, percent);
    await page.goto(avatarURL, { waitUntil: 'networkidle2' });
    await shot(page, `meta-${width}-${percent}`);
    const meta = await page.evaluate(() => {
      const line = document.querySelector('.post-head .meta');
      const edge = document.querySelector('.post-head h1').getBoundingClientRect().left;
      return [...line.children].map(part => {
        const dot = part.querySelector(':scope > [aria-hidden]:first-child');
        const box = part.getBoundingClientRect();
        const dotBox = dot?.getBoundingClientRect();
        // Seen: the point in the middle of the dot is inside what is left of the row after the cut.
        const seen = dotBox ? !!document.elementFromPoint(dotBox.left + dotBox.width / 2, dotBox.top + dotBox.height / 2)?.closest('.meta') : false;
        // First on its row: its text starts at the title's left edge.
        return { name: part.className || part.tagName, first: Math.abs(box.left + parseFloat(getComputedStyle(part).paddingLeft) - edge) < 1.5, hasDot: !!dot, seen };
      });
    });
    assert(meta.length >= 4, `the date line has ${meta.length} parts`);
    for (const part of meta) {
      if (part.first) assert.equal(part.seen, false, `${width}px ${percent}%: ${part.name} starts a row with a loose dot`);
      else assert.equal(part.seen, true, `${width}px ${percent}%: no dot before ${part.name}, which follows another part on its row`);
    }
    assert(meta.some(part => part.first && part.hasDot) || width >= 1000, `${width}px: no part wrapped, so the test saw nothing`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow <= 0, `${width}px ${percent}%: the page is ${overflow} px too wide`);
    // The button is clear of the title.
    const gap = await page.evaluate(() => document.querySelector('.post-head h1').getBoundingClientRect().top - document.querySelector('.post-copy-link').getBoundingClientRect().bottom);
    assert(gap >= 8, `${width}px ${percent}%: Copy link is ${gap.toFixed(1)} px from the title`);
    await page.close();
  }
  console.log('PASS date line: no row starts with a dot at 390 px, 320 px with 200% text or 1440 px; dots stand between parts');

  // 5. Read next: a card says which series its post is a part of, as the post itself does, and shows its whole picture.
  for (const width of [390, 1440]) {
    const { page } = await setupPage({ width, touch: width < 1000 });
    await page.goto(thesisURL, { waitUntil: 'networkidle2' });
    await page.$eval('.read-next', el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForFunction(() => [...document.querySelectorAll('.read-next .thumb img')].every(img => img.complete && img.naturalWidth));
    await shot(page, `read-next-${width}`);
    const cards = await page.$$eval('.read-next a.card', els => els.map(el => {
      const thumb = el.querySelector('.thumb').getBoundingClientRect();
      return { href: el.href, label: el.querySelector('.card-meta span')?.textContent ?? null, date: el.querySelector('.card-meta time').textContent,
        ratio: thumb.width / thumb.height, inside: thumb.left >= el.getBoundingClientRect().left && thumb.bottom <= el.getBoundingClientRect().bottom + .5 };
    }));
    assert(cards.length >= 2);
    let labelled = 0;
    for (const card of cards) {
      const html = await (await fetch(card.href)).text();
      const position = html.match(/<span class="series-pos">.*?<a href="#post-series">([^<]+)<\/a>(, part \d+ of \d+)<\/span>/s);
      const expected = position ? (position[1] + position[2]).replace(/&amp;/g, '&') : null;
      assert.equal(card.label, expected, `${card.href}: the card's series label`);
      if (expected) labelled++;
      assert(Math.abs(card.ratio - 16 / 9) < .03, `${width}px: the picture of ${card.href} is ${card.ratio.toFixed(2)} wide to high, not 16:9`);
      assert(card.inside, `${width}px: the picture stands outside its card`);
    }
    assert(labelled >= 1, 'no card of a series part to check');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow <= 0);
    await page.close();
  }
  console.log('PASS Read next: cards carry the series and part of their post, and pictures keep 16:9 on a phone too');

  // 6. Project tiles: no text is cut, the small tiles show the short text and the others the full one.
  // wider: the text as a wider system font sets it. CI and readers have other fonts than this machine, and
  // Adwaita Sans and Noto Sans gave the short texts a third line. Nothing may be cut then either.
  for (const [width, percent, touch, wider] of [[390, 100, true], [320, 200, true], [768, 100, true], [1001, 100, false], [1100, 100, false], [1440, 100, false], [2400, 100, false],
    [768, 100, true, true], [1001, 100, false, true], [1024, 100, false, true], [1440, 100, false, true]]) {
    const { page } = await setupPage({ width, height: 900, touch });
    await textSize(page, percent);
    await page.goto(at(''), { waitUntil: 'networkidle2' });
    if (wider) await page.addStyleTag({ content: '.tile .blurb { letter-spacing: .06em; }' });
    await page.$eval('#projects', el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await shot(page, `tiles-${width}-${percent}`);
    const tiles = await page.$$eval('.bento .tile', els => els.map(tile => {
      // The latest post's tile (t1522) has its post's description, or no text at all; the rules for the wording are the projects'.
      const blurb = tile.querySelector('.blurb'), post = tile.classList.contains('tile-post');
      const shown = blurb ? [...blurb.querySelectorAll('span')].filter(span => span.getClientRects().length) : [];
      const body = tile.querySelector('.tile-body').getBoundingClientRect(), box = tile.getBoundingClientRect();
      return { name: tile.querySelector('h3').textContent, post, cut: !!blurb && blurb.scrollHeight > blurb.clientHeight + 1,
        which: blurb?.children.length ? shown.map(span => span.className).join('+') : 'only', text: blurb ? (shown[0] ?? blurb).textContent.trim() : '',
        lines: blurb ? Math.round(blurb.getBoundingClientRect().height / parseFloat(getComputedStyle(blurb).lineHeight)) : 0,
        clear: Math.round(tile.querySelector('.kind').getBoundingClientRect().top - box.top), width: Math.round(box.width), bodyInside: body.top >= box.top - .5 };
    }));
    assert.equal(tiles.filter(tile => !tile.post).length, 10);
    assert.equal(tiles.filter(tile => tile.post).length, 1);
    for (const [i, tile] of tiles.entries()) {
      assert(!tile.cut, `${width}px ${percent}%: the text of ${tile.name} is cut`);
      if (!tile.post) assert(/[.!?]$/.test(tile.text), `${width}px: the text of ${tile.name} does not end a sentence: «${tile.text}»`);
      assert(tile.bodyInside, `${width}px ${percent}%: the text of ${tile.name} is taller than its tile`);
      const widest = Math.max(...tiles.map(t => t.width));
      // One column, and the wide tiles of the other layouts, have the full text.
      const small = tile.which !== 'only' && tile.width < widest * .7 && !(i === 0);
      if (tile.which !== 'only') assert.equal(tile.which, small ? 'blurb-short' : 'blurb-full', `${width}px: ${tile.name} (${tile.width} px of ${widest})`);
      // Two lines in this machine's font and three in a wider one, so the limit is on the text itself, whatever the font.
      if (small) assert(tile.text.length <= 56, `the short text of ${tile.name} is ${tile.text.length} characters: «${tile.text}»`);
      if (small && percent === 100) assert(tile.lines <= 3, `${width}px: the short text of ${tile.name} takes ${tile.lines} lines`);
    }
    if (width === 390) {
      assert(tiles.every(tile => tile.which !== 'blurb-short'), 'a phone shows a short text');
      // The picture keeps room above the first words however long the text is, in any font: the tile's 5rem and the
      // text block's 2.2rem of top padding, and for the first tile its text block's 4rem (it has always shown its whole text).
      for (const [i, tile] of tiles.entries()) assert(tile.clear >= (i ? 110 : 60), `390px: only ${tile.clear} px of ${tile.name}'s picture is above its text`);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow <= 0, `${width}px ${percent}%: the home page is ${overflow} px too wide`);
    await page.close();
  }
  console.log('PASS project tiles: every text is whole at 320 to 2400 px, also in a wider font; small tiles show the short one, a phone the full one');

  // 7. A series of two parts has its other part as a link and no list; a longer one keeps the list.
  {
    const { page } = await setupPage();
    await page.goto(avatarURL, { waitUntil: 'networkidle2' });
    assert.deepEqual(await page.$eval('#post-series', nav => ({ heading: nav.querySelector('.series-heading').textContent.replace(/\s+/g, ' ').trim(),
      details: nav.querySelectorAll('details').length, links: nav.querySelectorAll('.series-links a').length })),
      { heading: 'Building an AI Avatar Part 1 of 2', details: 0, links: 1 });
    await page.$eval('#post-series', el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await shot(page, 'series-two-parts-390');
    await page.goto(deepURL, { waitUntil: 'networkidle2' });
    const long = await page.$eval('#post-series', nav => ({ details: nav.querySelectorAll('details').length, items: nav.querySelectorAll('details li').length }));
    assert.equal(long.details, 1);
    assert(long.items >= 9);
    await page.close();
  }
  console.log('PASS series box: two parts have no «All 2 parts» list, nine parts keep theirs');

  // 8. A code word that breaks over two lines stays inside its text column (a cloned box did not, by up to 6 px).
  for (const url of [avatarURL, new URL('2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html', base).href]) {
    const { page } = await setupPage();
    await page.goto(url, { waitUntil: 'networkidle2' });
    const code = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.prose :not(pre) > code')].filter(el => !el.closest('thead'));
      const out = [];
      for (const el of all) {
        let block = el.parentElement;
        while (getComputedStyle(block).display.startsWith('inline')) block = block.parentElement;
        const right = block.getBoundingClientRect().right - parseFloat(getComputedStyle(block).paddingRight);
        const over = Math.max(...[...el.getClientRects()].map(rect => rect.right)) - right;
        if (over > 0.5) out.push(`${el.textContent} by ${over.toFixed(1)}px`);
      }
      // A plain measurement (40 ms, +46 min/min, 1/15 = 6.7%) or a quoted word is ordinary text, not code.
      const plain = all.map(el => el.textContent).filter(text =>
        /^[+\-−~<>=≥≤]*\s*[\d.,–\-\/ =%]+\s*(ms|s|min\/min|GB|MB|LUFS|dBTP|dBFS|LU|°|%|frames?)?$/.test(text) || /^["“].*["”]$/.test(text));
      return { count: all.length, broken: all.filter(el => el.getClientRects().length > 1).length, out, plain };
    });
    if (url === avatarURL) assert.deepEqual(code.plain, [], 'measurements and quoted words set as code');
    assert(code.count > 20 && code.broken > 0, `${url}: has code words, some on two lines`);
    assert.deepEqual(code.out, [], `${url}: code words inside their column`);
    await page.close();
  }
  console.log('PASS inline code: a code word on two lines stays inside its text column; measurements are ordinary text');

  // 9. Under a finger: the header's links, the tags and the choices of a comparison.
  {
    const { page } = await setupPage();
    await page.goto(at('tags.html'), { waitUntil: 'networkidle2' });
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
    // What a tap lands on, in a column through the middle of a control.
    const reach = (selector, index = 0) => page.evaluate((selector, index) => {
      const el = document.querySelectorAll(selector)[index];
      const box = el.getBoundingClientRect();
      const x = box.left + box.width / 2;
      let top = box.top, bottom = box.bottom;
      while (top > 0 && document.elementFromPoint(x, top - 1) === el) top--;
      while (bottom < innerHeight && document.elementFromPoint(x, bottom) === el) bottom++;
      return { height: Math.round(bottom - top), drawn: Math.round(box.height) };
    }, selector, index);
    for (const [name, selector] of [['Search posts', '.site-head nav a[data-key="4"]'], ['tags', '.site-head nav a[data-key="3"]'], ['theme', '.theme-toggle']]) {
      const hit = await reach(selector);
      assert(hit.height >= 40, `the header's ${name} takes a finger on only ${hit.height} px of height`);
    }
    const cloud = await page.$$eval('.cloud a, ul.tags a', els => els.length);
    assert(cloud > 40);
    const tag = await reach('.tags a', 5);
    assert(tag.height >= tag.drawn + 6 && tag.height >= 32, `a tag is ${tag.drawn} px high and takes a finger on ${tag.height} px`);
    // Two neighbours in a row share the gap between them: its middle belongs to one of them.
    const between = await page.$$eval('.tags a', els => {
      const pair = els.map((el, i) => [el, els[i + 1]]).find(([a, b]) => b && Math.abs(a.getBoundingClientRect().top - b.getBoundingClientRect().top) < 1);
      const [a, b] = pair.map(el => el.getBoundingClientRect());
      return [-1, 0, 1].map(dx => pair.includes(document.elementFromPoint((a.right + b.left) / 2 + dx, a.top + a.height / 2)));
    });
    assert(between.every(Boolean), `the gap between two tags belongs to neither (${between})`);
    // No tag's target reaches into its neighbour.
    const owners = await page.$$eval('.tags a', els => els.slice(0, 30).every(el => {
      const box = el.getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === el;
    }));
    assert(owners, 'the middle of a tag belongs to another tag');
    await shot(page, 'tags-390');

    // The small link beside a tile's button takes a finger on the height of its row, and the button stays its own (t1522).
    await page.goto(at(''), { waitUntil: 'networkidle2' });
    await page.$eval('.tile-post .actions', el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const more = await reach('.tile-post .actions a.link');
    assert(more.height >= more.drawn + 10 && more.height >= 30, `«More posts» is ${more.drawn} px high and takes a finger on ${more.height} px`);
    const own = await page.$$eval('.tile .actions a', els => els.filter(el => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const box = el.getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) !== el;
    }).map(el => el.textContent.trim()));
    assert.deepEqual(own, [], 'the middle of a tile\'s button or link belongs to something else');

    await page.goto(sirURL, { waitUntil: 'networkidle2' });
    await page.$eval('.cmp', el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const choice = await reach('.cmp .cmp-tabs > button', 2);
    assert(choice.drawn >= 29 && choice.height >= 33, `a comparison choice is ${choice.drawn} px high and takes a finger on ${choice.height} px`);
    // Every choice's label is shown whole on the picture.
    const keys = await page.$$eval('.cmp:first-of-type .cmp-tabs > button', els => els.length);
    assert(keys >= 5);
    for (let i = 0; i < keys; i++) {
      await page.evaluate(i => document.querySelectorAll('.cmp')[0].querySelectorAll('.cmp-tabs > button')[i].click(), i);
      await page.waitForFunction(i => document.querySelectorAll('.cmp')[0].querySelectorAll('.cmp-tabs > button')[i].getAttribute('aria-pressed') === 'true', {}, i);
      const tags = await page.evaluate(() => [...document.querySelectorAll('.cmp')[0].querySelectorAll('.cmp-tag')].map(tag => ({
        text: tag.textContent, cut: tag.scrollWidth > tag.clientWidth + 1 || tag.scrollHeight > tag.clientHeight + 1,
        share: tag.getBoundingClientRect().width / tag.parentElement.getBoundingClientRect().width })));
      for (const tag of tags) {
        assert(!tag.cut, `the label «${tag.text}» is cut`);
        assert(tag.share <= .47, `the label «${tag.text}» covers ${Math.round(tag.share * 100)}% of the picture's width`);
      }
      if (i === 2) await shot(page, 'comparison-label-390');
    }
    // The longest labels of the site on a narrow phone: three lines hold every one of them.
    await page.setViewport({ width: 375, height: 844, hasTouch: true, isMobile: true });
    await page.goto(at('2026/12/10/one-engine-four-worlds.html'), { waitUntil: 'networkidle2' });
    const count = await page.$$eval('.cmp', els => els.length);
    let tried = 0, longestLabel = 0;
    for (let n = 0; n < count; n++) {
      const buttons = await page.evaluate(n => document.querySelectorAll('.cmp')[n].querySelectorAll('.cmp-tabs > button').length, n);
      for (let i = 0; i < buttons; i++) {
        await page.evaluate((n, i) => document.querySelectorAll('.cmp')[n].querySelectorAll('.cmp-tabs > button')[i].click(), n, i);
        await page.waitForFunction((n, i) => document.querySelectorAll('.cmp')[n].querySelectorAll('.cmp-tabs > button')[i].getAttribute('aria-pressed') === 'true', {}, n, i);
        const labels = await page.evaluate(n => [...document.querySelectorAll('.cmp')[n].querySelectorAll('.cmp-tag')].map(tag => ({ text: tag.textContent, cut: tag.scrollHeight > tag.clientHeight + 1 })), n);
        for (const label of labels) {
          assert(!label.cut, `375 px: the label «${label.text}» of comparison ${n + 1} is cut`);
          longestLabel = Math.max(longestLabel, label.text.length);
        }
        tried++;
      }
    }
    assert(tried >= 8 && longestLabel >= 28, `tried ${tried} choices, the longest label has ${longestLabel} characters`);
    await page.close();
  }
  // With 200% text at 320 px the menu has two rows, and labels have little room on the picture.
  {
    const { page } = await setupPage({ width: 320 });
    await textSize(page, 200);
    await page.goto(at('tags.html'), { waitUntil: 'networkidle2' });
    // Every point of a control in the menu belongs to that control: the theme button's target reached up into Tags.
    const strays = await page.$$eval('.site-head nav a, .theme-toggle', els => els.filter(el => el.getClientRects().length).flatMap(el => {
      const box = el.getBoundingClientRect();
      const out = [];
      for (const fx of [.1, .3, .5, .7, .9]) for (const fy of [.1, .3, .5, .7, .9]) {
        const hit = document.elementFromPoint(box.left + box.width * fx, box.top + box.height * fy);
        if (hit !== el && !el.contains(hit)) out.push(`${el.textContent.trim() || el.className} at ${fx},${fy} is ${hit?.className || hit?.tagName}`);
      }
      return out;
    }));
    assert.deepEqual(strays, [], 'a tap inside one control of the two-row menu lands on another');
    const rows = await page.$$eval('.site-head nav a', els => new Set(els.filter(el => el.getClientRects().length).map(el => Math.round(el.getBoundingClientRect().top))).size);
    assert.equal(rows, 2, 'the menu has two rows at 320 px with 200% text');

    await page.goto(at('2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html'), { waitUntil: 'networkidle2' });
    const figures = await page.$$eval('.cmp', els => els.length);
    assert(figures >= 3);
    let longest = 0;
    for (let n = 0; n < figures; n++) {
      await page.evaluate(n => document.querySelectorAll('.cmp')[n].scrollIntoView({ block: 'center', behavior: 'instant' }), n);
      const labels = await page.evaluate(n => [...document.querySelectorAll('.cmp')[n].querySelectorAll('.cmp-tag')].map(tag => {
        const box = tag.getBoundingClientRect(), stage = tag.parentElement.getBoundingClientRect(), style = getComputedStyle(tag);
        const inner = box.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth);
        return { text: tag.textContent, left: box.left, right: box.right, lines: Math.round(inner / parseFloat(style.lineHeight)),
          inside: box.top >= stage.top && box.bottom <= stage.bottom && box.left >= stage.left && box.right <= stage.right,
          share: box.height / stage.height, middle: stage.left + stage.width / 2 };
      }), n);
      assert.equal(labels.length, 2, `comparison ${n + 1} has two labels`);
      for (const label of labels) {
        assert(label.inside, `comparison ${n + 1}: the label «${label.text}» runs out of the picture`);
        assert(label.lines <= 2, `comparison ${n + 1}: the label «${label.text}» takes ${label.lines} lines`);
        assert(label.share <= .5, `comparison ${n + 1}: the label «${label.text}» is ${Math.round(label.share * 100)}% of the picture's height`);
        longest = Math.max(longest, label.text.length);
      }
      const [a, b] = labels.sort((x, y) => x.left - y.left);
      assert(a.right < a.middle - 4 && b.left > b.middle + 4, `comparison ${n + 1}: the labels keep clear of the divider and of each other`);
      if (n === 2) await shot(page, 'comparison-label-320-200');
    }
    assert(longest >= 20, 'no long label to try');
    await page.close();
  }
  console.log('PASS touch: header links, tags and comparison choices are taller under a finger; comparison labels are whole at 375 and 390 px, two lines at most with large text; a tap in the two-row menu lands where it is put');
} finally {
  await browser.close();
}
