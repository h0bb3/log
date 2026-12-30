// tools/check/browser.sh reading-engines, or node tools/check/reading-engines.mjs https://h0bb3.github.io/log/
import assert from 'node:assert/strict';
import { webkit, firefox } from 'playwright-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const url = path => new URL(path, base).href;
const worlds = url('2026/12/10/one-engine-four-worlds.html');
const code = url('2024/07/31/python-and-solana.html');
const missing = url('missing/reader/test.html');
const section = '#scorecard--exact-compute-ledger';

async function read(browser, width) {
  const name = browser.browserType().name();
  const phone = width === 390;
  const page = await browser.newPage({
    viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, isMobile: phone && name !== 'firefox',
  });
  page.setDefaultTimeout(12000);
  const errors = [], players = [], videos = [];
  page.on('pageerror', e => errors.push(page.url() + ' ' + e.message));
  page.on('console', m => {
    if (m.location().url === missing && m.text().includes('404')) return;
    if (m.type() === 'error') errors.push(page.url() + ' ' + m.text());
  });
  page.on('response', r => {
    if (r.status() && r.url().endsWith('.mp4')) videos.push(r.url());
    if (r.status() >= 400 && r.url() !== missing) errors.push(r.status() + ' ' + r.url());
  });
  await page.route('**/*', async route => {
    const target = new URL(route.request().url());
    if (target.origin === base.origin) {
      // Python's local preview lacks Pages' custom error document.
      if (target.href === missing && base.hostname === '127.0.0.1') {
        return route.fulfill({ response: await page.request.get(url('404.html')), status: 404 });
      }
      return route.continue();
    }
    if (target.hostname === 'www.youtube.com') players.push(target.href);
    if (target.hostname === 'api.github.com') return route.fulfill({ json: [] });
    return route.fulfill({ contentType: target.hostname === 'gc.zgo.at' ? 'text/javascript' : 'text/html', body: '' });
  });
  // Observe the bytes handed to the native clipboard without needing clipboard-read permission.
  await page.addInitScript(() => {
    const clip = navigator.clipboard;
    if (!clip?.writeText) return;
    const write = clip.writeText.bind(clip);
    clip.writeText = async value => { await write(value); window.copied = value; };
  });
  const first = selector => page.locator(selector).first();
  const press = selector => first(selector)[phone ? 'tap' : 'click']();
  const fits = async label => {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + ' overflows');
    if (process.env.ENGINE_SHOTS) await page.screenshot({ path: `${process.env.ENGINE_SHOTS}/${name}-${width}-${label}.png` });
  };
  const position = () => page.evaluate(() => Math.round(scrollY));
  const open = 'dialog.post-image-viewer[open]';
  const image = '.prose img[role=button]';
  try {
    await page.goto(base.href);
    await fits('home');
    await page.fill('#archive-filter', 'one engine, four worlds');
    const row = '#archive .list a:visible';
    assert.equal(await page.locator(row).count(), 1);
    await fits('filter');
    await press(row);
    await page.waitForURL(worlds);
    if (phone) await press('[data-post-toc] summary');
    await press(`[data-post-toc] a[href="${section}"]`);
    await page.waitForFunction(hash => {
      const h = document.querySelector(hash);
      const top = h.getBoundingClientRect().top;
      return location.hash === hash && document.activeElement === h &&
        top >= document.querySelector('.site-head').getBoundingClientRect().bottom && top < 150;
    }, section);
    await fits('contents');

    // Keep the fragment but read elsewhere. A second traversal can restore the fragment
    // instead of the reading position, or lose focus before popstate.
    await first(image).evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForFunction(selector => {
      const img = document.querySelector(selector);
      return img.complete && img.naturalWidth > 0;
    }, image);
    const here = await position();
    await press(image);
    await page.waitForSelector(open + ' img:visible');
    await fits('image');
    await page.goBack();
    await page.waitForSelector(open, { state: 'detached' });
    await page.waitForTimeout(500); // allow a delayed smooth fragment jump to show up
    assert.equal(page.url(), worlds + section);
    assert.equal(await position(), here, 'Back keeps the reading position');
    assert(await first(image).evaluate(e => e === document.activeElement));
    const link = page.locator('.prose a[href]').last();
    const focusLink = () => link.evaluate(e => {
      e.scrollIntoView({ block: 'center', behavior: 'instant' });
      e.focus({ preventScroll: true });
    });
    for (const focused of [true, false]) {
      if (focused) await focusLink();
      else await page.evaluate(() => document.activeElement.blur());
      const there = await position();
      await page.goForward();
      await page.waitForSelector(open + ' img:visible');
      await page.waitForTimeout(500);
      assert.equal(await position(), there, 'Forward keeps the position behind the image');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('dialog[open]') && !history.state?.postImageViewer);
      await page.waitForTimeout(500);
      await fits(focused ? 'return' : 'return-unfocused');
      assert.equal(await position(), there, 'Escape keeps the reading position');
      if (focused) assert(await link.evaluate(e => e === document.activeElement), 'Escape returns focus to the link');
      else assert(await page.evaluate(() => document.activeElement === document.body), 'Escape leaves focus off the old heading');
    }

    // Reload on the viewer entry. Back across the spent entry must leave a newly focused link alone.
    await page.goForward();
    await page.waitForSelector(open + ' img:visible');
    await page.reload();
    await page.waitForFunction(() => history.state?.postImageViewerSpent != null);
    await focusLink();
    await page.goBack();
    await page.waitForFunction(() => history.state?.postImageViewerUnder != null);
    await page.waitForTimeout(500);
    assert(await link.evaluate(e => e === document.activeElement), 'Back after reload retains link focus');

    const figure = '[data-cmp-key="reef-c6"] ';
    const choice = figure + '[data-key="normals"]';
    await press(choice);
    await page.waitForSelector(choice + '[aria-pressed=true]');
    await first(figure + '.cmp-knob').press('Shift+ArrowRight');
    await press(figure + '.cmp-link');
    await page.waitForFunction(() => window.copied);
    const shared = await page.evaluate(() => window.copied);
    assert.equal(shared, worlds + '#compare=reef-c6&left=normals&right=biolum&pos=56');
    await page.goto('about:blank');
    await page.goto(shared);
    await page.waitForSelector(choice + '[aria-pressed=true]');
    assert.equal(await first(figure + '.cmp-knob').getAttribute('aria-valuenow'), '56');
    await page.waitForFunction(selector => {
      const fig = document.querySelector(selector);
      const top = fig.getBoundingClientRect().top;
      return top >= document.querySelector('.site-head').getBoundingClientRect().bottom && top < 160 &&
        [...fig.querySelectorAll('.cmp-stage img')].every(e => e.complete && e.naturalWidth);
    }, figure);
    await fits('comparison');

    assert.deepEqual(players, []);
    await press('button.youtube-play');
    await page.waitForSelector('.youtube-player iframe');
    await page.waitForFunction(() => document.activeElement.matches('.youtube-player iframe'));
    assert.deepEqual(players, ['https://www.youtube.com/embed/F2dE0ALp2qs?autoplay=1']);
    await fits('film');
    const next = '.read-next a.card';
    const destination = await first(next).evaluate(a => a.href);
    await press(next);
    await page.waitForURL(destination);
    await page.waitForSelector('article.post');
    await fits('next');

    await press('.site-head a[data-key="4"]');
    await page.waitForURL(url('search.html'));
    await page.fill('#search-query', 'python solana');
    // Typing works during the index fetch, but Enter cannot submit a disabled button.
    await page.waitForSelector('#search-form [type=submit]:enabled');
    assert.equal(await page.inputValue('#search-query'), 'python solana');
    await page.press('#search-query', 'Enter');
    const result = '#search-results h2 a';
    await page.waitForSelector(result + ' mark');
    await fits('search');
    await press(result);
    await page.waitForURL(code);
    await press('.post-code-copy');
    await page.waitForSelector('.post-code-status.is-copied', { state: 'attached' });
    assert.equal(await page.evaluate(() => window.copied), await first('.post-code pre code').textContent());
    await fits('code');
    await page.keyboard.press('Control+k');
    await page.fill('.quick-jump input', 'one engine, four worlds');
    await page.waitForSelector('#jump-results [aria-selected=true] mark');
    await fits('jump');
    await page.keyboard.press('Enter');
    await page.waitForURL(worlds);

    // Both touch browsers put Play in the centre of the poster. Check actual
    // responses (WebKit also announces speculative requests it never sends).
    await page.goto(url('2026/07/19/one-week-at-full-sail.html'));
    const video = first('video[data-autoplay]');
    await video.evaluate(v => v.scrollIntoView({ block: 'center', behavior: 'instant' }));
    if (phone) {
      await page.waitForTimeout(300);
      assert(await video.evaluate(v => v.paused && v.controls && v.poster && !v.currentTime));
      assert.deepEqual(videos, []);
      await video.tap();
    }
    await page.waitForFunction(() => {
      const v = document.querySelector('video[data-autoplay]');
      return !v.paused && v.currentTime > 0;
    });
    if (phone) assert.deepEqual([...new Set(videos)], [await video.evaluate(v => v.src)]);
    await fits('video');

    await page.goto(url('2026/12/29/where-does-this-file-belong.html'));
    const film = url('assets/thesis/film/?play');
    assert(!page.frame({ url: film }));
    await press('.play-card-open');
    if (phone) await page.waitForURL(film);
    else await page.waitForSelector('.play-card iframe');
    const movie = phone ? page : first('.play-card iframe').contentFrame();
    await movie.locator('html[data-ready="1"], html.trouble').waitFor();
    if (await movie.locator('html.trouble').count()) {
      assert.match(await movie.locator('#note').textContent(), /WebGL 2/);
      assert.equal(await movie.locator('#front .other:visible').evaluate(a => a.href), url('assets/thesis/talk/'));
      console.log(name, width, 'WebGL 2 unavailable, click version offered');
    } else {
      // The poster click may already have started playback. Otherwise use Play.
      const begun = movie.locator('html.begun');
      await begun.waitFor({ timeout: 1500 }).catch(async e => {
        if (e.name !== 'TimeoutError') throw e;
        await movie.locator('#start').click();
      });
      // Pause only after the film has advanced. The sound may need a gesture.
      await movie.locator('html.begun #line[style*="scaleX(0."]').waitFor({ state: 'attached' });
      await movie.locator('body').press('k');
      await movie.locator('html.paused').waitFor();
    }
    await fits('card');

    assert.equal((await page.goto(missing)).status(), 404);
    assert.equal(await first('[data-missing-path]').textContent(), new URL(missing).pathname);
    await fits('404');
    await press('.actions .btn');
    await page.waitForURL(base.href);
    assert.deepEqual(errors, []);
    console.log('PASS', name, browser.version(), width);
  } catch (e) {
    console.error(name, width, page.url(), errors, e);
    process.exitCode = 1;
  } finally { await page.close(); }
}

for (const engine of [webkit, firefox]) {
  const browser = await engine.launch();
  try {
    for (const width of [390, 1440]) await read(browser, width);
  } finally { await browser.close(); }
}
