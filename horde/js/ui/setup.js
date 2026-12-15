// The setup screen: game options, the Horde picker (carousel, saved custom lists) and starting a game.
import { buildLibrary, DECKS, parseDeck, shuffle } from '../deck.js';
import { dropRun } from './dispatch.js';
import { db, ensure, resolveNames } from '../scryfall.js';
import { initState, reseat, seatEntries, upgrade } from '../game.js';
import { esc, resetView } from '../view.js';
import { $ } from './dom.js';
import { SAVE, store } from './store.js';
import { launch } from './room.js';
import { renderAll } from './render.js';
import { banner, toast } from './fx.js';
import { editNumber } from './numedit.js';

/* =================== setup screen =================== */
const OPTS = [
  { k: 'players', label: 'Survivors', vals: [[1, '1'], [2, '2'], [3, '3'], [4, '4']] },
  { k: 'life', label: 'Shared starting life', vals: [[20, '20'], [40, '40'], [60, '60'], [80, '80']] },
  { k: 'size', label: 'Horde deck size', vals: [[0.5, '50%'], [0.75, '75%'], [1, '100%'], [2, '200%']] },
  { k: 'draws', label: 'Non-token cards revealed per Horde turn', vals: [[1, '1'], [2, '2'], [3, '3']] },
  { k: 'tokenMult', label: 'Token multiplier', vals: [[1, '×1'], [2, '×2'], [3, '×3'], [4, '×4']] },
  { k: 'safeZoneSize', label: 'Safe zone (no bombs early, even waves)', vals: [[0, 'Off'], [0.2, 'Short'], [0.3, 'Default']] },
];
const TOGGLES = [
  { k: 'hordeLife', label: 'Horde has 20 life (only mills once it hits 0)' },
  { k: 'tokensPersist', label: 'Tokens may go to hand, graveyard and exile' },
];
const opts = { players: 1, life: 20, size: 0.5, draws: 1, tokenMult: 1, safeZoneSize: 0.3, hordeLife: false, tokensPersist: false };
const PRESET_SIZE = { 1: 0.5, 2: 0.75, 3: 1, 4: 1 };
// Rows that also take a typed value (the "Custom" chip): the range allowed, and how it's shown.
const CUSTOM = {
  life: { min: 1, max: 999 },
  size: { min: 10, max: 500, show: v => Math.round(v * 100), read: v => v / 100, unit: '%' },
  draws: { min: 1, max: 10 },
  tokenMult: { min: 1, max: 10, pre: '×' },
};
const customShow = (k, v) => (CUSTOM[k].show ? CUSTOM[k].show(v) : v);
let selDeck = DECKS[0].key;

// Custom Hordes the player saved (this browser only): [{ key: 'u:…', name, text }]
const SAVED_KEY = 'horde.customDecks';
let savedDecks = [];
try { savedDecks = JSON.parse(localStorage.getItem(SAVED_KEY)) || []; } catch {}
function storeSaved() { try { localStorage.setItem(SAVED_KEY, JSON.stringify(savedDecks)); } catch {} }
const savedOf = key => savedDecks.find(d => d.key === key);
const deckText = {};

function renderOpts() {
  $('#opts').innerHTML = OPTS.map(o => `<div class="opt"><label>${o.label}</label><div class="seg">${
    o.vals.map(([v, t]) => `<button data-k="${o.k}" data-v="${v}" class="${opts[o.k] === v ? 'on' : ''}">${t}</button>`).join('')}${customChip(o)}</div></div>`).join('')
    + `<div class="opt">${TOGGLES.map(t => `<label class="toggle"><input type="checkbox" data-t="${t.k}" ${opts[t.k] ? 'checked' : ''}>${t.label}</label>`).join('')}</div>`;
}
function customChip(o) {
  const cu = CUSTOM[o.k];
  if (!cu) return '';
  const own = !o.vals.some(([v]) => v === opts[o.k]);
  return `<button data-custom="${o.k}" class="seg-custom ${own ? 'on' : ''}" title="Type your own value (${cu.min}–${cu.max}${cu.unit || ''})">${
    own ? `${cu.pre || ''}${customShow(o.k, opts[o.k])}${cu.unit || ''}` : 'Custom'}</button>`;
}
// Every choice, in carousel order: the original Hordes, community ones, saved custom lists, a new list.
function deckOrder() {
  return [...DECKS.filter(d => !d.community).map(d => d.key), ...DECKS.filter(d => d.community).map(d => d.key), ...savedDecks.map(d => d.key), 'custom'];
}
function renderDecks() {
  // the mini pictures: every Horde, then saved lists and a new custom list
  const tile = (key, name, art, mark = '') =>
    `<button class="deck ${selDeck === key ? 'sel' : ''} ${art ? '' : 'custom-tile'}" data-deck="${esc(key)}" title="${esc(name)}" style="${art ? `background-image:url('${art}')` : ''}">${mark}</button>`;
  const html = DECKS.filter(d => !d.community).map(d => tile(d.key, d.name, d.feature && db[d.feature]?.art)).join('')
    + `<span class="thumb-sep"></span>`
    + DECKS.filter(d => d.community).map(d => tile(d.key, `${d.name} (by ${d.author})`, d.feature && db[d.feature]?.art)).join('')
    + `<span class="thumb-sep"></span>`
    + savedDecks.map(d => tile(d.key, d.name, null, `<b>${esc(d.name.slice(0, 1).toUpperCase())}</b>`)).join('')
    + tile('custom', 'Custom list', null, '<b>+</b>');
  if ($('#deck-grid').innerHTML !== html) $('#deck-grid').innerHTML = html;
  const sel = $('#deck-grid .sel');
  if (sel) {                       // keep the chosen one centred in the strip
    const g = $('#deck-grid'), gr = g.getBoundingClientRect(), r = sel.getBoundingClientRect();
    g.scrollTo({ left: g.scrollLeft + (r.left + r.width / 2) - (gr.left + gr.width / 2), behavior: 'smooth' });
  }

  // the big picture, cross-faded
  const d = DECKS.find(x => x.key === selDeck), sv = savedOf(selDeck);
  const art = d?.feature ? db[d.feature]?.art || '' : '';
  const hero = $('#hero');
  hero.classList.toggle('plain', !art);
  if (hero.dataset.key !== selDeck || hero.dataset.art !== art) {
    const first = !hero.dataset.key;
    hero.dataset.key = selDeck; hero.dataset.art = art;
    const front = hero.dataset.front || 'a', next = first ? front : front === 'a' ? 'b' : 'a';
    $('#art-' + next).style.backgroundImage = art ? `url('${art}')` : '';
    if (!first) { $('#art-' + next).classList.remove('out'); $('#art-' + front).classList.add('out'); hero.dataset.front = next; }
    else hero.dataset.front = front;
  }
  $('#hero-name').textContent = d ? d.name : sv ? sv.name : 'Custom list';
  $('#hero-credit').innerHTML = d?.community ? `by ${esc(d.author || 'unknown')}${d.source ? ` · <a href="${d.source}" target="_blank" rel="noopener">original deck</a>` : ''}` : '';

  $('#custom-box').hidden = selDeck !== 'custom' && !sv;
  $('#custom-del').hidden = !sv;
  if (sv && $('#custom-box').dataset.for !== sv.key) { $('#custom-name').value = sv.name; $('#custom-text').value = sv.text; }
  if (selDeck === 'custom' && $('#custom-box').dataset.for !== 'custom') { $('#custom-name').value = ''; $('#custom-text').value = ''; }
  $('#custom-box').dataset.for = selDeck;
}
function selectDeck(key) {
  selDeck = key;
  const def = DECKS.find(x => x.key === selDeck);
  if (def?.preset) { Object.assign(opts, def.preset); renderOpts(); }   // e.g. a deck that needs Horde life
  renderDecks();
}
function stepDeck(d) {
  const order = deckOrder();
  selectDeck(order[(order.indexOf(selDeck) + d + order.length) % order.length]);
}
$('#hero').addEventListener('click', e => { const b = e.target.closest('[data-nav]'); if (b) stepDeck(+b.dataset.nav); });
// The dice: any Horde (built-in, community or saved), never the empty custom list or the one already shown.
$('#btn-random').addEventListener('click', () => {
  const pool = deckOrder().filter(k => k !== 'custom' && k !== selDeck);
  if (!pool.length) return;
  selectDeck(pool[Math.floor(Math.random() * pool.length)]);
  const b = $('#btn-random');
  b.classList.remove('roll'); void b.offsetWidth; b.classList.add('roll');
});
// swipe on touch screens
let swipeX = null;
$('#hero').addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && !e.target.closest('.s-settings, .s-custom, .s-thumbs-row')) swipeX = e.clientX; });
$('#hero').addEventListener('pointerup', e => { if (swipeX != null && Math.abs(e.clientX - swipeX) > 50) stepDeck(e.clientX < swipeX ? 1 : -1); swipeX = null; });
document.addEventListener('keydown', e => {
  if ($('#setup').classList.contains('off') || e.target.matches?.('input, textarea, select')) return;
  if (e.key === 'ArrowRight') stepDeck(1); else if (e.key === 'ArrowLeft') stepDeck(-1);
});
$('#opts').addEventListener('click', e => {
  const c = e.target.closest('button[data-custom]');
  if (c) {
    const k = c.dataset.custom, cu = CUSTOM[k];
    editNumber(c, { get: () => customShow(k, opts[k]), min: cu.min, max: cu.max, set: v => { opts[k] = cu.read ? cu.read(v) : v; renderOpts(); } });
    return;
  }
  const b = e.target.closest('button[data-k]');
  if (!b) return;
  const k = b.dataset.k, v = +b.dataset.v;
  opts[k] = v;
  if (k === 'players') { opts.life = 20 * v; opts.size = PRESET_SIZE[v]; }
  renderOpts();
});
$('#opts').addEventListener('change', e => { if (e.target.dataset.t) opts[e.target.dataset.t] = e.target.checked; });
$('#custom-del').addEventListener('click', () => {
  const sv = savedOf(selDeck);
  if (!sv || !confirm(`Delete the saved Horde "${sv.name}"?`)) return;
  savedDecks = savedDecks.filter(d => d !== sv); storeSaved();
  selDeck = 'custom'; renderDecks();
});
$('#deck-grid').addEventListener('click', e => { const b = e.target.closest('[data-deck]'); if (b) selectDeck(b.dataset.deck); });

export async function loadDeckArt() {
  try {
    await Promise.all(DECKS.map(async d => {
      deckText[d.key] = await fetch(d.file).then(r => r.text());
      const s = parseDeck(deckText[d.key]);
      d.feature = d.art || (s.strong[0] || s.main.find(e => e.type === 'creature') || s.main[0])?.ref;
    }));
    await ensure(DECKS.map(d => d.feature));
  } catch (err) { console.warn(err); }
  renderDecks();
}

export function showSetup() {
  $('#setup').classList.remove('off');
  $('#btn-continue').hidden = !localStorage.getItem(SAVE);
  $('#setup-status').textContent = '';
  renderOpts(); renderDecks();
}

// One button: create a room with this Horde (or, already in a room, start a new game for it).
$('#btn-start').addEventListener('click', () => { if (!store.online) store.createWith = true; startGame(); });
$('#btn-continue').addEventListener('click', async () => {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE));
    $('#setup-status').textContent = 'Loading cards…';
    await ensure(Object.values(saved.cards).map(c => c.ref));
    beginWith(saved);
  } catch (err) { $('#setup-status').textContent = 'Could not load the saved game.'; console.error(err); }
});

async function startGame() {
  const btn = $('#btn-start');
  btn.disabled = true;
  const status = $('#setup-status');
  status.textContent = 'Loading cards from Scryfall…';
  try {
    let def = DECKS.find(d => d.key === selDeck);
    let text;
    if (def) text = deckText[def.key] || await fetch(def.file).then(r => r.text());
    else {
      text = $('#custom-text').value;
      const nm = $('#custom-name').value.trim();
      def = { key: 'custom', name: nm || 'Custom', haste: 'all', rules: 'All creatures controlled by the Horde have haste.' };
      if (nm && text.trim()) {             // save / update this Horde for next time
        const sv = savedOf(selDeck) || savedDecks.find(d => d.name === nm);
        if (sv) { sv.name = nm; sv.text = text; } else savedDecks.push({ key: 'u:' + Date.now().toString(36), name: nm, text });
        storeSaved();
      }
    }
    launch(await buildGame(def, text, { ...opts }));
  } catch (err) {
    console.error(err);
    store.createWith = null;
    status.textContent = err.message || 'Something went wrong loading the deck.';
  } finally { btn.disabled = false; }
}

// A fresh game for this Horde list and these options: the library built and shuffled by buildLibrary.
async function buildGame(def, text, o) {
  const sec = parseDeck(text);
  const all = [...sec.main, ...sec.strong, ...sec.tokens];
  if (!sec.main.length) throw new Error('The deck list is empty.');
  if (all.some(e => !e.ref)) await resolveNames(all);
  await ensure(all.map(e => e.ref));
  const missing = [];
  for (const e of all) {
    const d = db[e.ref];
    if (!d) { missing.push(e.name); continue; }
    if (!e.type) e.type = d.token ? 'token' : 'card';
    e.creature = /Creature/.test(d.type);
    e.spell = /\b(Instant|Sorcery)\b/.test(d.type) && !e.creature;
    e.name = e.type === 'token' ? d.name.replace(/ Token$/, '') : e.name;
  }
  sec.main = sec.main.filter(e => db[e.ref]);
  const entries = buildLibrary(sec, { ...o, safeZone: o.safeZoneSize > 0 });
  const tokenRefs = [...new Set([...sec.main, ...sec.tokens].filter(e => e.type === 'token' && db[e.ref]?.token !== false).map(e => e.ref))];
  // A custom list keeps its text, so a rematch can build it again.
  const deck = { key: def.key, name: def.name, rules: def.rules, haste: def.haste, poison: !!def.poison, tokenRefs, ...(DECKS.includes(def) ? {} : { text }) };
  const s = initState({ deck, entries, opts: { ...o, haste: true } });      // whatever the deck's own rule (owner's playtest)
  if (missing.length) s.log.push({ turn: 0, msg: `Could not find: ${missing.join(', ')}` });
  return s;
}

/* ----- rematch: same Horde, same options, same seats and decks, everything reshuffled ----- */
let rematching = false;
export async function rematch() {
  const old = store.state;
  if (!old || rematching) return;
  if (store.busy) { toast('Wait until the Horde finishes its turn.'); return; }
  const room = store.online ? ' for everyone in the room' : '';
  if (!confirm(`Start a rematch${room}? Same Horde and options: the Horde library is rebuilt and reshuffled, life goes back to the start, and every Survivor's deck is reshuffled with a new opening hand.`)) return;
  rematching = true;
  try {
    let def = DECKS.find(d => d.key === old.deck.key), text = old.deck.text;
    if (def) text = deckText[def.key] || await fetch(def.file).then(r => r.text());
    else {
      text ??= savedDecks.find(d => d.name === old.deck.name)?.text;      // games from before custom lists were kept
      if (!text) throw new Error('This game\'s Horde list wasn\'t kept, so it can\'t be rebuilt. Start a new game instead.');
      def = { key: old.deck.key, name: old.deck.name, rules: old.deck.rules, haste: old.deck.haste, poison: old.deck.poison };
    }
    const fresh = await buildGame(def, text, { ...old.opts });
    const orders = {};
    for (const id in old.seats || {}) orders[id] = shuffle([...Array(seatEntries(old, id).filter(e => e.section === 'main').length).keys()]);
    $('#result').classList.remove('on');
    launch(reseat(fresh, old, orders));
  } catch (err) {
    console.error(err);
    toast(err.message || 'Could not start the rematch.');
  } finally { rematching = false; }
}
$('#btn-rematch').addEventListener('click', rematch);
$('#btn-rematch-top').addEventListener('click', rematch);

export function beginWith(s) {
  s = upgrade(s);                                    // a game saved by an older version
  dropRun();
  store.state = s; store.history = []; store.dismissed = {}; store.busy = false;
  resetView();
  $('#setup').classList.add('off');
  $('#deck-title').textContent = `${s.deck.name} Horde`;
  $('#rules-chip').textContent = s.deck.rules;
  $('#rules-chip').title = s.deck.rules;
  renderAll(null);
  if (s.phase === 'setup' && s.turn === 0 && s.setupLeft === 3) banner('SURVIVORS PREPARE');
}
