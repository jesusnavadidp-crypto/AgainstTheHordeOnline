// Survivor boards (the dock): tabs, piles, blocking, and the Survivors attacking the Horde.
import { shuffle } from '../deck.js';
import { db } from '../scryfall.js';
import { esc } from '../view.js';
import { attackTaps, hasKw, kwOn, power } from '../rules.js';
import { areasOf, blockersOf } from '../game.js';
import { $ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { renderAll } from './render.js';
import { banner, survivorStrike, toast } from './fx.js';
import { castIds, graveyardMenu, itemsFor } from './cards.js';
import { openMenu } from './menu.js';
import { lookAtTop, openViewer } from './panels.js';
import { cardClick } from './showcard.js';
import { mulligan, openDeckDrawer, renderCmdDeaths, renderMull } from './mydeck.js';
import { editNumber } from './numedit.js';

/* =================== Survivor boards =================== */
const SEAT_LABEL = { library: 'Library', graveyard: 'Graveyard', exile: 'Exile', command: 'Command', hand: 'Hand' };

export function renderDock(s) {
  const me = mySeat(), seats = s.seats || {};
  if (!store.viewSeat || (!seats[store.viewSeat] && store.viewSeat !== me)) store.viewSeat = me;
  const others = Object.values(seats).filter(st => st.id !== me);
  const info = st => st?.deckName ? `${st.zones.hand.length} in hand · ${st.zones.library.length} in library` : 'no deck yet';
  // Alone: a plain title. With other players: tabs to switch whose board is shown.
  const tab = (id, label, st) => `<button class="seat-tab ${store.viewSeat === id ? 'on' : ''}" data-seat="${esc(id)}"><b>${label}</b><small>${info(st)}</small></button>`;
  const th = others.length
    ? [tab(me, 'Your board', seats[me]), ...others.map(st => tab(st.id, `${esc(st.name)}'s board`, st))].join('')
    : `<div class="seat-title"><b>Your board</b><small>${info(seats[me])}</small></div>`;
  if ($('#seat-tabs').innerHTML !== th) $('#seat-tabs').innerHTML = th;

  const seat = seats[store.viewSeat], mine = store.viewSeat === me;
  $('#dock').classList.toggle('mine', mine);
  $('#dock-tools').hidden = !mine;
  const hasCmd = seat && (seat.zones.command.length || Object.values(s.cards).some(c => c.commander && c.owner === seat.id));
  const zones = [...(hasCmd ? ['command'] : []), 'library', 'graveyard', 'exile', ...(!mine && seat ? ['hand'] : [])];
  const piles = $('#dock-piles');
  const key = store.viewSeat + '|' + zones.join();
  if (piles.dataset.key !== key) {
    piles.dataset.key = key;
    piles.innerHTML = zones.map(z => `<div class="pile spile" data-pile="S:${esc(store.viewSeat)}:${z}" data-drop="s:${z}">
      <div class="pile-top ${z === 'library' || z === 'hand' ? 'back' : ''}"><img alt="" draggable="false"></div>
      <div class="pile-label">${SEAT_LABEL[z]} <b class="pile-count">0</b></div></div>`).join('');
  }
  for (const el of piles.querySelectorAll('[data-pile]')) {
    const z = el.dataset.pile.split(':')[2];
    const ids = seat?.zones[z] || [];
    el.querySelector('.pile-count').textContent = ids.length;
    el.classList.toggle('empty', !ids.length);
    if (z !== 'hand') {
      // A library shows its top card's face only while its player keeps it revealed (SEAT_TOP): never otherwise.
      const top = z === 'library' ? (seat?.topUp && ids.length ? s.cards[ids[0]] : null) : ids.length ? s.cards[ids.at(-1)] : null;
      const img = el.querySelector('img'), src = top ? db[top.ref]?.img || '' : '';
      if (img.dataset.src !== src) { img.dataset.src = src; src ? (img.src = src) : img.removeAttribute('src'); }
      el.querySelector('.pile-top').classList.toggle('has', !!top);
      if (z === 'library') el.querySelector('.pile-top').classList.toggle('back', !top);
    }
  }
  const empty = !seat || (!seat.deckName && !seat.zones.battlefield.length && !areasOf(s, seat.id).length);
  $('#dock-empty').hidden = !empty;
  const eh = mine
    ? `<button class="primary" data-seat-act="deck">Bring your deck</button><span>Optional: play your own cards here, from a Moxfield or Archidekt link or a pasted list.</span>`
    : `<span>${esc(seat?.name || 'This player')} hasn't brought a deck yet.</span>`;
  if ($('#dock-empty').innerHTML !== eh) $('#dock-empty').innerHTML = eh;
  document.body.classList.toggle('dock-compact', empty);
  renderCmdDeaths(s, store.viewSeat, mine);
  renderMod(s, seat, mine);
  renderMull(s);
}
/* ----- "My creatures ⚔ − +0 + 🛡 − +0 +": the player's standing power / toughness bonus for all their creatures ----- */
const signed = n => (n < 0 ? '-' : '+') + Math.abs(n);
export function renderMod(s, seat, mine) {
  const el = $('#my-mod'), m = seat?.mod || { p: 0, t: 0 }, nz = !!(m.p || m.t);
  // Yours: shown once you have a deck or creatures (or a modifier). Someone else's: read-only, only when it isn't +0/+0.
  const show = seat && (mine ? seat.deckName || nz || seat.zones.battlefield.some(id => s.cards[id]?.creature) : nz);
  el.hidden = !show;
  el.classList.toggle('on', !!show && nz);
  const part = (k, icon, what) => `<span class="mm" title="${what} of all ${mine ? 'your' : esc(seat?.name || 'their') + "'s"} creatures">${icon}</span>`
    + (mine ? `<button class="step sm" data-mod="${k}" data-d="-1" title="${what} of all your creatures, −1">−</button>` : '')
    + `<b${mine ? ` class="num-edit ${m[k] ? 'nz' : ''}" data-mod-edit="${k}" title="Click to type a number"` : m[k] ? ' class="nz"' : ''}>${signed(m[k])}</b>`
    + (mine ? `<button class="step sm" data-mod="${k}" data-d="1" title="${what} of all your creatures, +1">+</button>` : '');
  const html = show ? `<span class="ml">${mine ? 'My creatures' : esc(seat.name) + "'s creatures"}</span>${part('p', '⚔', 'Power')}${part('t', '🛡', 'Toughness')}` : '';
  if (el.innerHTML !== html) el.innerHTML = html;
}
$('#my-mod').addEventListener('click', e => {
  const me = mySeat();
  if (!store.state || !me) return;
  const key = k => (k === 'p' ? 'dp' : 'dt'), now = k => store.state?.seats?.[me]?.mod?.[k] || 0;
  const n = e.target.closest('[data-mod-edit]');
  if (n) {
    const k = n.dataset.modEdit;
    editNumber(n, { get: () => (store.state?.seats?.[me] ? now(k) : null), min: -99, max: 99, set: v => {
      // The server takes at most ±99 at a time, so a jump across the whole range goes in two steps.
      for (let d = v - now(k); d; d -= Math.sign(d) * Math.min(99, Math.abs(d))) dispatch({ t: 'SEAT_MOD', seat: me, [key(k)]: Math.sign(d) * Math.min(99, Math.abs(d)) });
    } });
    return;
  }
  const b = e.target.closest('[data-mod]');
  if (b) dispatch({ t: 'SEAT_MOD', seat: me, [key(b.dataset.mod)]: +b.dataset.d });
});
$('#seat-tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-seat]');
  if (!b || !store.state) return;
  store.viewSeat = b.dataset.seat;
  renderAll(store.state);
});
$('#dock-piles').addEventListener('click', e => {
  const el = e.target.closest('[data-pile]');
  if (!el || !store.state || store.busy) return;
  const [, seatId, zone] = el.dataset.pile.split(':');
  const seat = store.state.seats?.[seatId];
  if (!seat || zone === 'hand') return;
  // A double click shows the pile's top card (a library's only while it is revealed) instead of the click's action.
  const x = e.clientX, y = e.clientY, mine = seatId === mySeat();
  const showId = zone === 'library' ? (seat.topUp ? seat.zones.library[0] : undefined) : seat.zones[zone].at(-1);
  const act = fn => (showId != null ? cardClick(showId, x, y, fn) : fn());
  if (zone === 'graveyard' && mine) { act(() => graveyardMenu(e, seatId)); return; }
  if (zone === 'command' && seat.zones.command.length === 1 && mine) {
    const id = seat.zones.command[0];
    act(() => store.state?.cards[id] && openMenu(x, y, { title: store.state.cards[id].name, items: itemsFor([id], 'command') }));
    return;
  }
  if (zone === 'command' && seat.zones.command.length > 1) { openViewer({ seat: seatId, zone }); return; }   // partners: their viewer, where cards zoom
  if (zone !== 'library') { act(() => openViewer({ seat: seatId, zone })); return; }
  if (!mine) { if (showId != null) cardClick(showId, x, y, null); return; }      // someone else's library stays private
  if (!seat.zones.library.length) return;
  act(() => store.state && libraryMenu(x, y, seatId));
});
function libraryMenu(x, y, seatId) {
  const seat = store.state.seats?.[seatId], n = seat?.zones.library.length;
  if (!n) return;
  openMenu(x, y, { title: 'Your library', max: n, items: [
    { label: 'Draw', fn: k => dispatch({ t: 'SEAT_DRAW', seat: seatId, n: k }), kbd: 'D' },
    { label: 'Play the top card', fn: () => { const id = store.state.seats[seatId].zones.library[0]; if (id != null) castIds([id]); }, hint: 'no shuffle' },
    { label: k => `Look at the top ${k > 1 ? k + ' cards' : 'card'}`, fn: k => lookAtTop(seatId, k) },
    { label: seat.topUp ? 'Stop revealing the top card' : 'Keep the top card revealed', toggle: true, check: !!seat.topUp,
      fn: () => dispatch({ t: 'SEAT_TOP', seat: seatId, on: !store.state.seats[seatId].topUp }) },
    { label: 'Mill', fn: k => dispatch({ t: 'MOVE', ids: store.state.seats[seatId].zones.library.slice(0, k), to: 'graveyard' }) },
    { label: 'Exile from the top', fn: k => dispatch({ t: 'MOVE', ids: store.state.seats[seatId].zones.library.slice(0, k), to: 'exile' }) },
    'sep',
    { label: 'Search your library', fn: () => openViewer({ seat: seatId, zone: 'library' }, { search: true }) },
    { label: 'Shuffle', fn: () => dispatch({ t: 'SEAT_SHUFFLE', seat: seatId, order: shuffle(store.state.seats[seatId].zones.library) }) },
  ] });
}

// "Block" on a Horde attacker: pick which of your creatures blocks it. An attacker with Menace needs two
// (the first pick opens a second menu), and `add` puts one more blocker on an attacker already blocked by a creature.
// `first`: the creature already picked for a Menace block.
export function chooseBlocker(attackerId, x, y, { add = false, first = null } = {}) {
  const s = store.state, a = s.cards[attackerId];
  const seat = s.seats?.[mySeat()];
  const mine = (seat?.zones.battlefield || []).map(id => s.cards[id]).filter(c => c.creature && !c.tapped && !c.blocking && c.id !== first);
  const menace = !add && kwOn(s, db, a, 'menace');
  const mark = { label: 'Just mark it blocked', hint: 'blocker not on the table', fn: () => dispatch({ t: 'BLOCK', ids: [attackerId], v: true }) };
  if (add) {
    if (!mine.length) { toast('You have no free creature to add as a blocker.'); return; }
    const was = blockersOf(a);
    openMenu(x, y, { title: `Add a blocker to ${a.name}`, items: mine.map(c => ({ label: `Add ${c.name}`, hint: ptText(c),
      fn: () => dispatch({ t: 'BLOCK', ids: [attackerId], v: true, by: was[0], also: [...was.slice(1), c.id] }) })) });
    return;
  }
  if (menace && mine.length + (first != null) < 2) {
    openMenu(x, y, { title: `Block ${a.name}`, items: [{ note: `${a.name} has menace: it can't be blocked except by two or more creatures, and you have fewer than two free.` }, 'sep', mark] });
    return;
  }
  if (!mine.length) { dispatch({ t: 'BLOCK', ids: [attackerId], v: true }); return; }
  const items = mine.map(c => ({ label: `Block with ${c.name}`, hint: ptText(c), fn: () => first != null ? dispatch({ t: 'BLOCK', ids: [attackerId], v: true, by: first, also: [c.id] })
    : menace ? chooseBlocker(attackerId, x, y, { first: c.id }) : dispatch({ t: 'BLOCK', ids: [attackerId], v: true, by: c.id }) }));
  if (first != null) items.unshift({ note: 'Menace: needs two blockers.' });
  else { items.push('sep', mark); if (menace) items.unshift({ note: 'Menace: needs two blockers.' }); }
  openMenu(x, y, { title: first != null ? `Second blocker for ${a.name}` : `Block ${a.name}`, items });
}
const ptText = c => { const { p, t } = power(store.state, db, c); return `${p}/${t}`; };

// Survivors attacking the Horde on their turn.
export function survivorAttackers() {
  const out = [];
  for (const k in store.state?.seats || {}) for (const id of store.state.seats[k].zones.battlefield) if (store.state.cards[id].attacking) out.push(id);
  return out;
}
export const survivorHasCreature = () => Object.values(store.state?.seats || {}).some(sd => sd.zones.battlefield.some(id => store.state.cards[id].creature));
export function survivorAttackDamage() {
  return survivorAttackers().reduce((n, id) => { const c = store.state.cards[id]; return n + Math.max(0, power(store.state, db, c).p) * (hasKw(db, c, 'double strike') ? 2 : 1); }, 0);
}
export async function survivorAttack() {
  const ids = survivorAttackers();
  const damage = survivorAttackDamage();
  const tap = attackTaps(store.state, db, ids);
  banner('THE SURVIVORS STRIKE');
  store.busy = true;
  try { await survivorStrike(); await dispatch({ t: 'SURVIVOR_ATTACK', ids, tap, damage }); }
  finally { store.busy = false; renderAll(store.state); }
}

// Buttons on the dock and in the deck drawer.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-seat-act]');
  if (!b || !store.state) return;
  const me = mySeat(), seat = store.state.seats?.[me];
  const act = b.dataset.seatAct;
  if (act === 'deck') return openDeckDrawer();
  if (!seat?.deckName) return openDeckDrawer();
  if (act === 'draw') dispatch({ t: 'SEAT_DRAW', seat: me, n: 1 });
  else if (act === 'untap') dispatch({ t: 'UNTAP_ALL', seat: me });
  else if (act === 'shuffle') dispatch({ t: 'SEAT_SHUFFLE', seat: me, order: shuffle(seat.zones.library) });
  else if (act === 'mulligan') { $('#drawer-deck').classList.remove('on'); mulligan(); }
});
