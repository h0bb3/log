// Small local fixtures for media-network.mjs --budget: a passing page, a too
// large resource, a missing image, an aborted transfer, an early YouTube
// iframe and a missing measurement phase. Each must give its own verdict:
// pass (0), over budget (1) or broken run (2). No external network is used:
// budget runs resolve YouTube hosts to nothing.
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
const page = body => `${head}${body}`
  + '<div class="latest" style="margin-top:2400px">cards</div>';
const images = '<img src="small.png" width="10" height="10" alt=""><img src="card.png" width="10" height="10" alt="">';
const routes = {
  '/log/ok.html': page(images),
  '/log/large.html': page('<img src="large.png" width="10" height="10" alt="">'),
  '/log/missing.html': page('<img src="gone.png" width="10" height="10" alt="">'),
  '/log/aborted.html': page('<img src="cut.png" width="10" height="10" alt="">'),
  '/log/iframe.html': page(`${images}<iframe src="https://www.youtube-nocookie.com/embed/fixture" title="early"></iframe>`),
  '/log/no-phase.html': head + images,
};
const files = { '/log/small.png': image(2000), '/log/card.png': image(3000), '/log/large.png': image(100000) };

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

const phases = media => ({ top: { baselineBytes: 0, budgetBytes: 20000, media, youtubeRequests: 0 },
  'cards-visible': { baselineBytes: 0, budgetBytes: 20000, media, youtubeRequests: 0 } });
const both = ['/log/card.png', '/log/small.png'];
const cases = [
  ['within budget', 'ok.html', both, 0, /PASS .*ok\.html top: own \d+\/20000 bytes, 2 media/],
  ['too large resource', 'large.html', ['/log/large.png'], 1, /OVER .*large\.html top: own \d+\/20000 bytes[\s\S]*own bytes \d+ > budget 20000/],
  ['missing image', 'missing.html', ['/log/gone.png'], 2, /BROKEN .*missing\.html top[\s\S]*\/log\/gone\.png: HTTP 404/],
  ['aborted transfer', 'aborted.html', ['/log/cut.png'], 2, /BROKEN .*aborted\.html top[\s\S]*\/log\/cut\.png: net::ERR_/],
  ['early iframe', 'iframe.html', both, 1, /OVER .*iframe\.html top[\s\S]*YouTube requests before activation: https:\/\/www\.youtube-nocookie\.com\/embed\/fixture/],
  ['missing phase', 'no-phase.html', both, 2, /BROKEN .*no-phase\.html: cards-visible phase/],
];
const run = budget => new Promise(resolve => execFile(process.execPath,
  [new URL('media-network.mjs', import.meta.url).pathname, base, '--budget', budget],
  { timeout: 240000 }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })));

try {
  for (const [name, path, media, expected, pattern] of cases) {
    const budget = join(directory, 'budget.json');
    await writeFile(budget, JSON.stringify({ commit: 'fixture', pages: [{ path, scroll: '.latest', phases: phases(media) }] }));
    const { code, stdout, stderr } = await run(budget);
    assert.equal(code, expected, `${name}: exit ${code}\n${stderr}`);
    assert.match(stderr, pattern, `${name}\n${stderr}`);
    const report = JSON.parse(stdout);
    assert.equal(report.status, ['pass', 'over-budget', 'broken'][expected], name);
    console.log(`PASS ${name}: exit ${code}; ${stderr.trim().split('\n').filter(l => /^\s+\S|BROKEN|OVER/.test(l))[0] ?? stderr.trim().split('\n')[0]}`);
  }
} finally {
  server.close();
  await rm(directory, { recursive: true, force: true });
}
