import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18769/log/');
const indexURL = new URL('search-index.json', base).href;
const searchURL = new URL('search.html', base).href;
const tagsURL = new URL('tags.html', base).href;
const actual = await (await fetch(indexURL)).json();
assert.equal(actual.version, 1);
assert(actual.posts.length > 10);
for (const entry of actual.posts) {
  const url = new URL(entry.url, base);
  assert.equal(url.origin, base.origin);
  assert(url.pathname.startsWith(base.pathname));
  assert(!url.pathname.includes('/log/log/'));
  const response = await fetch(url);
  assert.equal(response.status, 200, url.href);
  await response.body?.cancel();
}
const fixture = process.env.SEARCH_FIXTURE_INDEX ? JSON.parse(await readFile(process.env.SEARCH_FIXTURE_INDEX, 'utf8')) : null;
const shots = process.env.SEARCH_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--disable-audio-output'] });
async function open({ width = 390, js = true, data = null, fault = null, url = searchURL } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const requests = [], errors = [];
  let indexRequests = 0;
  await page.setViewport({ width, height: 844 });
  await page.setJavaScriptEnabled(js);
  await page.setRequestInterception(true);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    requests.push(request.url());
    if (request.url() === indexURL) {
      indexRequests++;
      if (fault && indexRequests === 1) {
        if (fault === 'abort') return request.abort();
        return request.respond({ status: fault === 'http' ? 503 : 200, contentType: 'application/json', body: fault === 'schema' ? JSON.stringify({ version: 1, posts: [{ ...actual.posts[0], url: 'https://search-fixture.invalid/' }] }) : 'unavailable' });
      }
      if (data) return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    }
    request.continue();
  });
  await page.goto(url, { waitUntil: 'networkidle2' });
  const checkRequests = ({ external = true } = {}) => {
    const thirdParty = requests.filter(url => url.startsWith('http') && new URL(url).origin !== base.origin);
    if (external) assert(thirdParty.every(url => ['gc.zgo.at', 'h0bb3.goatcounter.com'].includes(new URL(url).hostname)), thirdParty.join('\n'));
    assert.deepEqual(errors, []);
  };
  return { page, context, checkRequests, count: () => indexRequests };
}
async function ready(page) {
  await page.waitForFunction(() => /^\d+ posts?/.test(document.querySelector('#search-status')?.textContent));
}
async function submitQuery(page, value) {
  await page.focus('#search-query');
  await page.keyboard.down('Control');
  await page.keyboard.press('A');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  if (value) await page.type('#search-query', value);
  await page.keyboard.press('Enter');
  await page.waitForFunction(value => (new URL(location.href).searchParams.get('q') || '') === value, {}, value);
  await ready(page);
}
const titles = page => page.$$eval('#search-results h2', nodes => nodes.map(node => node.textContent));
async function bounds(page) {
  const outside = await page.$$eval('.site-head a, [data-search] input, [data-search] select, [data-search] button', nodes => nodes.flatMap(node => {
    const r = node.getBoundingClientRect();
    return r.width && (r.left < 0 || r.right > innerWidth) ? [{ label: node.textContent || node.id, left: r.left, right: r.right, width: innerWidth }] : [];
  }));
  assert.deepEqual(outside, [], 'navigation and search controls fit the viewport');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'document fits the viewport width');
}
async function checkSorting() {
  const posts = [
    { title: 'Older body', date: '2020-01-01T12:00:00Z', tags: ['project'], description: 'Earlier entry.', text: 'An older body match for alpha here.', url: new URL('sort-older.html', base).pathname },
    { title: 'Alpha headline', date: '2020-02-01T12:00:00Z', tags: ['project'], description: 'Newer headline entry.', text: 'A newer title match.', url: new URL('sort-headline.html', base).pathname },
    { title: 'Tie Z', date: '2020-03-01T12:00:00Z', tags: ['project'], description: 'Shared date A.', text: 'Body match for alpha on the shared date.', url: new URL('sort-tie-a.html', base).pathname },
    { title: 'Tie A', date: '2020-03-01T12:00:00Z', tags: ['other'], description: 'Shared date B.', text: 'Body match for alpha on the shared date.', url: new URL('sort-tie-b.html', base).pathname },
  ];
  const data = { version: 1, posts };
  const snippets = page => page.$$eval('#search-results li', nodes => Object.fromEntries(nodes.map(node => [node.querySelector('h2').textContent, node.querySelector('p').textContent])));
  const statusText = page => page.$eval('#search-status', el => el.textContent);
  {
    const test = await open({ width: 390, data });
    const { page } = test;
    await ready(page);
    assert.deepEqual(await page.$$eval('#search-sort option', nodes => nodes.map(o => [o.value, o.textContent])), [
      ['', 'Relevance'],
      ['oldest', 'Oldest first'],
      ['newest', 'Newest first'],
    ]);
    // Tag and order sit side by side at 390 px.
    const boxes = await page.evaluate(() => {
      const tag = document.querySelector('#search-tag').getBoundingClientRect();
      const sort = document.querySelector('#search-sort').getBoundingClientRect();
      return { tagTop: tag.top, sortTop: sort.top, tagRight: tag.right, sortLeft: sort.left };
    });
    assert(Math.abs(boxes.tagTop - boxes.sortTop) < 2 && boxes.tagRight < boxes.sortLeft, 'sort sits beside tag at 390px');
    // A long tag must show in full on phones and just above the breakpoint, also in a wide font
    // where the fields no longer fit side by side.
    for (const [width, font] of [[544, ''], [390, ''], [360, ''], [390, 'monospace'], [360, 'monospace']]) {
      await page.setViewport({ width, height: 844 });
      const fit = await page.evaluate(font => {
        const tag = document.querySelector('#search-tag'), sort = document.querySelector('#search-sort');
        const option = new Option('neural-rendering');
        tag.add(option);
        tag.style.fontFamily = sort.style.fontFamily = font;
        const sizes = [tag, sort].map(select => {
          const probe = select.cloneNode(true);
          probe.removeAttribute('id');
          probe.style.cssText += ';position:absolute;width:max-content';
          document.querySelector('.search-page').append(probe);
          const needed = probe.getBoundingClientRect().width;
          probe.remove();
          return { needed, width: select.getBoundingClientRect().width };
        });
        const overflow = document.documentElement.scrollWidth > innerWidth;
        option.remove();
        tag.style.fontFamily = sort.style.fontFamily = '';
        return { sizes, overflow };
      }, font);
      assert(!fit.overflow && fit.sizes.every(size => size.width >= size.needed - .1),
        `long tag shows in full at ${width}px ${font}: ${JSON.stringify(fit)}`);
    }
    await page.setViewport({ width: 390, height: 844 });
    assert(await page.evaluate(() => getComputedStyle(document.querySelector('#search-query'), '::placeholder').color ===
      getComputedStyle(document.querySelector('#search-help')).color), 'placeholder uses the readable muted colour');
    // Empty search: default newest, oldest first, newest first, back to default.
    assert.deepEqual(await titles(page), ['Tie Z', 'Tie A', 'Alpha headline', 'Older body']);
    assert.equal(await statusText(page), '4 posts.');
    await page.select('#search-sort', 'oldest');
    assert.deepEqual(await titles(page), ['Older body', 'Alpha headline', 'Tie Z', 'Tie A']);
    assert.equal(await statusText(page), '4 posts.');
    assert.equal(new URL(page.url()).searchParams.get('sort'), 'oldest');
    await page.select('#search-sort', 'newest');
    assert.deepEqual(await titles(page), ['Tie Z', 'Tie A', 'Alpha headline', 'Older body']);
    assert.equal(await statusText(page), '4 posts.');
    assert.equal(new URL(page.url()).searchParams.get('sort'), 'newest');
    await page.select('#search-sort', '');
    assert.equal(new URL(page.url()).search, '');
    // Query with older body hit, newer title hit and same-date tie: all three orders differ.
    await submitQuery(page, 'alpha');
    const relevanceStatus = await statusText(page);
    const relevanceSnippets = await snippets(page);
    assert.equal(relevanceStatus, '4 posts matching “alpha”.');
    assert.deepEqual(await titles(page), ['Alpha headline', 'Tie Z', 'Tie A', 'Older body']);
    await page.select('#search-sort', 'oldest');
    assert.deepEqual(await titles(page), ['Older body', 'Alpha headline', 'Tie Z', 'Tie A']);
    assert.equal(await statusText(page), relevanceStatus);
    assert.deepEqual(await snippets(page), relevanceSnippets);
    await page.select('#search-sort', 'newest');
    assert.deepEqual(await titles(page), ['Tie Z', 'Tie A', 'Alpha headline', 'Older body']);
    assert.equal(await statusText(page), relevanceStatus);
    assert.deepEqual(await snippets(page), relevanceSnippets);
    // Tag filter + sort + Back/Forward history.
    await page.select('#search-tag', 'project');
    assert.deepEqual(await titles(page), ['Tie Z', 'Alpha headline', 'Older body']);
    assert.equal(await statusText(page), '3 posts matching “alpha” tagged “project”.');
    await page.select('#search-sort', 'oldest');
    assert.deepEqual(await titles(page), ['Older body', 'Alpha headline', 'Tie Z']);
    assert.equal(await statusText(page), '3 posts matching “alpha” tagged “project”.');
    assert.equal(new URL(page.url()).searchParams.get('q'), 'alpha');
    assert.equal(new URL(page.url()).searchParams.get('tag'), 'project');
    assert.equal(new URL(page.url()).searchParams.get('sort'), 'oldest');
    await page.goBack();
    assert.equal(await page.$eval('#search-sort', el => el.value), 'newest');
    assert.deepEqual(await titles(page), ['Tie Z', 'Alpha headline', 'Older body']);
    await page.goBack();
    assert.equal(await page.$eval('#search-tag', el => el.value), '');
    assert.equal(await page.$eval('#search-sort', el => el.value), 'newest');
    assert.deepEqual(await titles(page), ['Tie Z', 'Tie A', 'Alpha headline', 'Older body']);
    await page.goForward();
    await page.goForward();
    assert.equal(await page.$eval('#search-tag', el => el.value), 'project');
    assert.equal(await page.$eval('#search-sort', el => el.value), 'oldest');
    assert.deepEqual(await titles(page), ['Older body', 'Alpha headline', 'Tie Z']);
    // Tag-only search with sort.
    await submitQuery(page, '');
    assert.equal(await statusText(page), '3 posts tagged “project”.');
    assert.deepEqual(await titles(page), ['Older body', 'Alpha headline', 'Tie Z']);
    await page.select('#search-sort', 'newest');
    assert.equal(await statusText(page), '3 posts tagged “project”.');
    assert.deepEqual(await titles(page), ['Tie Z', 'Alpha headline', 'Older body']);
    assert.equal(test.count(), 1, 'sorting, filtering and history reuse one index fetch');
    // Controls fit at 320 px and 200% browser text without overlap or horizontal overflow.
    const client = await page.createCDPSession();
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await page.setViewport({ width: 320, height: 844 });
    await bounds(page);
    const controlErrors = await page.evaluate(() => {
      const ids = ['search-query', 'search-tag', 'search-sort'];
      const nodes = [...ids.map(id => document.getElementById(id)), document.querySelector('#search-form button[type=submit]')];
      const rects = nodes.map(node => ({ id: node.id || 'submit', rect: node.getBoundingClientRect() }));
      const errors = [];
      for (const { id, rect } of rects) {
        if (rect.height < 44) errors.push(`${id} height ${rect.height}`);
        if (rect.left < 0 || rect.right > innerWidth) errors.push(`${id} outside viewport`);
      }
      for (let i = 1; i < rects.length; i++) {
        if (rects[i].rect.top < rects[i - 1].rect.bottom - 1) errors.push(`${rects[i].id} overlaps ${rects[i - 1].id}`);
      }
      return errors;
    });
    assert.deepEqual(controlErrors, [], 'search controls fit cleanly at 320px and 200% text');
    if (shots) await page.screenshot({ path: `${shots}/sort-320-200.png`, fullPage: true });
    test.checkRequests();
    await test.context.close();
  }
  // Direct links for sort=oldest, sort=newest and unknown sort fallback.
  for (const [queryString, expectedSort, expectedTitles, expectedStatus] of [
    ['?q=alpha&tag=project&sort=oldest', 'oldest', ['Older body', 'Alpha headline', 'Tie Z'], '3 posts matching “alpha” tagged “project”.'],
    ['?q=alpha&sort=newest', 'newest', ['Tie Z', 'Tie A', 'Alpha headline', 'Older body'], '4 posts matching “alpha”.'],
    ['?q=alpha&sort=bogus', '', ['Alpha headline', 'Tie Z', 'Tie A', 'Older body'], '4 posts matching “alpha”.'],
  ]) {
    const test = await open({ width: 1440, data, url: searchURL + queryString });
    const { page } = test;
    await ready(page);
    assert.equal(await page.$eval('#search-sort', el => el.value), expectedSort);
    assert.deepEqual(await titles(page), expectedTitles);
    assert.equal(await statusText(page), expectedStatus);
    assert.equal(test.count(), 1);
    await bounds(page);
    test.checkRequests();
    await test.context.close();
  }
  console.log('PASS sorting: relevance/oldest/newest, same-date URL tie, empty/tag/direct/unknown/history, one fetch and 320px/200% text');
}
async function checkExcerpts(width) {
  const ring = 'a\u030a';
  const emoji = '👩🏽‍💻';
  const longTerm = 'z'.repeat(190);
  const cases = [
    { title: 'Long word', text: 'intro ' + 'x'.repeat(240) + ' nål i slutet', expected: 'nål i slutet' },
    { title: 'Combining marks', text: (ring + ' ').repeat(180) + 'nål', expected: ring + ' nål' },
    { title: 'Ligatures', text: 'ﬃ '.repeat(120) + 'oﬃce NÅL' + ' efter'.repeat(60), expected: 'oﬃce NÅL' },
    { title: 'Emoji', text: 'nål ' + 'x'.repeat(184) + 'ﬃ' + emoji + ' vidare', expected: 'nål' },
    { title: 'First hit', text: 'första nål ' + 'ord '.repeat(70) + 'andra nål', expected: 'första nål' },
    { title: 'Nål in title', description: 'Title fallback.', text: 'Body.' },
    { title: 'Description', description: 'Nål in description.', text: 'Body.' },
    { title: 'Full length', text: 'före '.repeat(30) + longTerm + ' efter' },
  ];
  const posts = cases.map(({ title, text, description = '' }, i) => ({
    title, text, description, date: '2020-01-01', tags: [], url: new URL(`excerpt-${i}.html`, base).pathname,
  }));
  const test = await open({ width, data: { version: 1, posts } });
  const { page } = test;
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    [...document.querySelectorAll('#search-status, #search-results p')].every(node =>
      node.clientHeight > 0 && node.scrollWidth <= node.clientWidth));
  await ready(page);
  await submitQuery(page, 'nål');
  const snippets = await page.$$eval('#search-results li', nodes => Object.fromEntries(nodes.map(node =>
    [node.querySelector('h2').textContent, node.querySelector('p').textContent])));
  if (shots) await page.screenshot({ path: `${shots}/excerpts-${width}.png`, fullPage: true });
  const missing = cases.filter(({ title, expected }) => expected && !snippets[title]?.includes(expected));
  assert.deepEqual(missing.map(item => item.title), [], 'first body match in original spelling');
  const graphemes = new Intl.Segmenter();
  for (const { title, description, expected, text } of cases) {
    if (description) assert.equal(snippets[title], description);
    if (!expected) continue;
    const snippet = snippets[title];
    const content = snippet.replace(/^…|…$/gu, '');
    assert(text.includes(content), title);
    assert([...graphemes.segment(content)].length <= 190, title);
    assert.equal(snippet.startsWith('…'), !text.startsWith(content), title);
    assert.equal(snippet.endsWith('…'), !text.endsWith(content), title);
  }
  assert(snippets.Emoji.endsWith('ﬃ' + emoji + '…'), 'keep the ligature and whole emoji at the cut');
  assert(await fits(), `visible excerpts at ${width}px`);
  await submitQuery(page, 'andra nål');
  assert.match(await page.$eval('#search-results p', el => el.textContent), /^första nål /);
  await submitQuery(page, 'fice'); // starts inside the ligature
  assert.match(await page.$eval('#search-results p', el => el.textContent), /oﬃce/);
  await submitQuery(page, longTerm);
  assert.equal(await page.$eval('#search-results p', el => el.textContent), '…' + longTerm + '…');
  assert(await fits(), `full-length term fits at ${width}px`);
  if (shots) await page.screenshot({ path: `${shots}/long-term-${width}.png`, fullPage: true });
  assert(await page.$eval('#search-results p', node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()];
    return lines.some(rect => rect.top === lines[0].top && rect.width > node.clientWidth / 2);
  }), `the ellipsis shares the first line with the long term at ${width}px`);
  assert.equal(test.count(), 1);
  test.checkRequests();
  await test.context.close();
  console.log(`PASS ${width}px: first match, long words, Unicode, ellipses, fallbacks and one index request`);
}
async function checkTagsSearch() {
  const tagPosts = new Map();
  for (const post of actual.posts) {
    for (const tag of post.tags) {
      if (!tagPosts.has(tag)) tagPosts.set(tag, []);
      tagPosts.get(tag).push(post);
    }
  }
  const bySize = [...tagPosts.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const [multiTag, multiPosts] = bySize.find(([, posts]) => posts.length >= 2) || [];
  assert(multiTag, 'expected a tag with multiple posts');
  const [singleTag] = bySize.find(([, posts]) => posts.length === 1) || [];
  assert(singleTag, 'expected a tag with a single post');

  // Pick a hyphenated multi-post tag and a word from one of its titles that narrows the tag's posts.
  let hyphenTag, hyphenPosts, hyphenWord, hyphenTarget;
  for (const [tag, posts] of bySize) {
    if (!tag.includes('-') || posts.length < 2) continue;
    for (const post of posts) {
      const words = [...new Set((post.title.toLowerCase().match(/[a-z]{4,}/g) || []))];
      const match = words.find(word => {
        const hits = posts.filter(candidate =>
          [candidate.title, candidate.description, candidate.text, ...candidate.tags].some(value => value.toLowerCase().includes(word)));
        return hits.length >= 1 && hits.length < posts.length;
      });
      if (match) {
        hyphenTag = tag;
        hyphenPosts = posts;
        hyphenWord = match;
        hyphenTarget = post;
        break;
      }
    }
    if (hyphenTag) break;
  }
  assert(hyphenTag, 'expected a hyphenated tag with multiple posts and a narrowing query word');

  const checkTagsLayout = async (page, label) => {
    const issues = await page.evaluate(() => {
      const errors = [];
      if (document.documentElement.scrollWidth > innerWidth) {
        errors.push(`overflow ${document.documentElement.scrollWidth} > ${innerWidth}`);
      }
      for (const group of document.querySelectorAll('.tag-group')) {
        const h2 = group.querySelector('.tag-head h2');
        const link = group.querySelector('.tag-search');
        const firstPost = group.querySelector('.list a');
        for (const node of [h2, link]) {
          if (!node) continue;
          const r = node.getBoundingClientRect();
          if (r.left < -0.5 || r.right > innerWidth + 0.5) errors.push(`${group.id} ${node.tagName} outside viewport (${r.left}..${r.right} / ${innerWidth})`);
        }
        if (h2 && link) {
          const hr = h2.getBoundingClientRect();
          const lr = link.getBoundingClientRect();
          const separated = lr.left >= hr.right - 1 || hr.left >= lr.right - 1 || lr.top >= hr.bottom - 1 || hr.top >= lr.bottom - 1;
          if (!separated) errors.push(`${group.id} heading and search link overlap`);
          if (firstPost) {
            const pr = firstPost.getBoundingClientRect();
            if (pr.top < lr.bottom - 1) errors.push(`${group.id} search link overlaps first post`);
          }
        }
      }
      return errors;
    });
    assert.deepEqual(issues, [], `tags layout ${label}`);
  };

  let multiId, hyphenId;
  // 1. Desktop tags page: verify links, single-post omission, cloud/anchors, focus, multi-post tag search and Back.
  {
    const test = await open({ width: 1440, url: tagsURL });
    const { page } = test;
    assert.equal(test.count(), 0, 'tags page does not fetch search-index.json');
    const summary = await page.evaluate(() => {
      const cloud = [...document.querySelectorAll('.tags.cloud a')].map(a => a.getAttribute('href'));
      const groups = [...document.querySelectorAll('.tag-group')].map(group => {
        const h2 = group.querySelector('.tag-head h2');
        const links = [...group.querySelectorAll('.tag-search')];
        return {
          id: group.id,
          tag: h2?.textContent.trim() || '',
          postCount: group.querySelectorAll('.list > li > a').length,
          searchLinks: links.map(a => ({ href: a.href, text: a.textContent.trim() })),
        };
      });
      return { cloud, groups };
    });
    assert(summary.groups.length === tagPosts.size, `tags page has ${summary.groups.length} groups, expected ${tagPosts.size}`);
    for (const group of summary.groups) {
      assert(summary.cloud.includes('#' + group.id), `cloud links to #${group.id}`);
      const expectedPosts = tagPosts.get(group.tag);
      assert(expectedPosts, `unknown tag ${group.tag} on tags page`);
      assert.equal(group.postCount, expectedPosts.length, `post count for ${group.tag}`);
      if (group.postCount >= 2) {
        assert.equal(group.searchLinks.length, 1, `expected one search link for ${group.tag}`);
        const target = new URL(group.searchLinks[0].href);
        assert.equal(target.origin + target.pathname, searchURL);
        assert.equal(target.searchParams.get('tag'), group.tag);
        assert(group.searchLinks[0].text.startsWith(`Search in ${group.tag}`), group.searchLinks[0].text);
      } else {
        assert.equal(group.searchLinks.length, 0, `single-post tag ${group.tag} has no search link`);
      }
    }
    const singleGroup = summary.groups.find(g => g.tag === singleTag);
    assert.equal(singleGroup.postCount, 1);
    assert.equal(singleGroup.searchLinks.length, 0, `single-post tag ${singleTag} has no extra search link`);
    multiId = summary.groups.find(g => g.tag === multiTag).id;
    hyphenId = summary.groups.find(g => g.tag === hyphenTag).id;
    await checkTagsLayout(page, '1440px');
    // Tag cloud anchor jump still targets the tag section.
    await page.click(`.tags.cloud a[href="#${multiId}"]`);
    assert.equal(await page.evaluate(() => location.hash), '#' + multiId);
    // Keyboard focus and navigation from multi-post tag heading to prefiltered search.
    const multiSelector = `#${multiId} .tag-search`;
    await page.focus(multiSelector);
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(sel => document.activeElement === document.querySelector(sel), multiSelector), true);
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
    await page.evaluate(id => document.getElementById(id).scrollIntoView({ behavior: 'instant' }), multiId);
    if (shots) await page.screenshot({ path: `${shots}/tags-1440.png` });
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.keyboard.press('Enter')]);
    await ready(page);
    assert.equal(new URL(page.url()).searchParams.get('tag'), multiTag);
    assert.equal(await page.$eval('#search-tag', el => el.value), multiTag);
    assert.equal((await titles(page)).length, multiPosts.length);
    assert.equal(await page.$eval('#search-status', el => el.textContent), `${multiPosts.length} posts tagged “${multiTag}”.`);
    assert.equal(test.count(), 1, 'exactly one index request after following a tag search link');
    await page.goBack({ waitUntil: 'networkidle2' });
    assert.equal(new URL(page.url()).pathname, new URL(tagsURL).pathname);
    assert.equal(test.count(), 1, 'returning to tags page does not fetch search-index.json');
    test.checkRequests();
    await test.context.close();
  }

  // 2. Mobile 390px + 320px/200% text + focus + hyphenated tag + free-text search + Back to Tags.
  {
    const test = await open({ width: 390, url: tagsURL });
    const { page } = test;
    assert.equal(test.count(), 0);
    await checkTagsLayout(page, '390px');
    const hyphenSelector = `#${hyphenId} .tag-search`;
    await page.evaluate(id => document.getElementById(id).scrollIntoView({ behavior: 'instant' }), hyphenId);
    if (shots) await page.screenshot({ path: `${shots}/tags-390.png` });
    // 320 px with 200% browser text and visible focus on the hyphenated tag's search link.
    const client = await page.createCDPSession();
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await page.setViewport({ width: 320, height: 844 });
    await checkTagsLayout(page, '320px 200%');
    await page.focus(hyphenSelector);
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(sel => document.activeElement === document.querySelector(sel), hyphenSelector), true);
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
    await page.evaluate(id => document.getElementById(id).scrollIntoView({ behavior: 'instant' }), hyphenId);
    if (shots) await page.screenshot({ path: `${shots}/tags-320-200.png` });
    await client.send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
    await page.setViewport({ width: 390, height: 844 });
    // Follow the hyphenated tag search link, then narrow with free text and navigate Back to Tags.
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), page.click(hyphenSelector)]);
    await ready(page);
    assert.equal(new URL(page.url()).searchParams.get('tag'), hyphenTag);
    assert.equal(await page.$eval('#search-tag', el => el.value), hyphenTag);
    assert.equal((await titles(page)).length, hyphenPosts.length);
    assert.equal(await page.$eval('#search-status', el => el.textContent), `${hyphenPosts.length} posts tagged “${hyphenTag}”.`);
    assert.equal(test.count(), 1);
    await submitQuery(page, hyphenWord);
    assert.equal(new URL(page.url()).searchParams.get('tag'), hyphenTag);
    assert.equal(new URL(page.url()).searchParams.get('q'), hyphenWord);
    assert.equal(await page.$eval('#search-tag', el => el.value), hyphenTag);
    const narrowedHrefs = await page.$$eval('#search-results h2 a', nodes => nodes.map(a => a.href));
    const allowedHrefs = new Set(hyphenPosts.map(post => new URL(post.url, base).href));
    assert(narrowedHrefs.length >= 1 && narrowedHrefs.length < hyphenPosts.length, `expected narrowed results for ${hyphenWord} in ${hyphenTag}`);
    assert(narrowedHrefs.every(href => allowedHrefs.has(href)), 'all narrowed results stay inside the selected tag');
    assert(narrowedHrefs.includes(new URL(hyphenTarget.url, base).href), 'narrowed results include expected post');
    assert.equal(test.count(), 1, 'free-text search within tag reuses the single index fetch');
    await page.goBack();
    assert.equal(await page.$eval('#search-query', el => el.value), '');
    assert.equal(await page.$eval('#search-tag', el => el.value), hyphenTag);
    assert.equal((await titles(page)).length, hyphenPosts.length);
    await page.goBack({ waitUntil: 'networkidle2' });
    assert.equal(new URL(page.url()).pathname, new URL(tagsURL).pathname);
    assert.equal(test.count(), 1);
    test.checkRequests();
    await test.context.close();
  }

  // 3. Tags page works without JavaScript and never requests search-index.json.
  {
    const test = await open({ js: false, url: tagsURL });
    const { page } = test;
    assert.equal(test.count(), 0);
    await page.focus(`#${hyphenId} .tag-search`);
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.keyboard.press('Enter')]);
    assert.equal(new URL(page.url()).pathname, new URL(searchURL).pathname);
    assert.equal(new URL(page.url()).searchParams.get('tag'), hyphenTag);
    assert.equal(await page.$eval('form', el => getComputedStyle(el).display), 'none');
    assert.equal(test.count(), 0);
    test.checkRequests();
    await test.context.close();
  }
  console.log(`PASS tags search: ${multiTag} (${multiPosts.length}), ${hyphenTag} (${hyphenPosts.length}, q=${hyphenWord}), single ${singleTag} omitted, 320px/200%, focus, Back, no-JS and one index fetch`);
}
try {
  const corecad = actual.posts.find(post => post.url.endsWith('/corecad.html'));
  const chosenTag = corecad.tags[0];
  let shared;
  {
    const test = await open();
    const { page } = test;
    await ready(page);
    assert.equal((await titles(page)).length, actual.posts.length);
    await bounds(page);
    for (let i = 0; i < 15 && !(await page.evaluate(() => document.activeElement.id === 'search-query')); i++) await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search-query');
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
    await submitQuery(page, 'corecad');
    assert.equal(await page.$eval('#search-results a', el => el.getAttribute('href')), new URL(corecad.url, base).href);
    await page.select('#search-tag', chosenTag);
    shared = page.url();
    assert.equal(new URL(shared).searchParams.get('tag'), chosenTag);
    await page.goBack();
    assert.equal(await page.$eval('#search-tag', el => el.value), '');
    assert.equal(await page.$eval('#search-query', el => el.value), 'corecad');
    await page.goForward();
    assert.equal(await page.$eval('#search-tag', el => el.value), chosenTag);
    assert.equal(test.count(), 1, 'query/filter/history use the same local index');
    if (shots) await page.screenshot({ path: `${shots}/phone.png` });
    for (const width of [320, 360, 361, 420, 461, 720, 721]) {
      await page.setViewport({ width, height: 844 });
      await bounds(page);
    }
    test.checkRequests();
    await test.context.close();
    console.log('PASS real posts: keyboard, mobile, title priority, combined tag, sharing and Back/Forward');
  }
  {
    const test = await open({ width: 1280, url: shared });
    const { page } = test;
    await ready(page);
    assert.equal(await page.$eval('#search-query', el => el.value), 'corecad');
    assert.equal(await page.$eval('#search-tag', el => el.value), chosenTag);
    await bounds(page);
    if (shots) await page.screenshot({ path: `${shots}/desktop.png` });
    await submitQuery(page, 'zz-no-such-post-197');
    assert.equal((await titles(page)).length, 0);
    assert.match(await page.$eval('#search-status', el => el.textContent), /^0 posts/);
    await page.select('#search-tag', '');
    await submitQuery(page, '');
    assert.equal((await titles(page)).length, actual.posts.length);
    assert.equal(new URL(page.url()).search, '');
    test.checkRequests();
    await test.context.close();
    console.log('PASS shared first load, desktop, zero results and empty search');
  }
  if (fixture) {
    const test = await open({ data: fixture });
    const { page } = test;
    await ready(page);
    await submitQuery(page, 'RÄKSMÖRGÅS motor');
    assert.deepEqual(await titles(page), ['Räksmörgås & motor', 'Newest notes', 'Older notes']);
    await page.select('#search-tag', 'svenska');
    assert.deepEqual(await titles(page), ['Räksmörgås & motor']);
    await page.select('#search-tag', '');
    await submitQuery(page, 'räksmörgås lighthouse');
    assert.equal((await titles(page)).length, 0, 'all words must match the same post');
    await submitQuery(page, 'deepmatch');
    assert.deepEqual(await titles(page), ['Newest notes', 'Older notes']);
    assert(await page.$$eval('#search-results p', nodes => nodes.every(node => node.textContent.startsWith('…') && node.textContent.includes('deepmatch'))));
    for (const word of ['uniktagg', 'beskrivningsord']) {
      await submitQuery(page, word);
      assert.deepEqual(await titles(page), ['Tagged post']);
    }
    for (const word of ['🦋', 'CoreCAD', 'search-fixture.invalid']) {
      await submitQuery(page, word);
      assert.deepEqual(await titles(page), ['Räksmörgås & motor']);
    }
    assert.equal(await page.$$eval('#search-results img, #search-results script', nodes => nodes.length), 0);
    await submitQuery(page, 'CODE_ONLY');
    assert.equal((await titles(page)).length, 0);
    await page.goto(searchURL + '?tag=unknown-tag', { waitUntil: 'networkidle2' });
    await ready(page);
    assert.equal(await page.$eval('#search-tag', el => el.value), 'unknown-tag');
    assert.equal((await titles(page)).length, 0);
    test.checkRequests();
    await test.context.close();
    console.log('PASS Jekyll fixtures: Swedish, entities, AND words, title/body/description/tag, date ties, excerpts and safe text');
  }
  for (const width of [390, 1440]) await checkExcerpts(width);
  await checkSorting();
  await checkTagsSearch();
  for (const fault of ['http', 'json', 'schema', 'abort']) {
    const test = await open({ fault, url: searchURL + '?q=corecad' });
    const { page } = test;
    await page.waitForFunction(() => !document.querySelector('#search-retry').hidden);
    assert.match(await page.$eval('#search-status', el => el.textContent), /unavailable/);
    assert.equal(await page.$eval('.search-fallback a', el => el.href), new URL('#archive', base).href);
    assert.equal(test.count(), 1, 'no automatic retries');
    if (shots && fault === 'http') await page.screenshot({ path: `${shots}/retry.png` });
    await page.focus('#search-retry');
    await page.keyboard.press('Enter');
    await ready(page);
    assert.equal(test.count(), 2);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search-query');
    assert.equal(await page.$eval('#search-retry', el => el.hidden), true);
    test.checkRequests();
    await test.context.close();
    console.log(`PASS ${fault} index failure: retained query/archive and keyboard retry`);
  }
  {
    const test = await open({ js: false });
    const { page } = test;
    assert.equal(await page.$eval('form', el => getComputedStyle(el).display), 'none');
    assert.equal(test.count(), 0);
    if (shots) await page.screenshot({ path: `${shots}/no-js.png` });
    await page.focus('.search-fallback a');
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.keyboard.press('Enter')]);
    assert.equal(page.url(), new URL('#archive', base).href);
    assert(await page.$('#archive'));
    test.checkRequests();
    await test.context.close();
    console.log('PASS no JavaScript: no index request and keyboard archive navigation');
  }
  for (const url of [base.href, new URL(corecad.url, base).href]) {
    const test = await open({ url });
    assert.equal(test.count(), 0, 'index is requested only on the search page');
    assert.equal(await test.page.$eval('.site-head nav a[aria-label="4 Search posts"]', el => el.href), searchURL);
    // Existing article embeds are outside search's network budget.
    test.checkRequests({ external: url === base.href });
    await test.context.close();
  }
  console.log(`PASS all ${actual.posts.length} real post URLs and no external search requests`);
} finally { await browser.close(); }
