// Exercise the shared header and page width on every published article. Code
// blocks and tables can have their own scrollers without widening the page.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-audio-output'] });
try {
  const page = await browser.newPage();
  const client = await page.createCDPSession();
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.hostname === 'api.github.com') return request.respond({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"total_count":0,"incomplete_results":false,"items":[]}' });
    if (url.hostname === 'gc.zgo.at') return request.respond({ contentType: 'text/javascript', body: '' });
    return request.continue();
  });

  const mobile = [320, 360, 361, 375, 390];
  const home = [...mobile, 720, 721, 754, 768, 912, 940, 1024, 1440, 1920];
  let checks = 0;
  const response = await page.goto(base.href);
  assert(response.ok(), `home: HTTP ${response.status()}`);
  const posts = await page.$$eval('#archive .list a', links => links.map(a => a.href));
  assert(posts.length > 0, 'expected article links in the archive');
  const pages = ['', 'tags.html', 'search.html?q=noatun', 'search.html?q=misattribution', 'search.html?series=iron-tide', '404.html', ...posts];
  for (const path of pages) {
    const isHome = path === '';
    if (!isHome) {
      const response = await page.goto(new URL(path, base).href);
      assert(response.ok(), `${path}: HTTP ${response.status()}`);
      if (path.startsWith('search.html')) await page.waitForSelector('#search-results li');
    }
    for (const percent of isHome ? [150, 200, 100, 225, 250] : [150, 200]) {
      // Real browser defaults affect both layout and relative media queries.
      const standard = 16 * percent / 100;
      await client.send('Page.setFontSizes', { fontSizes: { standard, fixed: Math.round(13 * percent / 100) } });
      // Both sides of the switch to a two-row menu, for this text size.
      const menu = [19, 19.5].map(rem => rem * standard);
      for (const width of isHome ? [...home, ...menu] : mobile) {
        await page.setViewport({ width, height: 844 });
        const run = `${page.url()} ${width}px ${percent}%`;
        const errors = await page.evaluate(checkLayout, { isHome, standard });
        assert.deepEqual(errors, [], `${run}: ${errors.join(', ')}`);
        checks++;
      }
    }
  }
  console.log(`PASS reflow: ${checks} views on ${pages.length} pages, including projects, archive and year jumps`);
} finally {
  await browser.close();
}

function checkLayout({ isHome, standard }) {
  const root = document.documentElement;
  const issues = [];
  if (getComputedStyle(root).fontSize !== `${standard}px`) issues.push('wrong browser text size');
  if (root.scrollWidth > root.clientWidth) issues.push(`scrollWidth ${root.scrollWidth} > ${root.clientWidth}px`);
  // A clipped link or control could escape a document width check.
  const header = document.querySelector('.site-head');
  const controls = [...header.querySelectorAll('a, button')].filter(el => el.offsetWidth);
  if (controls.length < 6) issues.push('missing brand, navigation link or theme toggle');
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if (r.left < 0 || r.right > root.clientWidth || el.scrollWidth > el.clientWidth) issues.push(`clipped control ${el.href || el.className}`);
  }
  // The search icon follows the text, and never ends up alone on a second row (t833).
  const nav = controls.filter(el => !el.matches('.brand'));
  const icon = header.querySelector('nav svg');
  const { width: iconWidth, height: iconHeight } = icon.getBoundingClientRect();
  const text = parseFloat(getComputedStyle(icon.parentElement).fontSize);
  if (iconWidth < text - .1 || iconHeight < text - .1) issues.push(`search icon ${iconWidth}×${iconHeight}px beside ${text}px text`);
  if (root.clientWidth >= 19.5 * standard) {
    const middles = nav.map(el => { const r = el.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
    if (Math.max(...middles) - Math.min(...middles) > 4) issues.push('menu controls on more than one row');
  }
  if (isHome) {
    // Columns follow the text size as well as the width (t835).
    const columns = getComputedStyle(document.querySelector('.bento')).gridTemplateColumns.split(' ').length;
    const expected = innerWidth <= 35 * standard ? 1 : innerWidth <= 62.5 * standard ? 2 : 4;
    if (columns !== expected) issues.push(`${columns} project columns, expected ${expected}`);
    if (standard === 16 && [320, 390, 1440].includes(innerWidth)) {
      const brand = header.querySelector('.brand').getBoundingClientRect();
      if (controls.some(el => el.getBoundingClientRect().top >= brand.bottom)) issues.push('normal menu wrapped');
    }
    for (const selector of ['#projects', '#archive', '#year-2021']) {
      const target = document.querySelector(selector);
      target.scrollIntoView({ block: 'start', behavior: 'instant' });
      const top = target.getBoundingClientRect().top;
      const bottom = header.getBoundingClientRect().bottom;
      // Keep the entire 5px focus outline visible.
      if (top < bottom + 5 || top >= innerHeight) issues.push(`${selector} at ${top}px, header ends at ${bottom}px`);
    }
  }
  return issues;
}
