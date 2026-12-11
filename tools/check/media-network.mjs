// Cold mobile transfer measurements, including cross-origin iframe resources.
//
//   node media-network.mjs [base-URL] [--home]          measure (prints JSON, no verdict)
//   node media-network.mjs [base-URL] --budget FILE      check the budget file's pages
//   node media-network.mjs [base-URL] --write-baseline FILE   measure the default pages
//                                                        and write a new budget file
//
// Budget mode judges only deterministic things per page and phase: same-origin
// bytes of completed responses, the exact set of same-origin images/media
// fetched, and zero YouTube requests before activation. Third-party analytics
// is reported separately and never decides pass/fail; wall-clock load time is
// not judged. A failed, aborted or unfinished same-origin transfer, an HTTP
// error or a missing measurement phase makes the run BROKEN (exit 2) instead
// of counting as less traffic; a budget overrun exits 1.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const option = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const base = args.find(arg => /^https?:\/\//.test(arg)) || 'http://127.0.0.1:8765/log/';
const budgetFile = option('--budget');
const baselineFile = option('--write-baseline');
const judged = Boolean(budgetFile || baselineFile);
const posts = [
  '2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html',
  '2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html',
  '2026/12/10/one-engine-four-worlds.html',
];
const profile = { viewport: '390x844', deviceScaleFactor: 3, mobile: true, cache: 'cold',
  download: 200000, upload: 75000, latency: 150, cpuSlowdown: 4 };
const youtubeHost = /(^|\.)(youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com)$/;
// Budget runs never reach YouTube even if a page requests it too early; the
// request itself is still recorded and fails the budget.
const blockYoutube = '--host-resolver-rules=MAP *.youtube.com ~NOTFOUND, MAP youtube.com ~NOTFOUND, '
  + 'MAP *.youtube-nocookie.com ~NOTFOUND, MAP *.ytimg.com ~NOTFOUND, MAP *.googlevideo.com ~NOTFOUND';

async function measure(path, scroll, phaseName) {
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
    const local = r => new URL(r.url).origin === origin;
    const relative = r => { const u = new URL(r.url); return decodeURI(u.pathname) + u.search; };
    const snapshot = phase => {
      const external = requests.filter(r => !local(r));
      const youtube = requests.filter(r => youtubeHost.test(new URL(r.url).hostname));
      const own = requests.filter(local);
      return { phase, requests: requests.length, bytes: requests.reduce((n, r) => n + r.bytes, 0),
        thirdPartyRequests: external.length, thirdPartyBytes: external.reduce((n, r) => n + r.bytes, 0),
        youtubeRequests: youtube.length, youtubeBytes: youtube.reduce((n, r) => n + r.bytes, 0),
        unfinished: requests.filter(r => !r.finished && !r.error).length,
        ownRequests: own.length, ownBytes: own.reduce((n, r) => n + (r.finished ? r.bytes : 0), 0),
        media: [...new Set(own.filter(r => r.type === 'image' || r.type === 'media').map(relative))].sort(),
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
      phases.push(snapshot('top'));
      await page.$eval(scroll, element => element.scrollIntoView({ behavior: 'instant', block: 'center' }));
      await settle();
      phases.push(snapshot(phaseName));
    } catch (error) {
      if (!judged) throw error;
      return { url, phases, requests, failure: `${phases.length ? phaseName : 'top'} phase: ${error.message.split('\n')[0]}` };
    }
    return { url, phases, requests };
  } finally { await browser.close(); }
}

const defaults = [
  { path: '', scroll: '.latest', phase: 'cards-visible' },
  ...posts.map(path => ({ path, scroll: '.youtube-preview, iframe', phase: 'video-visible' })),
];

if (!judged) {
  for (const path of args.includes('--home') ? [''] : posts) {
    const { url, phases, requests } = await measure(path, path ? '.youtube-preview, iframe' : '.latest', path ? 'video-visible' : 'cards-visible');
    const compact = phases.map(({ ownRequests, ownBytes, media, youtube, thirdParty, broken, ...rest }) => rest);
    console.log(JSON.stringify({ url, profile: '390x844 DPR3, cold cache, 200 kB/s down, 150 ms RTT, CPU 4x', phases: compact, requests }));
  }
} else if (baselineFile) {
  // A new baseline is written only on request and reviewed as a diff; budget
  // runs never raise limits. Headroom covers server header differences only.
  const headroom = Number(process.env.MEDIA_BUDGET_HEADROOM || 0.02);
  let commit = process.env.MEDIA_BUDGET_COMMIT;
  try { commit ||= execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { commit ||= 'unknown'; }
  const pages = [];
  for (const { path, scroll, phase } of defaults) {
    const result = await measure(path, scroll, phase);
    const broken = result.failure || result.phases.flatMap(p => p.broken).join('; ');
    if (broken) { console.error(`BROKEN ${result.url}: ${broken}`); process.exit(2); }
    pages.push({ path, scroll, phases: Object.fromEntries(result.phases.map(p => [p.phase, {
      baselineBytes: p.ownBytes, budgetBytes: Math.ceil(p.ownBytes * (1 + headroom)), media: p.media,
      youtubeRequests: 0 }])) });
  }
  await writeFile(baselineFile, JSON.stringify({ commit, base, profile, headroom, pages }, null, 2) + '\n');
  console.log(`Wrote ${baselineFile} for ${commit}`);
} else {
  const budget = JSON.parse(await readFile(budgetFile, 'utf8'));
  const report = { budget: budgetFile, baselineCommit: budget.commit, profile, pages: [] };
  let overruns = 0, broken = 0;
  for (const { path, scroll, phases: expected } of budget.pages) {
    const names = Object.keys(expected);
    const result = await measure(path, scroll, names[1]);
    const entry = { url: result.url, phases: [] };
    if (result.failure) { entry.broken = [result.failure]; broken++; }
    for (const name of names) {
      const limits = expected[name];
      const actual = result.phases.find(p => p.phase === name);
      if (!actual) { if (!result.failure) { entry.broken = [...(entry.broken || []), `missing ${name} phase`]; broken++; } continue; }
      const problems = [];
      if (actual.ownBytes > limits.budgetBytes) problems.push(`own bytes ${actual.ownBytes} > budget ${limits.budgetBytes} (baseline ${limits.baselineBytes})`);
      const extra = actual.media.filter(m => !limits.media.includes(m));
      const missing = limits.media.filter(m => !actual.media.includes(m));
      if (extra.length) problems.push(`unexpected media ${extra.join(', ')}`);
      if (missing.length) problems.push(`expected media not fetched ${missing.join(', ')}`);
      if (actual.youtubeRequests > limits.youtubeRequests) problems.push(`YouTube requests before activation: ${actual.youtube.join(', ')}`);
      const status = actual.broken.length ? 'BROKEN' : problems.length ? 'OVER' : 'PASS';
      if (status === 'BROKEN') broken++; else if (status === 'OVER') overruns++;
      entry.phases.push({ phase: name, status, ownBytes: actual.ownBytes, budgetBytes: limits.budgetBytes,
        baselineBytes: limits.baselineBytes, media: actual.media.length, youtubeRequests: actual.youtubeRequests,
        problems, broken: actual.broken, thirdParty: actual.thirdParty });
    }
    report.pages.push(entry);
    for (const phase of entry.phases) {
      console.error(`${phase.status} ${result.url} ${phase.phase}: own ${phase.ownBytes}/${phase.budgetBytes} bytes, `
        + `${phase.media} media, ${phase.youtubeRequests} YouTube, ${phase.thirdParty.length} third-party (not judged)`
        + [...phase.problems, ...phase.broken].map(p => `\n  ${p}`).join(''));
    }
    for (const problem of entry.broken || []) console.error(`BROKEN ${result.url}: ${problem}`);
  }
  report.status = broken ? 'broken' : overruns ? 'over-budget' : 'pass';
  console.log(JSON.stringify(report));
  process.exit(broken ? 2 : overruns ? 1 : 0);
}
