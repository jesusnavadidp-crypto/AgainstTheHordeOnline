// Server card image cache: path validation, hit/miss, shared fetches, failures, size cap. No real network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { createImageCache, imageKey } from '../server/images.js';

const ID = 'be22faba-07e0-4036-b700-82769989250b';
const P = `/cards/normal/front/b/e/${ID}.jpg`;
const JPG = Buffer.from('fake-jpeg-bytes');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'img-test-'));
const upstreamOk = (body = JPG, type = 'image/jpeg') => async () => new Response(body, { status: 200, headers: { 'content-type': type } });

// Serves createImageCache().handle on a free port; returns a getter and a close.
async function serve(opts) {
  const cache = createImageCache(opts);
  const srv = http.createServer((req, res) => cache.handle(req, res));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const get = (p, init) => fetch(`http://127.0.0.1:${srv.address().port}${p}`, init);
  return { cache, get, close: () => srv.close() };
}

test('imageKey accepts only Scryfall layouts', () => {
  assert.equal(imageKey(P).rel, `normal/front/b/e/${ID}.jpg`);
  assert.equal(imageKey(`/cards/png/back/b/e/${ID}.png`).type, 'image/png');
  for (const bad of [
    `/cards/../etc/passwd`, `/cards/normal/front/b/e/../../../x.jpg`, `/cards/normal/front/b/e/${ID}.jpg/`,
    `/cards/huge/front/b/e/${ID}.jpg`, `/cards/normal/side/b/e/${ID}.jpg`, `/cards/normal/front/a/e/${ID}.jpg`,
    `/cards/normal/front/b/a/${ID}.jpg`, `/cards/normal/front/b/e/${ID}.gif`, `/cards/png/front/b/e/${ID}.jpg`,
    `/cards/normal/front/b/e/${ID}.png`, `/cards/normal/front/b/e/${ID.toUpperCase()}.jpg`, `/cards/normal/front/b/e/x.jpg`,
    `/cards/normal/front/b/e/${ID}.jpg%00`, `/cards//normal/front/b/e/${ID}.jpg`, `/other/normal/front/b/e/${ID}.jpg`,
  ]) assert.equal(imageKey(bad), null, bad);
});

test('miss fetches from the right Scryfall address, stores, then hits from disk', async () => {
  const urls = [];
  const dir = tmp();
  const s = await serve({ dir, fetchUpstream: async (u, o) => { urls.push(u); assert.ok(o.signal); return upstreamOk()(); } });
  const r1 = await s.get(P + '?1234567');
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get('content-type'), 'image/jpeg');
  assert.equal(r1.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.deepEqual(Buffer.from(await r1.arrayBuffer()), JPG);
  assert.deepEqual(fs.readFileSync(path.join(dir, `normal/front/b/e/${ID}.jpg`)), JPG);
  const r2 = await s.get(P + '?other');   // the query string isn't part of the key
  assert.deepEqual(Buffer.from(await r2.arrayBuffer()), JPG);
  assert.deepEqual(urls, [`https://cards.scryfall.io/normal/front/b/e/${ID}.jpg`]);
  s.close();
});

test('concurrent requests share one upstream fetch', async () => {
  let calls = 0, open;
  const gate = new Promise(r => { open = r; });
  const s = await serve({ dir: tmp(), fetchUpstream: async () => { calls++; await gate; return upstreamOk()(); } });
  const reqs = [1, 2, 3, 4].map(() => s.get(P));
  await new Promise(r => setTimeout(r, 50));
  open();
  for (const r of await Promise.all(reqs)) assert.equal(r.status, 200);
  assert.equal(calls, 1);
  s.close();
});

test('at most 6 upstream fetches at once', async () => {
  let now = 0, peak = 0, open;
  const gate = new Promise(r => { open = r; });
  const s = await serve({ dir: tmp(), fetchUpstream: async () => { peak = Math.max(peak, ++now); await gate; now--; return upstreamOk()(); } });
  const ids = Array.from({ length: 12 }, (_, i) => `be22faba-07e0-4036-b700-8276998925${String(i).padStart(2, '0')}`);
  const reqs = ids.map(id => s.get(`/cards/small/front/b/e/${id}.jpg`));
  await new Promise(r => setTimeout(r, 100));
  assert.equal(peak, 6);
  open();
  for (const r of await Promise.all(reqs)) assert.equal(r.status, 200);
  s.close();
});

test('failures are not cached and answer 502 with no-store', async () => {
  const dir = tmp();
  let mode = 'status', calls = 0;
  const bad = {
    status: () => new Response('no', { status: 404, headers: { 'content-type': 'image/jpeg' } }),
    type: () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    redirect: () => new Response('', { status: 302, headers: { location: 'https://evil.example/x.jpg' } }),
    throws: () => { throw new Error('network down'); },
    huge: () => new Response(Buffer.alloc(9 * 1024 * 1024), { status: 200, headers: { 'content-type': 'image/jpeg' } }),
  };
  const s = await serve({ dir, fetchUpstream: async () => { calls++; return bad[mode](); } });
  for (mode of Object.keys(bad)) {
    const r = await s.get(P);
    assert.equal(r.status, 502, mode);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(fs.existsSync(path.join(dir, 'normal')), false, mode + ' wrote nothing');
  }
  mode = 'ok'; bad.ok = upstreamOk();
  assert.equal((await s.get(P)).status, 200, 'recovers on the next request');
  assert.equal(calls, 6);
  s.close();
});

test('size cap: still served, not stored', async () => {
  const dir = tmp();
  const s = await serve({ dir, maxBytes: 10, fetchUpstream: upstreamOk() });   // JPG is 15 bytes
  const r = await s.get(P);
  assert.equal(r.status, 200);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), JPG);
  assert.equal(fs.existsSync(path.join(dir, 'normal')), false);
  s.close();
});

test('an unwritable folder still serves the image', async () => {
  const dir = tmp(), blocker = path.join(dir, 'file');
  fs.writeFileSync(blocker, 'x');
  const s = await serve({ dir: blocker, fetchUpstream: upstreamOk() });   // a file where the folder should be
  assert.equal((await s.get(P)).status, 200);
  s.close();
});

test('startup counts existing files toward the cap and clears stale temp files', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'x/y'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'x/y/a.jpg'), Buffer.alloc(100));
  fs.writeFileSync(path.join(dir, 'x/y/b.jpg.1.tmp'), 'half');
  const c = createImageCache({ dir, fetchUpstream: upstreamOk() });
  await c.ready;
  assert.equal(c.used, 100);
  assert.equal(fs.existsSync(path.join(dir, 'x/y/b.jpg.1.tmp')), false);
});

test('invalid paths and methods are 404 and never reach upstream', async () => {
  let calls = 0;
  const s = await serve({ dir: tmp(), fetchUpstream: async () => { calls++; return upstreamOk()(); } });
  assert.equal((await s.get('/cards/../../etc/passwd')).status, 404);
  assert.equal((await s.get(`/cards/normal/front/b/e/${ID}.gif`)).status, 404);
  assert.equal((await s.get(P, { method: 'POST' })).status, 404);
  assert.equal(calls, 0);
  s.close();
});

// The real server: /cards is a plain 404 unless IMAGE_CACHE_DIR is set, and the page is told which.
test('server: disabled by default, enabled by IMAGE_CACHE_DIR', async () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const run = async (env) => {
    const port = await new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
    const child = spawn('node', ['server.js'], { cwd: path.join(here, '../server'), env: { ...process.env, IMAGE_CACHE_DIR: '', ...env, PORT: port, ROOMS_FILE: path.join(tmp(), 'rooms.json') }, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((r, no) => {
      child.stdout.on('data', d => String(d).includes('Horde Table on') && r());
      child.on('exit', code => no(new Error(`the server didn't start (exit ${code}): run npm run build`)));
    });
    try {
      const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
      const meta = html.match(/<meta name="images" content="(\w+)">/)?.[1];
      const miss = await fetch(`http://127.0.0.1:${port}/cards/normal/front/b/e/x.jpg`)  // invalid on purpose: no upstream call;
      return { meta, status: miss.status };
    } finally { child.kill(); }
  };
  assert.deepEqual(await run({}), { meta: 'off', status: 404 });
  const on = await run({ IMAGE_CACHE_DIR: tmp(), HOST: '127.0.0.1' });
  assert.equal(on.meta, 'local');
  assert.equal(on.status, 404);
});
