// Cold mobile transfer measurements, including cross-origin iframe resources.
//
//   node media-network.mjs [base-URL] [--home]          measure (prints JSON, no verdict)
//   node media-network.mjs [base-URL] --budget FILE      check the budget file's pages
//   node media-network.mjs [base-URL] --write-baseline FILE   measure the default pages
//                                                        and write a new budget file
//                                                        (with --home: the home page alone,
//                                                        for the fixtures; never the checked-in file)
//
// Budget mode judges only deterministic things per page and phase: same-origin
// bytes of completed responses, the exact set of same-origin images/media
// fetched (fixed `media`, with or without the phase's `optionalMedia`, plus `min` to `max` images from any phase
// `dynamicMedia` selector such as the rotating recent-post cards in
// `cards-visible` and the post tile at the `top`, never from another host), and zero YouTube
// requests before activation. Third-party analytics is reported separately and
// never decides pass/fail; wall-clock load time is not judged. A failed,
// aborted or unfinished same-origin transfer, an HTTP error or a missing
// measurement phase makes the run BROKEN (exit 2) instead of counting as less
// traffic; a budget overrun exits 1.
// A page with `pass` stops at every match before the second phase, so lazy images
// far apart are all measured. Read next is hidden there: its cards change with
// every new post, and Chromium would fetch those near the last image.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const option = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const base = args.find(arg => /^https?:\/\//.test(arg)) || 'http://127.0.0.1:8765/log/';
const budgetFile = option('--budget');
const baselineFile = option('--write-baseline');
const judged = Boolean(budgetFile || baselineFile);
const articles = [
  '2026/12/03/corecad.html',
  '2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html',
  '2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html',
  '2026/12/20/local-open-source-ai-avatar.html',
  '2026/12/23/sir-avatar.html',
].map(path => ({ path, scroll: '.prose > p > img', phase: 'images-visible', pass: '.prose .youtube-preview, .prose > p > img, .prose .cmp' }));
// Posts with films that start by themselves on a desktop. On this phone none may be fetched (t1486).
const filmPosts = [
  '2026/07/19/one-week-at-full-sail.html',
  '2026/07/22/the-shallows.html',
  '2026/07/24/the-glass-falls.html',
  '2026/07/27/the-engine-room.html',
  '2026/07/28/the-agent-points-the-camera.html',
  '2026/07/29/the-wind-has-an-opinion.html',
  '2026/08/15/the-sea-gets-its-close-up.html',
  '2026/12/14/dust-protocol-afterlight.html',
].map(path => ({ path, scroll: '.prose video', phase: 'films-visible', pass: '.prose video, .prose img:not(.print-poster)' }));
const profile = { viewport: '390x844', deviceScaleFactor: 3, mobile: true, cache: 'cold',
  download: 200000, upload: 75000, latency: 150, cpuSlowdown: 4 };
const youtubeHost = /(^|\.)(youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com)$/;
// Budget runs never reach YouTube even if a page requests it too early; the
// request itself is still recorded and fails the budget.
const blockYoutube = '--host-resolver-rules=MAP *.youtube.com ~NOTFOUND, MAP youtube.com ~NOTFOUND, '
  + 'MAP *.youtube-nocookie.com ~NOTFOUND, MAP *.ytimg.com ~NOTFOUND, MAP *.googlevideo.com ~NOTFOUND';

async function measure(path, scroll, phaseName, dynamicSelectors = {}, pass) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
    args: ['--disable-audio-output', ...(judged ? [blockYoutube] : [])],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    await page.setCacheEnabled(false);
    await page.emulateNetworkConditions({ download: profile.download, upload: profile.upload, latency: profile.latency });
    await page.emulateCPUThrottling(profile.cpuSlowdown);
    // Not the machine's own setting: reduced motion would hide a film that starts by itself.
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    if (pass) await page.evaluateOnNewDocument(() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('.read-next { display: none !important; }');
      document.adoptedStyleSheets = [sheet];
    });
    const url = new URL(path, base).href;
    const origin = new URL(url).origin;
    const requests = [];
    const records = new Map();
    page.on('request', request => {
      if (!request.url().startsWith('http')) return;
      const record = { url: request.url(), type: request.resourceType(), bytes: 0, finished: false };
      records.set(request, record);
      requests.push(record);
    });
    page.on('requestfinished', request => {
      const record = records.get(request);
      if (!record) return;
      const response = request.response();
      record.bytes = response?.encodedDataLength() || 0;
      record.status = response?.status();
      record.finished = true;
    });
    page.on('requestfailed', request => {
      const record = records.get(request);
      if (record) record.error = request.failure()?.errorText;
    });
    // waitForNetworkIdle can finish after response headers, while a throttled
    // body is still transferring. Count bytes only after requestfinished.
    const settle = async () => {
      const deadline = Date.now() + 90000;
      let quietSince = Date.now(), previousCount = 0;
      while (Date.now() < deadline) {
        const pending = requests.some(r => !r.finished && !r.error);
        if (pending || requests.length !== previousCount) quietSince = Date.now();
        previousCount = requests.length;
        if (!pending && Date.now() - quietSince >= 1500) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error(`Network did not settle: ${JSON.stringify(requests.filter(r => !r.finished && !r.error))}`);
    };
    const localUrl = raw => { try { return new URL(raw).origin === origin; } catch { return false; } };
    const relativeUrl = raw => { const u = new URL(raw); return decodeURI(u.pathname) + u.search; };
    const local = r => localUrl(r.url);
    const relative = r => relativeUrl(r.url);
    const collectDynamic = async selectors => {
      if (!selectors?.length) return null;
      // others: what the page's fixed images have loaded by now, those that no phase's selector matches.
      // A changing image that a fixed one shows too (a card with the picture of its project's tile) stays
      // in the baseline's fixed list; the post tile's picture, which the first card shows as well, does
      // not. A lazy fixed image further down that has not loaded yet is no reason for the request either:
      // counted at the top, it made the tile's picture a fixed one there, and the next post failed.
      const { groups, others } = await page.evaluate((selectors, changing) => {
        const source = el => el.currentSrc || (el.getAttribute('src')?.trim() ? el.src : '');
        return { groups: selectors.map(selector => [...document.querySelectorAll(selector)].map(source)),
          others: [...document.querySelectorAll('img')].filter(el => !el.matches(changing) && el.complete && el.naturalWidth > 0).map(source) };
      }, selectors, Object.values(dynamicSelectors).flat().join(', '));
      const own = urls => [...new Set(urls.filter(u => u.startsWith('http') && localUrl(u)).map(relativeUrl))].sort();
      const media = own(groups.flat()), fixed = new Set(own(others));
      return { media, shared: media.filter(m => fixed.has(m)),
        groups: groups.map(raw => ({ count: raw.length, external: raw.filter(u => u.startsWith('http') && !localUrl(u)) })) };
    };
    const snapshot = (phase, dynamic) => {
      const external = requests.filter(r => !local(r));
      const youtube = requests.filter(r => youtubeHost.test(new URL(r.url).hostname));
      const own = requests.filter(local);
      return { phase, requests: requests.length, bytes: requests.reduce((n, r) => n + r.bytes, 0),
        thirdPartyRequests: external.length, thirdPartyBytes: external.reduce((n, r) => n + r.bytes, 0),
        youtubeRequests: youtube.length, youtubeBytes: youtube.reduce((n, r) => n + r.bytes, 0),
        unfinished: requests.filter(r => !r.finished && !r.error).length,
        ownRequests: own.length, ownBytes: own.reduce((n, r) => n + (r.finished ? r.bytes : 0), 0),
        media: [...new Set(own.filter(r => r.type === 'image' || r.type === 'media').map(relative))].sort(),
        mediaBytes: Object.fromEntries(own.filter(r => (r.type === 'image' || r.type === 'media') && r.finished).map(r => [relative(r), r.bytes])),
        ...(dynamic ? { dynamicGroups: dynamic.groups, dynamicMedia: dynamic.media, dynamicShared: dynamic.shared } : {}),
        youtube: youtube.map(r => r.url),
        thirdParty: external.filter(r => !youtubeHost.test(new URL(r.url).hostname))
          .map(r => ({ url: r.url, bytes: r.bytes, status: r.status, error: r.error })),
        broken: own.filter(r => r.error || !r.finished || r.status >= 400)
          .map(r => `${relative(r)}: ${r.error || (r.finished ? `HTTP ${r.status}` : 'unfinished')}`) };
    };
    const phases = [];
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await settle();
      phases.push(snapshot('top', await collectDynamic(dynamicSelectors.top)));
      // Pass every project tile on the way: a jump leaves those outside the lazy-loading distance unmeasured (t1464).
      await page.$$eval(pass || '.bento .tile', async tiles => {
        for (const tile of tiles) {
          tile.scrollIntoView({ behavior: 'instant', block: 'center' });
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }
      });
      await page.$eval(scroll, element => element.scrollIntoView({ behavior: 'instant', block: 'center' }));
      await settle();
      phases.push(snapshot(phaseName, await collectDynamic(dynamicSelectors[phaseName])));
    } catch (error) {
      if (!judged) throw error;
      return { url, phases, requests, failure: `${phases.length ? phaseName : 'top'} phase: ${error.message.split('\n')[0]}` };
    }
    return { url, phases, requests };
  } finally { await browser.close(); }
}

// Own bytes exclude other hosts, so an external card would escape the budget;
// without `min`, losing every card would only look like a smaller transfer.
// A phase has one such group or a list of them, each with limits of its own: counted together, the post
// tile's one picture hid the loss of every card's (t1522).
const groupsOf = dyn => dyn ? [dyn].flat() : [];
const selectorsOf = phases => Object.fromEntries(Object.entries(phases || {})
  .map(([name, config]) => [name, groupsOf(config).map(group => group.selector).filter(Boolean)]).filter(([, selectors]) => selectors.length));
function dynamicProblems(dyn, phase) {
  return groupsOf(dyn).flatMap((group, index) => {
    const { count, external } = phase.dynamicGroups[index];
    const problems = [];
    if (count > group.max) problems.push(`dynamic media ${group.selector} count ${count} > max ${group.max}`);
    if (count < group.min) problems.push(`dynamic media ${group.selector} count ${count} < min ${group.min}`);
    if (external.length) problems.push(`dynamic media from another host ${external.join(', ')}`);
    return problems;
  });
}

// Lazy pictures that stand at the edge of the distance within which Chromium fetches ahead (1250 px below the window
// in this profile): fetched in one system font and not in a wider one, so a phase neither requires nor forbids them.
// Their bytes count in that phase either way, see optionalBytes. The first picture of The Engine Room stands 141 px
// inside the distance on homarchy; CI did not fetch it (t1509).
// On the home page the fifth tile's picture (CoreCAD's) stands below the post tile, so how far down follows the newest
// post's title and description: 1953 to 2047 px on homarchy with each of the archive's 54 posts as the newest, and
// 1980 to 2096 px with letters .05em wider. The limit is 2094 px, and a description of fifty words passes it (t1522).
const edgeMedia = {
  '': { top: ['/log/assets/img/projects/corecad-1368.webp'] },
  '2026/07/27/the-engine-room.html': { top: ['/log/assets/img/irontide-w6-water.jpg'] },
};

// The bytes of optional media a phase did not fetch, as a later phase measured them. They are added to that phase's
// own bytes both when a baseline is written and when one is checked, so limit and verdict are the same on a machine
// that fetches the picture early and on one that does not. One that no later phase fetched cannot be counted.
function optionalBytes(phases, phase, optional) {
  const later = phases.slice(phases.indexOf(phase) + 1);
  const counted = [], never = [];
  let bytes = 0;
  for (const media of optional.filter(m => !phase.media.includes(m))) {
    const found = later.find(p => p.mediaBytes[media] !== undefined);
    if (found) { bytes += found.mediaBytes[media]; counted.push(media); } else never.push(media);
  }
  return { bytes, counted, never };
}

// The home page's recent cards and its post tile show the newest posts' pictures, which change with
// every post. The tile's is within reach at the top; a post without a picture has a tile without one.
const defaults = [
  { path: '', scroll: '.latest', phase: 'cards-visible',
    dynamicMedia: { top: { selector: '.bento .tile-post img', min: 0, max: 1 },
      'cards-visible': [{ selector: '.latest img', min: 1, max: 3 }, { selector: '.bento .tile-post img', min: 0, max: 1 }] } },
  { path: '2026/12/10/one-engine-four-worlds.html', scroll: '.youtube-preview, iframe', phase: 'video-visible' },
  ...articles,
  ...filmPosts,
];

// Pages are independent browsers with their own throttling; three at a time, results in page order.
async function measureAll(pages, run) {
  const results = [], queue = [...pages.entries()];
  await Promise.all([0, 1, 2].map(async () => {
    while (queue.length) { const [index, entry] = queue.shift(); results[index] = await run(entry); }
  }));
  return results;
}

if (!judged) {
  for (const { path, scroll, phase, pass } of defaults.filter(entry => args.includes('--home') ? !entry.path : entry.path)) {
    const { url, phases, requests } = await measure(path, scroll, phase, {}, pass);
    const compact = phases.map(({ ownRequests, ownBytes, media, mediaBytes, dynamicGroups, dynamicMedia, dynamicShared, youtube, thirdParty, broken, ...rest }) => rest);
    console.log(JSON.stringify({ url, profile: '390x844 DPR3, cold cache, 200 kB/s down, 150 ms RTT, CPU 4x', phases: compact, requests }));
  }
} else if (baselineFile) {
  // A new baseline is written only on request and reviewed as a diff; budget
  // runs never raise limits. Headroom covers server header differences only.
  const headroom = Number(process.env.MEDIA_BUDGET_HEADROOM || 0.02);
  let commit = process.env.MEDIA_BUDGET_COMMIT;
  try { commit ||= execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { commit ||= 'unknown'; }
  const pages = [];
  const chosen = args.includes('--home') ? defaults.filter(entry => !entry.path) : defaults;
  const results = await measureAll(chosen, ({ path, scroll, phase, dynamicMedia, pass }) => measure(path, scroll, phase, selectorsOf(dynamicMedia), pass));
  for (const [index, { path, scroll, dynamicMedia, pass }] of chosen.entries()) {
    const result = results[index];
    const broken = result.failure || result.phases.flatMap(p => p.broken).join('; ');
    if (broken) { console.error(`BROKEN ${result.url}: ${broken}`); process.exit(2); }
    const phaseEntries = {};
    for (const p of result.phases) {
      const dyn = dynamicMedia?.[p.phase];
      const problems = dynamicProblems(dyn, p);
      if (problems.length) {
        console.error(`BROKEN ${result.url} ${p.phase}: ${problems.join('; ')}`);
        process.exit(2);
      }
      const missingDyn = (p.dynamicMedia || []).filter(m => !p.media.includes(m));
      if (missingDyn.length) {
        console.error(`BROKEN ${result.url} ${p.phase}: dynamic media not fetched ${missingDyn.join(', ')}`);
        process.exit(2);
      }
      const dynSet = new Set(p.dynamicMedia || []), shared = new Set(p.dynamicShared || []);
      const optional = edgeMedia[path]?.[p.phase] || [];
      const later = optionalBytes(result.phases, p, optional);
      if (later.never.length) {
        console.error(`BROKEN ${result.url} ${p.phase}: optional media not fetched in a later phase either ${later.never.join(', ')}`);
        process.exit(2);
      }
      if (later.counted.length) console.error(`NOTE ${result.url} ${p.phase}: counted ${later.bytes} bytes for optional media not fetched here: ${later.counted.join(', ')}`);
      const bytes = p.ownBytes + later.bytes;
      const fixedMedia = (dyn ? p.media.filter(m => !dynSet.has(m) || shared.has(m)) : p.media).filter(m => !optional.includes(m));
      phaseEntries[p.phase] = {
        baselineBytes: bytes,
        budgetBytes: Math.ceil(bytes * (1 + headroom)),
        media: fixedMedia,
        ...(optional.length ? { optionalMedia: optional } : {}),
        ...(dyn ? { dynamicMedia: dyn } : {}),
        youtubeRequests: 0,
      };
    }
    pages.push({ path, scroll, ...(pass ? { pass } : {}), phases: phaseEntries });
  }
  await writeFile(baselineFile, JSON.stringify({ commit, base, profile, headroom, pages }, null, 2) + '\n');
  console.log(`Wrote ${baselineFile} for ${commit}`);
} else {
  const budget = JSON.parse(await readFile(budgetFile, 'utf8'));
  const report = { budget: budgetFile, baselineCommit: budget.commit, profile, pages: [] };
  let overruns = 0, broken = 0;
  const results = await measureAll(budget.pages, ({ path, scroll, pass, phases: expected }) => measure(path, scroll, Object.keys(expected)[1],
    selectorsOf(Object.fromEntries(Object.entries(expected).map(([name, limits]) => [name, limits.dynamicMedia]))), pass));
  for (const [index, { phases: expected }] of budget.pages.entries()) {
    const names = Object.keys(expected);
    const result = results[index];
    const entry = { url: result.url, phases: [] };
    if (result.failure) { entry.broken = [result.failure]; broken++; }
    for (const name of names) {
      const limits = expected[name];
      const actual = result.phases.find(p => p.phase === name);
      if (!actual) { if (!result.failure) { entry.broken = [...(entry.broken || []), `missing ${name} phase`]; broken++; } continue; }
      const problems = [];
      const optional = limits.optionalMedia || [];
      const later = optionalBytes(result.phases, actual, optional);
      const judgedBytes = actual.ownBytes + later.bytes;
      const notes = later.counted.length ? [`counted ${later.bytes} bytes for optional media not fetched here: ${later.counted.join(', ')}`] : [];
      if (judgedBytes > limits.budgetBytes) problems.push(`own bytes ${actual.ownBytes}${later.bytes ? ` with ${later.bytes} for optional media` : ''} > budget ${limits.budgetBytes} (baseline ${limits.baselineBytes})`);
      for (const media of later.never) problems.push(`optional media ${media} was not fetched in a later phase either, so its bytes cannot be counted`);
      const dyn = limits.dynamicMedia;
      let expectedMedia = limits.media;
      if (dyn) {
        problems.push(...dynamicProblems(dyn, actual));
        expectedMedia = [...new Set([...limits.media, ...(actual.dynamicMedia || [])])].sort();
      }
      const extra = actual.media.filter(m => !expectedMedia.includes(m) && !optional.includes(m));
      const missing = expectedMedia.filter(m => !actual.media.includes(m));
      if (extra.length) problems.push(`unexpected media ${extra.join(', ')}`);
      if (missing.length) problems.push(`expected media not fetched ${missing.join(', ')}`);
      if (actual.youtubeRequests > limits.youtubeRequests) problems.push(`YouTube requests before activation: ${actual.youtube.join(', ')}`);
      const status = actual.broken.length ? 'BROKEN' : problems.length ? 'OVER' : 'PASS';
      if (status === 'BROKEN') broken++; else if (status === 'OVER') overruns++;
      entry.phases.push({ phase: name, status, ownBytes: actual.ownBytes, ...(later.bytes ? { judgedBytes } : {}), notes, budgetBytes: limits.budgetBytes,
        baselineBytes: limits.baselineBytes, media: actual.media.length, youtubeRequests: actual.youtubeRequests,
        problems, broken: actual.broken, thirdParty: actual.thirdParty });
    }
    report.pages.push(entry);
    for (const phase of entry.phases) {
      console.error(`${phase.status} ${result.url} ${phase.phase}: own ${phase.ownBytes}/${phase.budgetBytes} bytes, `
        + `${phase.media} media, ${phase.youtubeRequests} YouTube, ${phase.thirdParty.length} third-party (not judged)`
        + [...phase.notes, ...phase.problems, ...phase.broken].map(p => `\n  ${p}`).join(''));
    }
    for (const problem of entry.broken || []) console.error(`BROKEN ${result.url}: ${problem}`);
  }
  report.status = broken ? 'broken' : overruns ? 'over-budget' : 'pass';
  console.log(JSON.stringify(report));
  process.exit(broken ? 2 : overruns ? 1 : 0);
}
