// Small local fixtures for media-network.mjs --budget: a passing page, a too
// large resource, a missing image, an aborted transfer, an early YouTube
// iframe, a missing measurement phase and dynamic recent-card media rules
// (rotated card, eager leak at top, over max, stray image, unfetched card, too
// heavy card, card from another host and no cards at all), images far apart on the
// way (`pass`, without the changing Read next cards), a film that loads on its own and a picture
// that may load or not (`optionalMedia`).
// Each must give its own verdict: pass (0), over budget (1) or broken run (2).
// No external network is used: budget runs resolve YouTube hosts to nothing.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

// A valid 1×1 PNG padded to about `size` bytes with a tEXt chunk the decoder
// must read before the pixels, so the browser downloads all of it.
const chunk = (type, data) => {
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
};
const image = size => {
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  const pixels = chunk('IDAT', deflateSync(Buffer.from([0, 0x5a])));
  const fixed = 8 + 25 + pixels.length + 12 + 12 + 8;
  const text = Buffer.concat([Buffer.from('Comment\0'), Buffer.alloc(Math.max(0, size - fixed), 0x61)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header),
    chunk('tEXt', text), pixels, chunk('IEND', Buffer.alloc(0))]);
};
const head = '<!doctype html><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,">';
const page = (body, latest = 'cards') => `${head}${body}`
  + `<div class="latest" style="margin-top:4000px">${latest}</div>`;
const images = '<img src="small.png" width="10" height="10" alt=""><img src="card.png" width="10" height="10" alt="">';
const fixedImg = '<img src="small.png" width="10" height="10" alt="">';
const routes = {
  '/log/ok.html': page(images),
  '/log/large.html': page('<img src="large.png" width="10" height="10" alt="">'),
  '/log/missing.html': page('<img src="gone.png" width="10" height="10" alt="">'),
  '/log/aborted.html': page('<img src="cut.png" width="10" height="10" alt="">'),
  '/log/iframe.html': page(`${images}<iframe src="https://www.youtube-nocookie.com/embed/fixture" title="early"></iframe>`),
  '/log/no-phase.html': head + images,
  '/log/dyn-rotated.html': page(fixedImg, '<img src="card-v2.png" loading="lazy" width="10" height="10" alt="">'),
  '/log/dyn-eager.html': page(fixedImg, '<img src="card-v2.png" width="10" height="10" alt="">'),
  '/log/dyn-over-max.html': page(fixedImg, '<img src="card.png" loading="lazy" width="10" height="10" alt=""><img src="card-v2.png" loading="lazy" width="10" height="10" alt="">'),
  '/log/dyn-stray.html': page(fixedImg, '<img src="card-v2.png" loading="lazy" width="10" height="10" alt="">')
    + '<img src="stray.png" loading="lazy" width="10" height="10" alt="">',
  '/log/dyn-unfetched.html': page(fixedImg, '<img src="card-v2.png" loading="lazy" style="display:none" width="10" height="10" alt="">'),
  '/log/dyn-heavy.html': page(fixedImg, '<img src="large.png" loading="lazy" width="10" height="10" alt="">'),
  // The same server under another host name, so the image loads without external network.
  get '/log/dyn-external.html'() {
    return page(fixedImg, `<img src="http://localhost:${server.address().port}/log/large.png" loading="lazy" width="10" height="10" alt="">`);
  },
  '/log/dyn-none.html': page(fixedImg),
  '/log/pass.html': page(`${fixedImg}<p style="margin-top:9000px"><img src="stray.png" loading="lazy" width="10" height="10" alt=""></p><nav class="read-next"><img src="card.png" loading="lazy" width="10" height="10" alt=""></nav><div style="height:9000px"></div>`),
  '/log/film-eager.html': page(`${fixedImg}<video src="film.mp4" preload="auto" muted></video>`),
};
const files = { '/log/small.png': image(2000), '/log/card.png': image(3000), '/log/card-v2.png': image(2500),
  '/log/stray.png': image(1500), '/log/large.png': image(100000), '/log/film.mp4': Buffer.alloc(3000) };

const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (routes[path]) { response.writeHead(200, { 'Content-Type': 'text/html' }); return response.end(routes[path]); }
  if (files[path]) { response.writeHead(200, { 'Content-Type': 'image/png' }); return response.end(files[path]); }
  if (path === '/log/cut.png') {  // promise 50 kB, send 1 kB, then drop the connection
    response.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': 50000 });
    response.write(image(1000));
    return setTimeout(() => request.socket.destroy(), 300);
  }
  response.writeHead(404); response.end('missing');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/log/`;
const directory = await mkdtemp(join(tmpdir(), 'log-media-budget-'));

const phases = (media, dynamicMedia) => ({
  top: { baselineBytes: 0, budgetBytes: 20000, media, youtubeRequests: 0 },
  'cards-visible': { baselineBytes: 0, budgetBytes: 20000, media, ...(dynamicMedia ? { dynamicMedia } : {}), youtubeRequests: 0 },
});
const optional = (expected, optionalMedia) => Object.fromEntries(Object.entries(expected).map(([name, limits]) => [name, { ...limits, optionalMedia }]));
const both = ['/log/card.png', '/log/small.png'];
// pass.html fetches small.png at the top and stray.png on the way: the top may fetch stray.png or not.
const later = (top = {}) => ({
  top: { ...phases(['/log/small.png']).top, optionalMedia: ['/log/stray.png'], ...top },
  'cards-visible': phases(['/log/stray.png', '/log/small.png'])['cards-visible'],
});
const tight = 3500;  // more than the top's own bytes (html and small.png), less than those with stray.png
const fixedOnly = ['/log/small.png'];
const latestDyn = { selector: '.latest img', min: 1, max: 3 };
const cases = [
  ['within budget', 'ok.html', phases(both), 0, /PASS .*ok\.html top: own \d+\/20000 bytes, 2 media/],
  ['too large resource', 'large.html', phases(['/log/large.png']), 1, /OVER .*large\.html top: own \d+\/20000 bytes[\s\S]*own bytes \d+ > budget 20000/],
  ['missing image', 'missing.html', phases(['/log/gone.png']), 2, /BROKEN .*missing\.html top[\s\S]*\/log\/gone\.png: HTTP 404/],
  ['aborted transfer', 'aborted.html', phases(['/log/cut.png']), 2, /BROKEN .*aborted\.html top[\s\S]*\/log\/cut\.png: net::ERR_/],
  ['early iframe', 'iframe.html', phases(both), 1, /OVER .*iframe\.html top[\s\S]*YouTube requests before activation: https:\/\/www\.youtube-nocookie\.com\/embed\/fixture/],
  ['missing phase', 'no-phase.html', phases(both), 2, /BROKEN .*no-phase\.html: cards-visible phase/],
  ['dynamic card rotated', 'dyn-rotated.html', phases(fixedOnly, latestDyn), 0, /PASS .*dyn-rotated\.html top: own \d+\/20000 bytes, 1 media[\s\S]*PASS .*dyn-rotated\.html cards-visible: own \d+\/20000 bytes, 2 media/],
  ['dynamic card eager at top', 'dyn-eager.html', phases(fixedOnly, latestDyn), 1, /OVER .*dyn-eager\.html top[\s\S]*unexpected media \/log\/card-v2\.png/],
  ['dynamic card over max', 'dyn-over-max.html', phases(fixedOnly, { selector: '.latest img', max: 1 }), 1, /OVER .*dyn-over-max\.html cards-visible[\s\S]*dynamic media \.latest img count 2 > max 1/],
  ['dynamic stray media', 'dyn-stray.html', phases(fixedOnly, latestDyn), 1, /OVER .*dyn-stray\.html cards-visible[\s\S]*unexpected media \/log\/stray\.png/],
  ['dynamic card unfetched', 'dyn-unfetched.html', phases(fixedOnly, latestDyn), 1, /OVER .*dyn-unfetched\.html cards-visible[\s\S]*expected media not fetched \/log\/card-v2\.png/],
  ['dynamic card too heavy', 'dyn-heavy.html', phases(fixedOnly, latestDyn), 1, /PASS .*dyn-heavy\.html top[\s\S]*OVER .*dyn-heavy\.html cards-visible[\s\S]*own bytes \d+ > budget 20000/],
  ['dynamic card from another host', 'dyn-external.html', phases(fixedOnly, latestDyn), 1, /OVER .*dyn-external\.html cards-visible[\s\S]*dynamic media from another host http:\/\/localhost:\d+\/log\/large\.png/],
  ['dynamic cards gone', 'dyn-none.html', phases(fixedOnly, latestDyn), 1, /OVER .*dyn-none\.html cards-visible[\s\S]*dynamic media \.latest img count 0 < min 1/],
];
cases.push(
  ['image passed on the way', 'pass.html', { ...phases(fixedOnly), 'cards-visible': phases(both.with(0, '/log/stray.png'))['cards-visible'] }, 0, /PASS .*pass\.html cards-visible: own \d+\/20000 bytes, 2 media/, { pass: 'p > img' }],
  ['image not passed', 'pass.html', { ...phases(fixedOnly), 'cards-visible': phases(both.with(0, '/log/stray.png'))['cards-visible'] }, 1, /OVER .*pass\.html cards-visible[\s\S]*expected media not fetched \/log\/stray\.png/],
  ['film loading on its own', 'film-eager.html', phases(fixedOnly), 1, /OVER .*film-eager\.html top[\s\S]*unexpected media \/log\/film\.mp4/],
  // A picture at the edge of the fetch-ahead distance may load or not; every other picture is still required or unexpected.
  ['optional image fetched', 'ok.html', optional(phases(fixedOnly), ['/log/card.png']), 0, /PASS .*ok\.html top: own \d+\/20000 bytes, 2 media/],
  // Not fetched at the top, fetched on the way: allowed, and its bytes count at the top all the same.
  ['optional image comes later', 'pass.html', later(), 0, /PASS .*pass\.html top: own \d+\/20000 bytes, 1 media[\s\S]*counted \d+ bytes for optional media not fetched here: \/log\/stray\.png/, { pass: 'p > img' }],
  ['optional image comes later and is too much', 'pass.html', later({ budgetBytes: tight }), 1, /OVER .*pass\.html top[\s\S]*own bytes \d+ with \d+ for optional media > budget \d+/, { pass: 'p > img' }],
  ['optional image never fetched', 'pass.html', later(), 1, /OVER .*pass\.html top[\s\S]*optional media \/log\/stray\.png was not fetched in a later phase either/],
  ['optional image beside a missing one', 'pass.html', later({ media: [...fixedOnly, '/log/large.png'] }), 1, /OVER .*pass\.html top[\s\S]*expected media not fetched \/log\/large\.png/, { pass: 'p > img' }],
  ['optional image beside a stray one', 'ok.html', optional(phases([]), ['/log/small.png']), 1, /OVER .*ok\.html top[\s\S]*unexpected media \/log\/card\.png/],
);
const run = budget => new Promise(resolve => execFile(process.execPath,
  [new URL('media-network.mjs', import.meta.url).pathname, base, '--budget', budget],
  { timeout: 240000 }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })));

try {
  const check = async ([name, path, expectedPhases, expected, pattern, options], index) => {
    const budget = join(directory, `budget-${index}.json`);
    await writeFile(budget, JSON.stringify({ commit: 'fixture', pages: [{ path, scroll: '.latest', ...options, phases: expectedPhases }] }));
    const { code, stdout, stderr } = await run(budget);
    assert.equal(code, expected, `${name}: exit ${code}\n${stderr}`);
    assert.match(stderr, pattern, `${name}\n${stderr}`);
    const report = JSON.parse(stdout);
    assert.equal(report.status, ['pass', 'over-budget', 'broken'][expected], name);
    console.log(`PASS ${name}: exit ${code}; ${stderr.trim().split('\n').filter(l => /^\s+\S|BROKEN|OVER/.test(l))[0] ?? stderr.trim().split('\n')[0]}`);
  };
  // Each case is its own process and browser; three at a time.
  const queue = [...cases.entries()];
  await Promise.all([0, 1, 2].map(async () => { while (queue.length) { const [index, item] = queue.shift(); await check(item, index); } }));
} finally {
  server.close();
  await rm(directory, { recursive: true, force: true });
}
