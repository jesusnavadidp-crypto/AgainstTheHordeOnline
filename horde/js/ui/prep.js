// Game-night prep: "Download all card images" on the start page. Looks up every card of every Horde
// (built-in, community, saved) and the player's saved decks, then stores their images in the
// browser's Cache Storage. The service worker (sw.js) serves card images from that cache first.
import { DECKS, parseDeck } from '../deck.js';
import { parseDecklist } from '../decklist.js';
import { db, ensure, resolveNames, resolveDeck, dbSaveFailed } from '../scryfall.js';
import { cardImageUrls, deckRefs, fmtNum, progressText, tokenParts } from '../cardrefs.js';
import { $ } from './dom.js';

const CACHE = 'horde-card-images-v1';       // same name as in sw.js
const WORKERS = 4;                           // images at a time: polite to Scryfall's image server
const sleep = ms => new Promise(r => setTimeout(r, ms));
const readList = key => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } };
const canCache = typeof caches !== 'undefined';

let job = null;                              // { abort: AbortController } while downloading

// The server says (meta tag) whether it keeps its own copy of the images; the worker reads it from its address.
const LOCAL = document.querySelector('meta[name="images"]')?.content === 'local';
if ('serviceWorker' in navigator) navigator.serviceWorker.register(LOCAL ? 'sw.js?images=local' : 'sw.js').catch(err => console.warn('Image cache unavailable:', err));

// Downloads only pass through the worker (and so fill the server's copy) once it controls this page:
// not on a first visit until it has claimed the page, nor while an older worker without ?images=local still does.
async function workerReady() {
  if (!LOCAL || !('serviceWorker' in navigator)) return;
  const end = Date.now() + 5000;
  while (Date.now() < end && !navigator.serviceWorker.controller?.scriptURL.includes('images=local')) await sleep(150);
}

const msg = (text, cls = '') => { const m = $('#prep-msg'); m.textContent = text; m.className = cls; };
const bar = f => { $('#prep-bar').hidden = f == null; $('#prep-bar i').style.width = `${Math.round((f || 0) * 100)}%`; };

async function showSaved() {
  if (!canCache) { $('#btn-prep').disabled = true; msg('This browser can’t store card images.'); return; }
  try {
    const n = (await (await caches.open(CACHE)).keys()).length;
    if (!job) msg(n ? `${fmtNum(n)} card images saved` : '');
  } catch {}
}

// Every Scryfall id a game could need: Hordes, saved Hordes, your saved decks, and the tokens they make.
async function allCards(signal) {
  const ids = new Set();
  const lists = [...DECKS.map(d => ({ name: d.name, file: d.file })), ...readList('horde.customDecks').map(d => ({ name: d.name, text: d.text }))];
  let i = 0;
  for (const l of lists) {
    if (signal.aborted) return null;
    msg(`Looking up card data: ${l.name} (${++i} / ${lists.length})`);
    try {
      const { refs, unnamed } = deckRefs(parseDeck(l.text ?? await fetch(l.file).then(r => r.text())));
      if (unnamed.length) await resolveNames(unnamed);
      for (const id of [...refs, ...unnamed.map(e => e.ref)]) if (id) ids.add(id);
    } catch (err) { console.warn('Skipped', l.name, err); }
  }
  for (const d of readList('horde.myDecks')) {
    if (signal.aborted) return null;
    msg(`Looking up card data: ${d.name || 'your deck'}`);
    try {
      let cards;
      if (/^https?:\/\//i.test(d.input)) {
        const r = await fetch('/api/deck?url=' + encodeURIComponent(d.input));
        if (!r.ok) throw new Error('import failed');
        cards = (await r.json()).cards;
      } else cards = parseDecklist(d.input).cards;
      cards = cards.filter(c => c.section === 'main' || c.section === 'commander');
      await resolveDeck(cards);
      for (const c of cards) if (c.ref) ids.add(c.ref);
    } catch (err) { console.warn('Skipped', d.name, err); }
  }
  // ensure() waits between Scryfall requests (their API asks for 50–100 ms).
  await ensure([...ids]);
  const parts = tokenParts(db, [...ids]);
  if (parts.length) { msg('Looking up tokens…'); await ensure(parts); }
  return [...ids, ...parts];
}

async function download() {
  const abort = new AbortController(), { signal } = abort;
  job = { abort };
  const btn = $('#btn-prep');
  btn.textContent = 'Cancel'; btn.classList.add('busy');
  bar(0);
  try { await navigator.storage?.persist?.(); } catch {}   // ask the browser not to clear it when space runs low
  await workerReady();
  let done = 0, failed = 0, total = 0, full = false;
  try {
    const ids = await allCards(signal);
    if (!ids) throw new DOMException('', 'AbortError');
    const urls = cardImageUrls(db, ids, DECKS.map(d => d.feature).filter(Boolean));
    const cache = await caches.open(CACHE);
    const have = new Set((await cache.keys()).map(r => r.url));
    const todo = urls.filter(u => !have.has(u));
    total = urls.length; done = total - todo.length;
    const tick = () => { msg(progressText(done, total)); bar(total ? done / total : 1); };
    tick();
    let next = 0;
    const worker = async () => {
      while (next < todo.length && !signal.aborted && !full) {
        const url = todo[next++];
        try {
          const res = await fetch(url, { mode: 'cors', credentials: 'omit', signal });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          await cache.put(url, res);
          done++;
        } catch (err) {
          if (err.name === 'QuotaExceededError') full = true;
          else if (err.name !== 'AbortError') failed++;
        }
        tick();
        await sleep(25);
      }
    };
    await Promise.all(Array.from({ length: WORKERS }, worker));
    if (signal.aborted) throw new DOMException('', 'AbortError');
    if (full) msg(`Browser storage is full: ${fmtNum(done)} of ${fmtNum(total)} images saved. Free some space and try again.`, 'warn');
    else if (failed) msg(`${fmtNum(done)} of ${fmtNum(total)} images saved; ${fmtNum(failed)} couldn’t be downloaded. Try again to fetch the rest.`, 'warn');
    else msg(`All ${fmtNum(total)} card images saved. Games will start fast, even offline from Scryfall.`, 'ok');
    if (dbSaveFailed) msg($('#prep-msg').textContent + ' Card data didn’t fit in storage, so it loads from Scryfall again next visit.', 'warn');
  } catch (err) {
    if (err.name === 'AbortError') msg(total ? `Stopped: ${fmtNum(done)} / ${fmtNum(total)} images saved.` : 'Stopped.');
    else if (err.name === 'QuotaExceededError') msg('Browser storage is full. Free some space and try again.', 'warn');
    else { console.error(err); msg('Download failed: ' + (err.message || 'Scryfall could not be reached') + '. Try again later.', 'warn'); }
  } finally {
    job = null;
    btn.textContent = 'Download all card images'; btn.classList.remove('busy');
    bar(null);
  }
}

$('#btn-prep').addEventListener('click', () => { if (job) job.abort.abort(); else download(); });
showSaved();
