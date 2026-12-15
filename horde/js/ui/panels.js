// The zone viewer, and the side panel's tabs: tokens, abilities and game log (the panel itself: sidepanel.js).
import { db, ensure, searchTokens } from '../scryfall.js';
import { esc } from '../view.js';
import { $, $$ } from './dom.js';
import { myDisplayName, mySeat, store } from './store.js';
import { showSetup } from './setup.js';
import { dispatch, undo } from './dispatch.js';
import { itemsFor } from './cardmenu.js';
import { openMenu } from './menu.js';
import { cardClick } from './showcard.js';
import { face, sideKw } from '../rules.js';
import { KW_TOGGLES, areaOf, isArea, kwForSide, kwName } from '../game.js';
import { matchesSearch, stillOnTop } from './viewersearch.js';
import { openPanel, panelOpen, togglePanel } from './sidepanel.js';

let tokOwner = 'horde';       // who the Tokens tab creates tokens for
// `by` 'auto': the game opened it (tokens to make in the Horde's main phase).
export function openTokens(owner = 'horde', by = 'user') {
  tokOwner = owner;
  openPanel('tokens', by);
}

/* zone viewer */
let viewerZone = null;
// `zone`: 'library' | …, or { seat, zone } for a Survivor's, or { seat?, zone: 'library', ids, rest } for just the cards
// `ids` ("Look at the top N"; `rest`: the library under them), while they stay on top (stillOnTop).
// `search`: focus the search box (a fine pointer only: on touch it would pop the keyboard, and typing focus swallows shortcuts).
export function openViewer(zone, { search = false } = {}) {
  viewerZone = zone;
  $('#viewer-q').value = '';
  $('#viewer').classList.add('on');
  renderViewer();
  if (search && matchMedia('(pointer: fine)').matches) $('#viewer-q').focus({ preventScroll: true });
}
/** Look at the top `k` cards of a library (a Survivor's, or the Horde's with no seat). On this screen only: nothing is shuffled, sent or logged. */
export function lookAtTop(seatId, k) {
  const lib = (seatId ? store.state.seats?.[seatId]?.zones : store.state.zones)?.library;
  if (lib?.length) openViewer({ ...(seatId ? { seat: seatId } : {}), zone: 'library', ids: lib.slice(0, Math.max(1, k)), rest: lib.slice(Math.max(1, k)) });
}
export function renderViewer() {
  const seat = typeof viewerZone === 'object' && viewerZone.seat ? store.state.seats?.[viewerZone.seat] : null;
  if (typeof viewerZone === 'object' && viewerZone.seat && !seat) { $('#viewer').classList.remove('on'); return; }
  const z = typeof viewerZone === 'object' ? viewerZone.zone : viewerZone;
  const list = seat ? seat.zones[z] : store.state.zones[z];
  if (!list) { $('#viewer').classList.remove('on'); return; }           // an area that's gone (emptied)
  const top = typeof viewerZone === 'object' ? viewerZone.ids : null;
  const looked = top && stillOnTop(top, viewerZone.rest, list);
  if (top && !looked?.length) { $('#viewer').classList.remove('on'); return; }       // all moved, or shuffled
  let ids = top ? looked : z === 'library' ? list : [...list].reverse();
  const total = ids.length, q = $('#viewer-q').value.trim();
  if (q) ids = ids.filter(id => matchesSearch(db, store.state.cards[id], q));
  const area = isArea(z) && areaOf(store.state, z);
  const whose = !seat ? "the Horde's" : seat.id === mySeat() ? 'your' : `${seat.name}'s`;
  $('#viewer-title').textContent = top ? `${total > 1 ? `Top ${total}` : 'Top card'} of ${!seat ? 'the Horde library' : seat.id === mySeat() ? 'your library' : `${seat.name}'s library`} · ${q ? `${ids.length} of ${total}` : total}`
    : (area ? `${area.name} (${whose} area, newest first)`
    : seat ? `${seat.name}'s ${{ library: 'library (top first)', graveyard: 'graveyard', exile: 'exile', command: 'command zone' }[z]}`
    : { library: 'Horde library (top first)', graveyard: 'Horde graveyard', exile: 'Exile' }[z]) + ` · ${q ? `${ids.length} of ${total}` : total}`;
  $('#viewer-grid').innerHTML = ids.length ? ids.map(id => {
    const c = store.state.cards[id], d = face(db, c);   // the face it shows: redrawn when it's turned over
    return `<div class="vcard" data-id="${id}">${d.img ? `<img src="${d.img}" alt="${esc(d.name || c.name)}" loading="lazy">` : ''}<span>${esc(d.name || c.name)}</span></div>`;
  }).join('') : `<p style="color:var(--ink3)">${total ? `No cards match "${esc(q)}".` : 'Empty.'}</p>`;
}
$('#viewer-q').addEventListener('input', renderViewer);
$('#viewer-q').addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    e.stopPropagation();
    if (e.target.value) { e.target.value = ''; renderViewer(); } else $('#viewer').classList.remove('on');
  } else if (e.key === 'Enter') e.target.blur();
});
$('#viewer-grid').addEventListener('click', e => {
  const v = e.target.closest('.vcard');
  if (!v) return;
  const id = +v.dataset.id, x = e.clientX, y = e.clientY;
  cardClick(id, x, y, () => store.state.cards[id] && $('#viewer').classList.contains('on')
    && openMenu(x, y, { title: store.state.cards[id].name, items: itemsFor([id], typeof viewerZone === 'object' ? viewerZone.zone : viewerZone) }));
});

/* =================== top bar =================== */
$('#btn-log').addEventListener('click', () => togglePanel('log'));
$('#btn-undo').addEventListener('click', undo);
$('#btn-menu').addEventListener('click', () => { if (confirm('Leave this game and set up a new one? (Your current game stays saved until you start another.)')) showSetup(); });
document.addEventListener('click', e => {
  if (e.target.closest('[data-close]')) {
    e.target.closest('.drawer, .modal').classList.remove('on');
  } else if (e.target.classList.contains('modal') && e.target.id === 'viewer') e.target.classList.remove('on');
});

/* Abilities: for each side, one row per ability with Auto / Active / Inactive (see SIDE_KW).
   Anyone may change the Horde's; a player only their own. */
const KW_MODES = [[null, 'Auto'], [true, 'Active'], [false, 'Inactive']];
export function renderAbilities() {
  const s = store.state, me = mySeat();
  const seats = Object.values(s.seats || {});
  if (!store.online && !seats.some(x => x.id === me)) seats.unshift({ id: me, name: myDisplayName() });
  const card = (seat, name, sub) => {
    const mine = !seat || seat.id === me, id = seat ? esc(seat.id) : '';
    // Another player's side is only to look at: what they changed.
    const rows = KW_TOGGLES.filter(kw => kwForSide(kw, seat, s) && (mine || sideKw(s, seat.id, kw) !== null)).map(kw => {
      const v = sideKw(s, seat?.id, kw);
      const segs = KW_MODES.map(([m, label]) => `<button type="button" role="radio" aria-checked="${m === v}" class="${m === v ? 'on' : ''}"
        data-kw-seat="${id}" data-kw="${kw}" data-v="${m}"${mine ? '' : ' disabled'}>${label}</button>`).join('');
      return `<div class="kw-row"><span class="kw-name">${kwName(kw)}</span>
        <div class="kw-seg" role="radiogroup" aria-label="${kwName(kw)}" style="--i:${KW_MODES.findIndex(([m]) => m === v)}">${segs}</div></div>`;
    }).join('');
    const free = !!seat?.noHandLimit, limit = !seat ? '' : `<div class="kw-row"><span class="kw-name">Hand limit</span>
        <div class="kw-seg two" role="radiogroup" aria-label="Hand limit" style="--i:${free ? 1 : 0}">${[['Auto', false], ['None', true]].map(([label, v]) =>
    `<button type="button" role="radio" aria-checked="${v === free}" class="${v === free ? 'on' : ''}" data-hand-seat="${id}" data-v="${v}"${mine ? '' : ' disabled'}
          title="${v ? 'Keep any number of cards at the end of your turn' : '7 cards at the end of your turn, unless a card in play changes it'}">${label}</button>`).join('')}</div></div>`;
    return `<div class="kw-side${mine ? '' : ' locked'}"${mine ? '' : ` title="Only ${esc(name)} can change this"`}>
      <div class="kw-who"><b>${esc(name)}</b><small>${sub}</small></div>${rows}${limit}</div>`;
  };
  const html = card(null, 'The Horde', 'anyone can change it') +
    seats.map(x => card(x, x.id === me ? `${x.name || 'You'} (you)` : x.name || 'Survivor', x.id === me ? 'your cards' : 'only they can change it')).join('');
  if (html !== kwHtml) $('#kw-sides').innerHTML = kwHtml = html;   // unchanged: keep the controls (and their animation)
}
let kwHtml = '';
$('#kw-sides').addEventListener('click', e => {
  const h = e.target.closest('[data-hand-seat]');
  if (h && !h.disabled && store.state) {
    const seat = h.dataset.handSeat, go = () => dispatch({ t: 'HAND_LIMIT', seat, on: h.dataset.v === 'true' });
    if (!store.state.seats?.[seat]) dispatch({ t: 'SEAT', seat, name: myDisplayName() }, false).then(go); else go();
    return;
  }
  const b = e.target.closest('[data-kw-seat]');
  if (!b || b.disabled || !store.state) return;
  const seat = b.dataset.kwSeat, kw = b.dataset.kw, v = JSON.parse(b.dataset.v);
  // The pill (--i) shows the latest click at once, before a room answers and the panel re-renders.
  const g = b.parentElement, i = KW_MODES.findIndex(([m]) => m === v);
  if (g.style.getPropertyValue('--i') === String(i)) return;
  g.style.setProperty('--i', i); kwHtml = '';                         // the next render redraws from the state
  if (!seat) { dispatch({ t: 'SIDE_KW', kw, v }); return; }
  if (seat !== mySeat()) return;
  const go = () => dispatch({ t: 'SIDE_KW', seat, kw, v });
  if (!store.state.seats?.[seat]) dispatch({ t: 'SEAT', seat, name: myDisplayName() }, false).then(go); else go();
});

export function renderLog() {
  let last = -1, html = '';
  for (const l of store.state.log) {
    if (l.turn !== last) { html += `<li class="turn">${l.turn ? 'Horde turn ' + l.turn : 'Setup'}</li>`; last = l.turn; }
    html += `<li>${l.by ? `<b class="by">${esc(l.by)}:</b> ` : ''}${esc(l.msg)}</li>`;
  }
  const ol = $('#log-list');
  ol.innerHTML = html;
  ol.scrollTop = ol.scrollHeight;
}

let tokenSearch = [];
// Tokens that non-token cards on the battlefield (or cast this turn) can create.
export function madeTokenRefs() {
  if (!store.state) return [];
  const srcIds = [...store.state.zones.battlefield, ...(store.state.lastCast || [])];
  const out = new Map();
  for (const id of srcIds) {
    const c = store.state.cards[id];
    if (!c || c.token) continue;
    for (const r0 of db[c.ref]?.parts || []) {
      // Prefer an identical token the deck already uses, so they share one stack.
      const t = db[r0];
      const same = t && [...(store.state.deck.tokenRefs || []), ...store.state.zones.battlefield.map(i => store.state.cards[i].ref)]
        .find(d => db[d] && db[d].name === t.name && db[d].power === t.power && db[d].toughness === t.toughness && db[d].type === t.type);
      const r = same || r0;
      if (!out.has(r)) out.set(r, new Set());
      out.get(r).add(c.name);
    }
  }
  return [...out].map(([ref, from]) => ({ ref, from: [...from].join(', ') }));
}

// Tokens these cards can make (from Scryfall's related parts), with the cards that make them.
function tokensMadeBy(ids) {
  const out = new Map();
  for (const id of ids) {
    const c = store.state.cards[id];
    if (!c || c.token) continue;
    for (const r of db[c.ref]?.parts || []) { if (!out.has(r)) out.set(r, new Set()); out.get(r).add(c.name); }
  }
  return [...out].map(([ref, from]) => ({ ref, from: [...from].slice(0, 3).join(', ') + (from.size > 3 ? '…' : '') }));
}
function tokenRow(ref, from) {
  const d = db[ref];
  if (!d) return from ? `<p class="drawer-sub">Loading a token made by ${esc(from)}…</p>` : '';
  const onBoard = (tokOwner === 'me' ? store.state.seats?.[mySeat()]?.zones.battlefield || [] : store.state.zones.battlefield).filter(id => store.state.cards[id].ref === ref).length;
  const pt = d.power != null ? `${d.power}/${d.toughness} ` : '';
  return `<div class="tok" data-ref="${ref}"><img src="${d.art || d.img || ''}" alt="">
    <div><div class="nm">${esc(d.name)}</div>${from ? `<div class="from">from ${esc(from)}</div>` : ''}<div class="ty">${esc(pt + d.type.replace(/^Token /, ''))}${onBoard ? ` · <b style="color:var(--gold2)">${onBoard} in play</b>` : ''}</div></div>
    <div class="add" title="Click to add one (Shift: five)">+</div></div>`;
}
$('#tok-persist').addEventListener('change', e => { if (store.state) dispatch({ t: 'SET_OPT', k: 'tokensPersist', v: e.target.checked }); });
$('#tok-owner').addEventListener('click', e => {
  const b = e.target.closest('[data-owner]');
  if (b) { tokOwner = b.dataset.owner; renderTokens(); }
});
export function renderTokens() {
  $('#tok-persist').checked = !!store.state.opts.tokensPersist;
  for (const b of $$('#tok-owner [data-owner]')) b.classList.toggle('on', b.dataset.owner === tokOwner);
  $('#tok-help').textContent = tokOwner === 'me'
    ? 'Tokens for you: the ones your deck makes are listed first. They land on your board.'
    : 'Tokens for the Horde. Click a token stack on the board to destroy, tap or move several at once.';
  let html = '';
  if (tokOwner === 'me') {
    const seat = store.state.seats?.[mySeat()];
    const mine = id => store.state.cards[id];
    const inPlay = tokensMadeBy(seat?.zones.battlefield || []);
    const rest = tokensMadeBy(Object.values(store.state.cards).filter(c => c.owner === mySeat()).map(c => c.id))
      .filter(m => !inPlay.some(x => x.ref === m.ref));
    const shown = new Set([...inPlay, ...rest].map(m => m.ref));
    const board = [...new Set((seat?.zones.battlefield || []).map(mine).filter(c => c.token).map(c => c.ref))].filter(r => !shown.has(r));
    const missing = [...inPlay, ...rest].map(m => m.ref).filter(r => !db[r]);
    if (missing.length) ensure(missing).then(() => panelOpen('tokens') && renderTokens()).catch(() => {});
    if (inPlay.length) html += `<div class="tok-section hot">Made by your cards in play</div>` + inPlay.map(m => tokenRow(m.ref, m.from)).join('');
    if (rest.length) html += `<div class="tok-section">Your deck's tokens</div>` + rest.map(m => tokenRow(m.ref, m.from)).join('');
    if (board.length) html += `<div class="tok-section">Your other tokens in play</div>` + board.map(r => tokenRow(r)).join('');
    if (!seat?.deckName && !html) html += `<p class="drawer-sub">Load your deck (Your deck, at the top) to see the tokens it makes, or search for any token below.</p>`;
  } else {
    const deckRefs = store.state.deck.tokenRefs || [];
    const boardRefs = [...new Set(store.state.zones.battlefield.map(id => store.state.cards[id]).filter(c => c.token).map(c => c.ref))].filter(r => !deckRefs.includes(r));
    const made = madeTokenRefs();
    const missing = made.map(m => m.ref).filter(r => !db[r]);
    if (missing.length) ensure(missing).then(() => panelOpen('tokens') && renderTokens()).catch(() => {});
    if (made.length) html += `<div class="tok-section hot">Made by cards in play or just cast</div>` +
      made.map(m => tokenRow(m.ref, m.from)).join('');
    if (deckRefs.length) html += `<div class="tok-section">This Horde's tokens</div>` + deckRefs.map(r => tokenRow(r)).join('');
    if (boardRefs.length) html += `<div class="tok-section">Other tokens in play</div>` + boardRefs.map(r => tokenRow(r)).join('');
  }
  if (tokenSearch.length) html += `<div class="tok-section">Search results</div>` + tokenSearch.map(c => tokenRow(c.id)).join('');
  $('#token-list').innerHTML = html;
}
$('#token-list').addEventListener('click', e => {
  const b = e.target.closest('.tok');
  if (!b) return;
  const ref = b.dataset.ref;
  const n = e.shiftKey ? 5 : 1;
  b.animate([{ transform: 'scale(.97)' }, { transform: 'none' }], { duration: 160 });
  const d = db[ref];
  const owner = tokOwner === 'me' ? mySeat() : undefined;
  if (n > 0) {
    const go = () => dispatch({ t: 'CREATE', ref, name: d.name.replace(/ Token$/, ''), creature: /Creature/.test(d.type), n, owner });
    if (owner && !store.state.seats?.[owner]) dispatch({ t: 'SEAT', seat: owner, name: myDisplayName() }, false).then(go); else go();
  } else {
    const bf = owner ? store.state.seats?.[owner]?.zones.battlefield || [] : store.state.zones.battlefield;
    const id = bf.find(i => store.state.cards[i].ref === ref && !store.state.cards[i].attacking) ?? bf.find(i => store.state.cards[i].ref === ref);
    if (id) dispatch({ t: 'MOVE', ids: [id], to: 'graveyard' });
  }
});
async function doTokenSearch() {
  const q = $('#token-q').value.trim();
  if (!q) return;
  $('#token-go').textContent = '…';
  tokenSearch = await searchTokens(q).catch(() => []);
  $('#token-go').textContent = 'Search';
  if (!tokenSearch.length) { $('#token-list').insertAdjacentHTML('afterbegin', '<p class="drawer-sub">No tokens found.</p>'); return; }
  renderTokens();
}
$('#token-go').addEventListener('click', doTokenSearch);
$('#token-q').addEventListener('keydown', e => { if (e.key === 'Enter') doTokenSearch(); });
