// The cards that open a page of its own, _includes/play-card.html (t1485): nothing is fetched before the click, a computer
// opens the page inside the post, a phone and a browser without JavaScript follow the link, and the page leads back.
//
//   node tools/check/play-card.mjs [base-URL]
//   PLAY_CARD_SCREENSHOT_DIR   optional directory for screenshots
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const post = new URL('2026/12/29/where-does-this-file-belong.html', base).href;
const cards = [
  { page: new URL('assets/thesis/film/', base).href, query: '?play', title: 'Where does this file belong? A film you play' },
  { page: new URL('assets/thesis/talk/', base).href, query: '', title: 'Where does this file belong? The click version' },
];
const phone = { width: 390, height: 844, touch: true };
const shots = process.env.PLAY_CARD_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
  args: ['--no-sandbox', '--disable-audio-output'],
});

async function open({ width = 1440, height = 900, touch = false, js = true } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const asked = [];
  const errors = [];
  page.on('request', request => { if (request.url().includes('/assets/thesis/')) asked.push(request.url()); });
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width, height, hasTouch: touch, isMobile: touch });
  await page.setJavaScriptEnabled(js);
  const response = await page.goto(post, { waitUntil: 'load' });
  assert.equal(response.status(), 200);
  return { context, page, asked, errors };
}

async function show(page, index) {
  const card = (await page.$$('.play-card'))[index];
  await card.evaluate(element => element.scrollIntoView({ behavior: 'instant', block: 'center' }));
  await page.waitForFunction(n => {
    const image = document.querySelectorAll('.play-card')[n].querySelector('img');
    return image.complete && image.naturalWidth > 0;
  }, {}, index);
  return card;
}

// The site scrolls smoothly after Tab, and the last pixels of that can land after a jump: go on when the page stands still.
const settled = page => page.evaluate(() => new Promise(done => {
  let y = NaN;
  let calm = 0;
  const look = () => {
    calm = scrollY === y ? calm + 1 : 0;
    y = scrollY;
    if (calm > 5) done();
    else requestAnimationFrame(look);
  };
  look();
}));

const box = element => element.evaluate(e => {
  const r = e.getBoundingClientRect();
  return [r.x + scrollX, r.y + scrollY, r.width, r.height].map(Math.round);
});
const bare = url => url.split('#')[0];

async function lands(page, card, act) {
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), act()]);
  assert.equal(bare(page.url()), card.page + card.query);
  assert.equal(await page.title(), card.title);
}

const cases = {
  'nothing is fetched before a click': async () => {
    for (const size of [{}, phone]) {
      const { context, page, asked } = await open(size);
      for (const index of cards.keys()) await show(page, index);
      await page.waitForNetworkIdle({ idleTime: 500 });
      assert.deepEqual(asked, []);
      assert.equal(await page.$$eval('.prose iframe', all => all.length), 0);
      await context.close();
    }
  },
  'computer: opens in the post, in the same place, with the keyboard': async () => {
    const { context, page, asked, errors } = await open();
    for (const [index, card] of cards.entries()) {
      const element = await show(page, index);
      const link = await element.$('.play-card-open');
      const before = await box(link);
      assert.ok(Math.abs(before[2] / before[3] - 16 / 9) < 0.02, 'the poster keeps its shape');
      assert.equal(await element.$eval('.play-card-alone a', a => a.href), card.page);
      assert.ok(await element.$eval('.play-card-alone', p => p.offsetHeight > 0));
      await link.hover();
      assert.equal(await link.evaluate(a => getComputedStyle(a).color), 'rgb(255, 255, 255)', 'the label can be read under the mouse');
      if (shots) await element.screenshot({ path: `${shots}/computer-${index}.png` });
      await link.click();
      const frame = await element.waitForSelector('iframe');
      const inside = await frame.contentFrame();
      await inside.waitForFunction(title => document.title === title, {}, card.title);
      assert.equal(bare(inside.url()), card.page + card.query);
      assert.equal(await frame.evaluate(f => f.title), card.title);
      assert.match(await frame.evaluate(f => f.allow), /autoplay.*fullscreen/);
      assert.deepEqual(await box(frame), before, 'nothing jumps');
      assert.ok(await frame.evaluate(f => f === document.activeElement), 'the keyboard goes to the page');
      assert.equal(await element.$('.play-card-open'), null);
      assert.deepEqual([...new Set(asked.map(bare))], cards.slice(0, index + 1).map(c => c.page + c.query), 'only what was clicked');
    }
    assert.deepEqual(errors, []);
    await context.close();
  },
  'computer: Tab and Enter open it, and the wheel over it still scrolls the post': async () => {
    for (const [index, card] of cards.entries()) {
      const { context, page } = await open({ height: 620 });
      const element = await show(page, index);
      const link = await element.$('.play-card-open');
      // one Tab from the last link before the card, with the lower part of the card outside the window
      await link.evaluate(a => {
        const all = [...document.querySelectorAll('a[href], button')].filter(e => e.offsetParent);
        all[all.indexOf(a) - 1].focus({ preventScroll: true });
      });
      await page.keyboard.press('Tab');
      await settled(page);
      assert.ok(await link.evaluate(a => a === document.activeElement), 'Tab reaches the poster');
      assert.notEqual(await link.evaluate(a => getComputedStyle(a).outlineStyle), 'none', 'and the focus shows');
      await element.evaluate(e => scrollTo({ top: scrollY + e.getBoundingClientRect().bottom - innerHeight - 200, behavior: 'instant' }));
      await settled(page);
      await page.keyboard.press('Enter');
      const frame = await element.waitForSelector('iframe');
      const inside = await frame.contentFrame();
      // the film needs WebGL 2; where a browser has none, it says so and offers the click version instead of dead buttons
      await inside.waitForFunction(title => document.title === title && (document.documentElement.dataset.ready === '1' || document.documentElement.classList.contains('trouble')), { timeout: 15000 }, card.title);
      const fallback = await inside.evaluate(() => (document.documentElement.classList.contains('trouble')
        ? { buttons: [...document.querySelectorAll('#start, #skip')].filter(b => b.offsetHeight).length, way: [...document.querySelectorAll('#front a')].filter(a => a.offsetHeight).map(a => a.href) } : null));
      if (fallback) assert.deepEqual(fallback, { buttons: 0, way: [cards[1].page] }, 'a way on without WebGL');
      const edges = await frame.evaluate(f => { const r = f.getBoundingClientRect(); return [r.top, innerHeight - r.bottom, document.querySelector('header')?.getBoundingClientRect().bottom ?? 0].map(Math.round); });
      assert.ok(edges[0] >= edges[2] && edges[1] >= 0, `the whole frame is in the window: ${edges}`);
      const from = await page.evaluate(() => scrollY);
      const area = await frame.boundingBox();
      await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
      await page.mouse.wheel({ deltaY: 300 });
      await page.waitForFunction(y => scrollY > y + 150, { timeout: 5000 }, from);
      await context.close();
    }
  },
  'computer: an open card keeps its shape in a window made narrower': async () => {
    const { context, page } = await open();
    for (const index of cards.keys()) {
      await page.setViewport({ width: 1440, height: 900 });
      const element = await show(page, index);
      await (await element.$('.play-card-open')).click();
      const frame = await element.waitForSelector('iframe');
      for (const [width, height] of [[895, 900], [800, 700], [390, 844], [320, 568]]) {
        await page.setViewport({ width, height });
        const [, , wide, high] = await box(frame);
        const stage = await box(await element.$('.play-card-stage'));
        assert.deepEqual([wide, high], stage.slice(2), 'the frame fills its place');
        assert.ok(width < 480 ? wide === width : wide > width - 60 && wide <= width, `${width} wide: the frame is ${wide}`);
        const expected = width < 768 ? Math.min(height - 64, 576) : wide * 9 / 16;
        assert.ok(Math.abs(high - expected) < 2, `${width} wide: the frame is ${high} high and not ${Math.round(expected)}`);
        assert.ok(await element.$eval('.play-card-alone', p => p.offsetHeight > 0), 'the link to its own page is still there');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} wide: nothing sticks out`);
      }
      if (shots) await element.screenshot({ path: `${shots}/narrowed-${index}.png` });
    }
    await context.close();
  },
  'computer: the Top button does not lie on the buttons of an open page': async () => {
    for (const [width, height] of [[900, 700], [1024, 700], [1440, 900]]) {
      const { context, page } = await open({ width, height });
      const element = await show(page, 1);
      // the upper part of the poster is all that shows; then the frame lands at the bottom of the window
      await element.evaluate(e => scrollTo({ top: scrollY + e.getBoundingClientRect().top - innerHeight + 160, behavior: 'instant' }));
      await page.waitForFunction(() => !document.querySelector('.back-to-top').hidden);
      const poster = await (await element.$('.play-card-open')).boundingBox();
      await page.mouse.click(poster.x + 200, poster.y + 60);
      const frame = await element.waitForSelector('iframe');
      const inside = await frame.contentFrame();
      const scene = () => inside.evaluate(() => [...document.querySelectorAll('.scene')].findIndex(s => s.classList.contains('on')));
      await inside.waitForFunction(() => document.documentElement.dataset.ready === '1');
      const next = await (await inside.waitForSelector('#next')).boundingBox();
      const [from, top] = [await scene(), await page.evaluate(() => scrollY)];
      await page.mouse.click(next.x + next.width / 2, next.y + next.height / 2);
      await inside.waitForFunction(n => [...document.querySelectorAll('.scene')].findIndex(s => s.classList.contains('on')) === n + 1, { timeout: 5000 }, from);
      assert.equal(await page.evaluate(() => scrollY), top, `${width} wide: the post stays where it is`);
      await element.evaluate(e => scrollTo({ top: scrollY + e.getBoundingClientRect().bottom + 200, behavior: 'instant' }));
      await page.waitForFunction(() => !document.querySelector('.back-to-top').hidden, { timeout: 5000 });
      await context.close();
    }
  },
  'computer: Ctrl and a click is left to the browser': async () => {
    const { context, page } = await open();
    const held = await page.$eval('.play-card-open', a => {
      const event = new MouseEvent('click', { ctrlKey: true, bubbles: true, cancelable: true });
      let kept = false;
      addEventListener('click', e => { kept = !e.defaultPrevented; e.preventDefault(); }, { once: true });
      a.dispatchEvent(event);
      return kept && a.isConnected;
    });
    assert.equal(held, true);
    await context.close();
  },
  'phone: the link opens the page, and the page leads back': async () => {
    for (const [index, card] of cards.entries()) {
      const { context, page } = await open(phone);
      const element = await show(page, index);
      assert.ok(await element.$eval('.play-card-alone', p => p.offsetHeight === 0), 'one link is enough');
      if (shots) await element.screenshot({ path: `${shots}/phone-${index}.png` });
      const link = await element.$('.play-card-open');
      await lands(page, card, () => link.tap());
      const back = await page.$$eval('a.home, .home a', all => all.map(a => a.href));
      assert.ok(back.length > 0 && back.every(url => url === post), `leads to ${back}`);
      await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.goBack()]);
      assert.equal(bare(page.url()), post, 'the browser goes back to the post');
      assert.ok(await page.$$eval('.play-card-open', all => all.length === 2 && all.every(a => a.offsetHeight > 0)), 'with both cards as they were');
      await context.close();
    }
  },
  'phone: large text stays off the image': async () => {
    const { context, page } = await open({ ...phone, width: 320, height: 568 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    for (const index of cards.keys()) {
      const element = await show(page, index);
      const [image, label, stage] = await Promise.all(['img', '.play-card-label', '.play-card-stage'].map(async s => box(await element.$(s))));
      assert.ok(Math.abs(image[2] / image[3] - 16 / 9) < 0.03, `the poster keeps its shape: ${image}`);
      assert.ok(label[1] >= image[1] + image[3] - 1, `the words stand under it: ${image} ${label}`);
      assert.ok(label[1] + label[3] <= stage[1] + stage[3] + 1 && label[0] >= stage[0] && label[2] <= stage[2], `and inside the card: ${label} ${stage}`);
      if (shots) await element.screenshot({ path: `${shots}/phone-large-text-${index}.png` });
    }
    await context.close();
  },
  'without JavaScript the poster is a link': async () => {
    for (const [index, card] of cards.entries()) {
      const { context, page } = await open({ js: false });
      const link = (await page.$$('.play-card-open'))[index];
      await lands(page, card, () => link.click());
      await context.close();
    }
  },
  'print: a poster and an address instead': async () => {
    const { context, page } = await open();
    await page.emulateMediaType('print');
    const seen = await page.$$eval('.play-card', all => all.map(card => ({
      stage: card.querySelector('.play-card-stage').offsetHeight,
      alone: card.querySelector('.play-card-alone').offsetHeight,
      poster: card.querySelector('.print-media').offsetHeight > 0,
      wide: Math.round(card.getBoundingClientRect().left - card.previousElementSibling.getBoundingClientRect().left),
      link: card.querySelector('.print-media a').href,
    })));
    const address = card => new URL(new URL(card.page).pathname, 'https://h0bb3.github.io').href;
    assert.deepEqual(seen, cards.map(card => ({ stage: 0, alone: 0, poster: true, wide: 0, link: address(card) })));
    await context.close();
  },
};

let failed = 0;
try {
  for (const [name, run] of Object.entries(cases)) {
    try {
      await run();
      console.log(`PASS ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL ${name}\n${error.stack}`);
    }
  }
} finally {
  await browser.close();
}
if (failed) process.exitCode = 1;
