// Small local fixtures for media-network.mjs --budget: a passing page, a too
// large resource, a missing image, an aborted transfer, an early YouTube
// iframe, a missing measurement phase and dynamic recent-card media rules
// (rotated card, eager leak at top, over max, stray image, unfetched card, too
// heavy card, card from another host and no cards at all), the home page's post tile
// (its picture rotated, absent and unfetched, every card's picture gone beside it, a fourth card
// in its place, and a written baseline whose tile shares its picture with a late lazy image), images far apart on the
// way (`pass`, without the changing Read next cards), a film that loads on its own and a picture
// that may load or not (`optionalMedia`).
// Each must give its own verdict: pass (0), over budget (1) or broken run (2).
// No external network is used: budget runs resolve YouTube hosts to nothing.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
  // The home page's post tile shows the first card's picture at the top of the page (t1522).
  '/log/dyn-tile.html': page(`${fixedImg}<div class="tile-post"><img src="card-v2.png" loading="lazy" width="10" height="10" alt=""></div>`,
    '<img src="card-v2.png" loading="lazy" width="10" height="10" alt=""><img src="card.png" loading="lazy" width="10" height="10" alt="">'),
  // A home page for --write-baseline: card-v2.png changes with the newest post (the post tile and the
  // first card show it), while card.png is a project's picture that the second card happens to show too.
  '/log/': page(`${fixedImg}<div class="bento"><div class="tile tile-post"><img src="card-v2.png" loading="lazy" width="10" height="10" alt=""></div>`
    + '<div class="tile"><img src="card.png" width="10" height="10" alt=""></div></div>',
    '<img src="card-v2.png" loading="lazy" width="10" height="10" alt=""><img src="card.png" loading="lazy" width="10" height="10" alt="">'),
  '/log/dyn-tile-none.html': page(`${fixedImg}<div class="tile-post"></div>`, '<img src="card-v2.png" loading="lazy" width="10" height="10" alt="">'),
  '/log/dyn-tile-hidden.html': page(`${fixedImg}<div class="tile-post"><img src="card-v2.png" loading="lazy" style="display:none" width="10" height="10" alt=""></div>`,
    '<img src="card.png" loading="lazy" width="10" height="10" alt="">'),
  // The tile keeps its picture and every card has lost its own: counted together they passed (t1522 review).
  '/log/dyn-tile-no-cards.html': page(`${fixedImg}<div class="tile-post"><img src="card-v2.png" loading="lazy" width="10" height="10" alt=""></div>`),
  // No picture in the tile, and a fourth card where three are the most.
  '/log/dyn-tile-four-cards.html': page(`${fixedImg}<div class="tile-post"></div>`,
    ['card.png', 'card-v2.png', 'stray.png', 'small.png'].map(file => `<img src="${file}" loading="lazy" width="10" height="10" alt="">`).join('')),
  // A home page whose newest post happens to use a project's picture: a lazy tile far down shows the same
  // file as the post tile and the first card. With the next post only the tile and the card change.
  '/log/late/': page(`<img src="/log/small.png" width="10" height="10" alt=""><div class="bento"><div class="tile tile-post"><img src="/log/card-v2.png" loading="lazy" width="10" height="10" alt=""></div></div>`,
    '<img src="/log/card-v2.png" loading="lazy" width="10" height="10" alt="">') + '<p><img src="/log/card-v2.png" loading="lazy" width="10" height="10" alt=""></p>',
  '/log/late-next/': page(`<img src="/log/small.png" width="10" height="10" alt=""><div class="bento"><div class="tile tile-post"><img src="/log/stray.png" loading="lazy" width="10" height="10" alt=""></div></div>`,
    '<img src="/log/stray.png" loading="lazy" width="10" height="10" alt="">') + '<p><img src="/log/card-v2.png" loading="lazy" width="10" height="10" alt=""></p>',
  '/log/late-bare/': page(`<img src="/log/small.png" width="10" height="10" alt=""><div class="bento"><div class="tile tile-post"></div></div>`,
    '<img src="/log/card.png" loading="lazy" width="10" height="10" alt="">') + '<p><img src="/log/card-v2.png" loading="lazy" width="10" height="10" alt=""></p>',
  '/log/pass.html': page(`${fixedImg}<p style="margin-top:9000px"><img src="stray.png" loading="lazy" width="10" height="10" alt=""></p><nav class="read-next"><img src="card.png" loading="lazy" width="10" height="10" alt=""></nav><div style="height:9000px"></div>`),
  '/log/film-eager.html': page(`${fixedImg}<video src="film.mp4" preload="auto" muted></video>`),
};
// The home page's fifth project picture stands at the edge of the fetch-ahead distance (edgeMedia in
// media-network.mjs, t1522): in these home pages it loads on the way down, as below a long text in the post
// tile, and in near/ at once, as below a short one. Either page must pass a baseline written on the other kind.
const edge = loading => `<p><img src="/log/assets/img/projects/corecad-1368.webp"${loading} width="10" height="10" alt=""></p>`;
for (const home of ['/log/', '/log/late/', '/log/late-next/', '/log/late-bare/']) routes[home] += edge(' loading="lazy"');
routes['/log/near/'] = routes['/log/'].replace(/src="(?!\/)/g, 'src="/log/').replace(edge(' loading="lazy"'), edge(''));
const files = { '/log/assets/img/projects/corecad-1368.webp': image(1800), '/log/small.png': image(2000), '/log/card.png': image(3000), '/log/card-v2.png': image(2500),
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
const tilePhases = {
  top: { ...phases(fixedOnly).top, dynamicMedia: { selector: '.tile-post img', min: 0, max: 1 } },
  'cards-visible': phases(fixedOnly, [latestDyn, { selector: '.tile-post img', min: 0, max: 1 }])['cards-visible'],
};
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
  ['post tile picture rotated', 'dyn-tile.html', tilePhases, 0, /PASS .*dyn-tile\.html top: own \d+\/20000 bytes, 2 media[\s\S]*PASS .*dyn-tile\.html cards-visible: own \d+\/20000 bytes, 3 media/],
  ['post tile without a picture', 'dyn-tile-none.html', tilePhases, 0, /PASS .*dyn-tile-none\.html top: own \d+\/20000 bytes, 1 media[\s\S]*PASS .*dyn-tile-none\.html cards-visible: own \d+\/20000 bytes, 2 media/],
  ['post tile picture unfetched', 'dyn-tile-hidden.html', tilePhases, 1, /OVER .*dyn-tile-hidden\.html top[\s\S]*expected media not fetched \/log\/card-v2\.png/],
  ['post tile with a picture and no card pictures', 'dyn-tile-no-cards.html', tilePhases, 1, /OVER .*dyn-tile-no-cards\.html cards-visible[\s\S]*dynamic media \.latest img count 0 < min 1/],
  ['a fourth card instead of a tile picture', 'dyn-tile-four-cards.html', tilePhases, 1, /OVER .*dyn-tile-four-cards\.html cards-visible[\s\S]*dynamic media \.latest img count 4 > max 3/],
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
const run = (budget, site = base) => new Promise(resolve => execFile(process.execPath,
  [new URL('media-network.mjs', import.meta.url).pathname, site, '--budget', budget],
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
  // A written baseline lists a picture as fixed only if an image outside every changing selector shows it.
  const writeBaseline = async (file, site) => {
    const write = await new Promise(resolve => execFile(process.execPath,
      [new URL('media-network.mjs', import.meta.url).pathname, site, '--write-baseline', file, '--home'],
      { timeout: 240000, env: { ...process.env, MEDIA_BUDGET_COMMIT: 'fixture' } }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stderr })));
    assert.equal(write.code, 0, `write a baseline for ${site}: exit ${write.code}\n${write.stderr}`);
    const [home, ...rest] = JSON.parse(await readFile(file, 'utf8')).pages;
    assert.equal(rest.length, 0);
    return Object.fromEntries(Object.entries(home.phases).map(([name, phase]) => [name, [phase.media, [phase.dynamicMedia].flat().map(group => group.selector)]]));
  };
  const written = join(directory, 'written.json');
  assert.deepEqual(await writeBaseline(written, base), {
    top: [['/log/card.png', '/log/small.png'], ['.bento .tile-post img']],
    'cards-visible': [['/log/assets/img/projects/corecad-1368.webp', '/log/card.png', '/log/small.png'], ['.latest img', '.bento .tile-post img']],
  });
  const again = await run(written);
  assert.equal(again.code, 0, `the written baseline passes its own page\n${again.stderr}`);
  assert.match(again.stderr, /top: own[^\n]*\n  counted \d+ bytes for optional media not fetched here: \/log\/assets\/img\/projects\/corecad-1368\.webp/);
  const near = await run(written, `${base}near/`);
  assert.equal(near.code, 0, `the baseline of a page whose edge picture came late passes the page where it comes at once\n${near.stderr}`);
  assert.doesNotMatch(near.stderr, /counted \d+ bytes/);
  console.log('PASS written baseline: the changing picture is left out of the fixed lists, a project picture that a card shows too stays, and the file passes, also where the edge picture loads at once');
  // A lazy image far down that shows the tile's picture is fixed only where it has loaded: not at the top.
  const late = join(directory, 'late.json');
  assert.deepEqual(await writeBaseline(late, `${base}late/`), {
    top: [['/log/small.png'], ['.bento .tile-post img']],
    'cards-visible': [['/log/assets/img/projects/corecad-1368.webp', '/log/card-v2.png', '/log/small.png'], ['.latest img', '.bento .tile-post img']],
  });
  // The next post's picture is one more file than the shared one was, so only the sets of media are judged here.
  const lateBudget = JSON.parse(await readFile(late, 'utf8'));
  for (const phase of Object.values(lateBudget.pages[0].phases)) phase.budgetBytes = 20000;
  await writeFile(late, JSON.stringify(lateBudget));
  for (const next of ['late/', 'late-next/', 'late-bare/']) {
    const { code, stderr } = await run(late, base + next);
    assert.equal(code, 0, `the baseline of a tile that shares its picture with a late image passes ${next}\n${stderr}`);
  }
  console.log('PASS written baseline: a late lazy image with the tile\'s picture is not fixed at the top, and the next post passes with and without a picture');
} finally {
  server.close();
  await rm(directory, { recursive: true, force: true });
}
