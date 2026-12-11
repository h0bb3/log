// Cold mobile transfer measurements, including cross-origin iframe resources.
import puppeteer from 'puppeteer-core';

const base = process.argv[2] || 'http://127.0.0.1:8765/log/';
const posts = [
  '2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html',
  '2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html',
  '2026/12/10/one-engine-four-worlds.html',
];
for (const path of process.argv.includes('--home') ? [''] : posts) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium',
    args: ['--disable-audio-output'],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    await page.setCacheEnabled(false);
    await page.emulateNetworkConditions({ download: 200000, upload: 75000, latency: 150 });
    await page.emulateCPUThrottling(4);
    const url = new URL(path, base).href;
    const origin = new URL(url).origin;
    const requests = [];
    const records = new Map();
    page.on('request', request => {
      if (!request.url().startsWith('http')) return;
      const record = { url: request.url(), bytes: 0, finished: false };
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
    const snapshot = phase => {
      const external = requests.filter(r => new URL(r.url).origin !== origin);
      const youtube = requests.filter(r => /(^|\.)(youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com)$/.test(new URL(r.url).hostname));
      return { phase, requests: requests.length, bytes: requests.reduce((n, r) => n + r.bytes, 0),
        thirdPartyRequests: external.length, thirdPartyBytes: external.reduce((n, r) => n + r.bytes, 0),
        youtubeRequests: youtube.length, youtubeBytes: youtube.reduce((n, r) => n + r.bytes, 0),
        unfinished: requests.filter(r => !r.finished && !r.error).length };
    };
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await settle();
    const phases = [snapshot('top')];
    await page.$eval(path ? '.youtube-preview, iframe' : '.latest', element => element.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await settle();
    phases.push(snapshot(path ? 'video-visible' : 'cards-visible'));
    console.log(JSON.stringify({ url, profile: '390x844 DPR3, cold cache, 200 kB/s down, 150 ms RTT, CPU 4x', phases, requests }));
  } finally { await browser.close(); }
}
