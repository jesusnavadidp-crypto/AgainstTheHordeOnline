// Optional on-disk cache of Scryfall card images: GET /cards/<scryfall path> (see server.js).
// Off unless IMAGE_CACHE_DIR is set. Only Scryfall's own image layout is accepted, so it can't
// be used as a proxy for anything else and a path can never leave the cache folder.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const UPSTREAM = 'https://cards.scryfall.io/';
const UA = 'card-image-cache/1.0';
const SIZES = ['small', 'normal', 'large', 'png', 'border_crop', 'art_crop'];
const TYPES = { jpg: 'image/jpeg', png: 'image/png' };
const MAX_IMAGE = 8 * 1024 * 1024;   // the biggest real image (png) is well under 2 MB
const PARALLEL = 6, TIMEOUT_MS = 15e3;
const RE = /^\/cards\/([a-z_]+)\/(front|back)\/([0-9a-f])\/([0-9a-f])\/(([0-9a-f])([0-9a-f])[0-9a-f]{6}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|png)$/;

/** The path under the cache folder for a request path, or null if it isn't a Scryfall card image. */
export function imageKey(pathname) {
  const m = RE.exec(pathname);
  if (!m) return null;
  const [, size, face, a, b, id, i0, i1, ext] = m;
  // Scryfall puts an image in folders named after the first two characters of its id; png is the only .png size.
  if (!SIZES.includes(size) || a !== i0 || b !== i1 || (size === 'png') !== (ext === 'png')) return null;
  return { rel: `${size}/${face}/${a}/${b}/${id}.${ext}`, type: TYPES[ext] };
}

/** opts: dir, maxBytes, fetchUpstream(url, { signal }) -> a fetch Response (injectable for tests). */
export function createImageCache({ dir, maxBytes = 5000 * 1048576, fetchUpstream = (url, o) => fetch(url, { ...o, redirect: 'manual', headers: { 'User-Agent': UA } }) }) {
  dir = path.resolve(dir);
  let used = 0;
  // One scan at startup (also removes half-written files from a crash); after that `used` is just counted.
  const ready = (async () => {
    const walk = async (d) => {
      for (const e of await fs.promises.readdir(d, { withFileTypes: true }).catch(() => [])) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.name.endsWith('.tmp')) await fs.promises.rm(p, { force: true });
        else used += (await fs.promises.stat(p).catch(() => null))?.size ?? 0;
      }
    };
    await walk(dir);
  })();

  let running = 0; const queue = [];
  const slot = () => running < PARALLEL ? (running++, Promise.resolve()) : new Promise(r => queue.push(r));
  const release = () => { const next = queue.shift(); if (next) next(); else running--; };
  const inflight = new Map();   // rel -> promise of the image bytes, shared by concurrent requests

  async function download(k) {
    await slot();
    try {
      const res = await fetchUpstream(UPSTREAM + k.rel, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status !== 200) throw new Error('upstream ' + res.status);
      if (!(res.headers.get('content-type') ?? '').toLowerCase().startsWith(k.type)) throw new Error('not an image');
      if (Number(res.headers.get('content-length')) > MAX_IMAGE) throw new Error('too big');
      const chunks = []; let n = 0;
      for await (const c of res.body) { n += c.length; if (n > MAX_IMAGE) throw new Error('too big'); chunks.push(c); }
      if (!n) throw new Error('empty');
      return Buffer.concat(chunks);
    } finally { release(); }
  }

  // Store it unless the folder is full or unwritable: then the image is still served, just not kept.
  async function store(k, buf) {
    await ready;
    if (used + buf.length > maxBytes) return;
    const file = path.join(dir, k.rel), tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(tmp, buf);
      await fs.promises.rename(tmp, file);
      used += buf.length;
    } catch { fs.promises.rm(tmp, { force: true }).catch(() => {}); }
  }

  function fetchAndStore(k) {
    let p = inflight.get(k.rel);
    if (!p) {
      p = download(k).then(async buf => { await store(k, buf); return buf; }).finally(() => inflight.delete(k.rel));
      inflight.set(k.rel, p);
    }
    return p;
  }

  const HEAD = (type, len) => ({ 'Content-Type': type, 'Content-Length': len, 'Cache-Control': 'public, max-age=31536000, immutable' });
  return {
    get used() { return used; },
    /** Answers GET/HEAD /cards/...; anything that isn't a valid card image path is a 404. */
    async handle(req, res) {
      const fail = (code) => { res.writeHead(code, { 'Cache-Control': 'no-store' }); res.end(code === 404 ? 'Not found' : 'Bad gateway'); };
      let pathname;
      try { pathname = new URL(req.url, 'http://x').pathname; } catch { return fail(404); }
      const k = imageKey(pathname);
      if (!k || (req.method !== 'GET' && req.method !== 'HEAD')) return fail(404);
      const file = path.join(dir, k.rel);
      const st = await fs.promises.stat(file).catch(() => null);
      if (st?.isFile()) {
        res.writeHead(200, HEAD(k.type, st.size));
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
      }
      let buf;
      try { buf = await fetchAndStore(k); } catch { return fail(502); }
      res.writeHead(200, HEAD(k.type, buf.length));
      res.end(req.method === 'HEAD' ? undefined : buf);
    },
    ready,
  };
}
