// Survivor boards (the dock): tabs, piles, blocking, and the Survivors attacking the Horde.
import { shuffle } from '../deck.js';
import { db } from '../scryfall.js';
import { esc } from '../view.js';
import { attackTaps, autoKw, hasKw, power } from '../rules.js';
import { $ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { renderAll } from './render.js';
import { banner, survivorStrike } from './fx.js';
import { graveyardMenu, itemsFor, sideSettings } from './cards.js';
import { openMenu } from './menu.js';
import { openTokens, openViewer } from './panels.js';
import { mulligan, openDeckDrawer, renderCmdDeaths, renderMull } from './mydeck.js';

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
    if (z !== 'library' && z !== 'hand') {
      const top = ids.length ? s.cards[ids.at(-1)] : null;
      const img = el.querySelector('img'), src = top ? db[top.ref]?.img || '' : '';
      if (img.dataset.src !== src) { img.dataset.src = src; src ? (img.src = src) : img.removeAttribute('src'); }
      el.querySelector('.pile-top').classList.toggle('has', !!top);
    }
  }
  const empty = !seat || (!seat.deckName && !seat.zones.battlefield.length);
  $('#dock-empty').hidden = !empty;
  const eh = mine
    ? `<button class="primary" data-seat-act="deck">Bring your deck</button><span>Optional: play your own cards here, from a Moxfield or Archidekt link or a pasted list.</span>`
    : `<span>${esc(seat?.name || 'This player')} hasn't brought a deck yet.</span>`;
  if ($('#dock-empty').innerHTML !== eh) $('#dock-empty').innerHTML = eh;
  document.body.classList.toggle('dock-compact', empty);
  const kb = $('#seat-kw'), kwAuto = autoKw(s, store.viewSeat);
  kb.hidden = !seat;
  kb.disabled = !mine;
  kb.classList.toggle('off', !kwAuto);
  kb.title = mine ? 'Your settings: keyword abilities' : `${seat?.name || 'This player'}'s setting`;
  const kt = `Abilities: ${kwAuto ? 'auto' : 'by hand'}`;
  if (kb.lastChild?.textContent !== kt) kb.innerHTML = `<span class="gear">⚙</span><span>${kt}</span>`;
  renderCmdDeaths(s, store.viewSeat, mine);
  renderMull(s);
}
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
  if (zone === 'graveyard' && seatId === mySeat()) { graveyardMenu(e, seatId); return; }
  if (zone === 'command' && seat.zones.command.length === 1 && seatId === mySeat()) {
    const id = seat.zones.command[0];
    openMenu(e.clientX, e.clientY, { title: store.state.cards[id].name, items: itemsFor([id], 'command') });
    return;
  }
  if (zone !== 'library') { openViewer({ seat: seatId, zone }); return; }
  if (seatId !== mySeat()) return;                     // someone else's library stays private
  const n = seat.zones.library.length;
  if (!n) return;
  openMenu(e.clientX, e.clientY, { title: 'Your library', max: n, items: [
    { label: 'Draw', fn: k => dispatch({ t: 'SEAT_DRAW', seat: seatId, n: k }), kbd: 'D' },
    { label: 'Mill', fn: k => dispatch({ t: 'MOVE', ids: store.state.seats[seatId].zones.library.slice(0, k), to: 'graveyard' }) },
    { label: 'Exile from the top', fn: k => dispatch({ t: 'MOVE', ids: store.state.seats[seatId].zones.library.slice(0, k), to: 'exile' }) },
    'sep',
    { label: 'Search your library', fn: () => openViewer({ seat: seatId, zone: 'library' }) },
    { label: 'Shuffle', fn: () => dispatch({ t: 'SEAT_SHUFFLE', seat: seatId, order: shuffle(store.state.seats[seatId].zones.library) }) },
  ] });
});

$('#seat-kw').addEventListener('click', e => {
  if (!store.state || store.viewSeat !== mySeat()) return;
  const r = e.currentTarget.getBoundingClientRect();
  sideSettings(r.left, r.bottom + 6, mySeat());
});

// "Block" on a Horde attacker: pick which of your creatures blocks it.
export function chooseBlocker(attackerId, x, y) {
  const a = store.state.cards[attackerId];
  const seat = store.state.seats?.[mySeat()];
  const mine = (seat?.zones.battlefield || []).map(id => store.state.cards[id]).filter(c => c.creature && !c.tapped && !c.blocking);
  if (!mine.length) { dispatch({ t: 'BLOCK', ids: [attackerId], v: true }); return; }
  const items = mine.map(c => { const { p, t } = power(store.state, db, c); return { label: `Block with ${c.name}`, hint: `${p}/${t}`, fn: () => dispatch({ t: 'BLOCK', ids: [attackerId], v: true, by: c.id }) }; });
  items.push('sep', { label: 'Just mark it blocked', hint: 'blocker not on the table', fn: () => dispatch({ t: 'BLOCK', ids: [attackerId], v: true }) });
  openMenu(x, y, { title: `Block ${a.name}`, items });
}

// Survivors attacking the Horde on their turn.
export function survivorAttackers() {
  const out = [];
  for (const k in store.state?.seats || {}) for (const id of store.state.seats[k].zones.battlefield) if (store.state.cards[id].attacking) out.push(id);
  return out;
}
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
  if (act === 'tokens') return openTokens('me');
  if (!seat?.deckName) return openDeckDrawer();
  if (act === 'draw') dispatch({ t: 'SEAT_DRAW', seat: me, n: 1 });
  else if (act === 'untap') dispatch({ t: 'UNTAP_ALL', seat: me });
  else if (act === 'shuffle') dispatch({ t: 'SEAT_SHUFFLE', seat: me, order: shuffle(seat.zones.library) });
  else if (act === 'mulligan') { $('#drawer-deck').classList.remove('on'); mulligan(); }
});
