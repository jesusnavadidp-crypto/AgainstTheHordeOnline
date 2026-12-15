// Service worker: card images from Scryfall's image server, cache first.
// "Download all card images" on the start page fills the same cache, so a game starts fast and
// shows its cards even when Scryfall is slow or unreachable. Only card images go through here:
// the app's own files always come from the server, so a new build is never hidden by a cache.
const CACHE = 'horde-card-images-v1';
const HOST = 'cards.scryfall.io';
// prep.js registers "sw.js?images=local" when the server keeps its own copy of the images (/cards/...).
const LOCAL = new URL(self.location).searchParams.get('images') === 'local';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).hostname !== HOST) return;
  e.respondWith(image(e.request));
});

async function image(req) {
  const url = req.url;
  const cache = await caches.open(CACHE);
  const hit = await cache.match(url, { ignoreVary: true });
  if (hit) return hit;
  // The server's own copy first (it fetches from Scryfall once and keeps it); a short timeout so a slow
  // or sleeping server never holds a card up. The browser cache still keys on the Scryfall address.
  if (LOCAL) {
    try {
      const r = await fetch('/cards' + new URL(url).pathname, { signal: AbortSignal.timeout(4000) });
      if (r.ok && /^image\//.test(r.headers.get('content-type') || '')) { cache.put(url, r.clone()).catch(() => {}); return r; }
    } catch {}
  }
  let res = null;
  try {
    // A CORS response (Scryfall allows it) is stored at its real size; an opaque one would be padded.
    res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (res.ok) { cache.put(url, res.clone()).catch(() => {}); return res; }   // storage full: still show the card
  } catch {}
  // Offline: a zoomed card asks for the large picture, which the download skips; show the normal one.
  const alt = url.replace(/\/(large|png|border_crop)\//, '/normal/').replace(/\.png(\?|$)/, '.jpg$1');
  const near = alt !== url && await cache.match(alt, { ignoreVary: true });
  return near || res || fetch(req);
}
