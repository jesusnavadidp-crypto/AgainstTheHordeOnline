// The menus of the piles: both kinds of library (the Horde's and yours) and any graveyard, and the clicks on the Horde's piles.
import { shuffle } from '../deck.js';
import { $, wait } from './dom.js';
import { store } from './store.js';
import { dispatch, step } from './dispatch.js';
import { renderAll } from './render.js';
import { openMenu } from './menu.js';
import { lookAtTop, openViewer } from './panels.js';
import { cardClick } from './showcard.js';
import { afterContinue, revealAck } from './reveal.js';
import { pileClickAction } from './clickrules.js';
import { castIds } from './cards.js';
import { areaItems } from './cardmenu.js';
import { libraryItems } from './abilitymenu.js';

// The Horde's library: a click, right click or long press (drag.js) opens its menu (M over it mills one).
// Pressing and dragging any pile drags its top cards instead (drag.js).
const libPile = $('#pile-library');
libPile.addEventListener('click', e => {
  if (!store.state || store.busy) return;
  if (pileClickAction('library') === 'open') libraryMenu(e.clientX, e.clientY);
});
libPile.addEventListener('contextmenu', e => { e.preventDefault(); libraryMenu(e.clientX, e.clientY); });
function libraryMenu(x, y) {
  if (!store.state || store.busy) return;
  const n = store.state.zones.library.length;
  if (!n) return;
  // It starts at the top bar's number (next to Deal / Mill), as dragging the library does.
  const amt = Math.max(1, Math.min(n, Math.floor(+$('#dmg-num').value) || 1));
  openMenu(x, y, {
    title: 'Horde library', max: n, amt, items: [
      { label: 'Mill', fn: k => dispatch({ t: 'MILL', n: k }), kbd: 'M' },
      { label: 'Exile from the top', fn: k => dispatch({ t: 'MOVE', ids: store.state.zones.library.slice(0, k), to: 'exile' }) },
      // Into an area on a board you may change (yours, the Horde's; offline any seat's): a submenu by board.
      { label: k => `Exile the top ${k > 1 ? k : 'card'} to`, sub: k => ({ title: `Exile the top ${k > 1 ? `${k} cards` : 'card'} to…`,
        items: areaItems(() => store.state.zones.library.slice(0, k)) }) },
      { label: 'Draw into Horde hand', fn: k => dispatch({ t: 'DRAW', n: k }), hint: 'cast next turn' },
      { label: 'Reveal and cast now', fn: async k => {
        store.busy = true;
        try {
          // Each card is shown big until someone presses Continue (see reveal.js).
          for (let i = 0; i < k; i++) {
            if (!(await dispatch({ t: 'REVEAL' }, i === 0)).before || !await revealAck()) return;
            await afterContinue();
          }
          await wait(400); await step({ t: 'CAST_REVEALED' });
        } finally { store.busy = false; renderAll(store.state); }
      } },
      'sep',
      { label: k => `Look at the top ${k > 1 ? k + ' cards' : 'card'}`, fn: k => lookAtTop(null, k) },
      ...libraryItems(null),
      'sep',
      { label: 'Search the library', fn: () => openViewer('library', { search: true }) },
      { label: 'Shuffle', fn: () => dispatch({ t: 'SHUFFLE', order: shuffle(store.state.zones.library) }) },
    ],
  });
}

// A Survivor's own library (the dock's pile).
export function seatLibraryMenu(x, y, seatId) {
  const seat = store.state.seats?.[seatId], n = seat?.zones.library.length;
  if (!n) return;
  // Same order as the Horde's: taking cards, then looking and revealing, then the whole library.
  openMenu(x, y, { title: 'Your library', max: n, items: [
    { label: 'Draw', fn: k => dispatch({ t: 'SEAT_DRAW', seat: seatId, n: k }), kbd: 'D' },
    { label: 'Mill', fn: k => dispatch({ t: 'MOVE', ids: store.state.seats[seatId].zones.library.slice(0, k), to: 'graveyard' }) },
    { label: 'Exile from the top', fn: k => dispatch({ t: 'MOVE', ids: store.state.seats[seatId].zones.library.slice(0, k), to: 'exile' }) },
    { label: 'Play the top card', fn: () => { const id = store.state.seats[seatId].zones.library[0]; if (id != null) castIds([id]); }, hint: 'no shuffle' },
    'sep',
    { label: k => `Look at the top ${k > 1 ? k + ' cards' : 'card'}`, fn: k => lookAtTop(seatId, k) },
    ...libraryItems(seatId),
    { label: seat.topUp ? 'Stop revealing the top card' : 'Keep the top card revealed', toggle: true, check: !!seat.topUp,
      fn: () => dispatch({ t: 'SEAT_TOP', seat: seatId, on: !store.state.seats[seatId].topUp }) },
    'sep',
    { label: 'Search your library', fn: () => openViewer({ seat: seatId, zone: 'library' }, { search: true }) },
    { label: 'Shuffle', fn: () => dispatch({ t: 'SEAT_SHUFFLE', seat: seatId, order: shuffle(store.state.seats[seatId].zones.library) }) },
  ] });
}

// Graveyard menu: look, exile the top X, or shuffle X random cards back into the library.
function pickRandom(list, k) { return shuffle(list).slice(0, k); }
export function graveyardMenu(e, seatId) {
  const zs = seatId ? store.state.seats?.[seatId]?.zones : store.state.zones;
  if (!zs) return;
  const n = zs.graveyard.length;
  const items = [{ label: 'Look at the graveyard', fn: () => openViewer(seatId ? { seat: seatId, zone: 'graveyard' } : 'graveyard') }];
  // The top cards are the last ones in (any other card: look at the graveyard, then its own menu).
  if (n) items.push({ label: k => (k >= n && n > 1 ? `Exile all ${n} cards` : `Exile the top ${k > 1 ? k + ' cards' : 'card'}`), fn: k => {
    const z = seatId ? store.state.seats[seatId].zones : store.state.zones;
    dispatch({ t: 'MOVE', ids: z.graveyard.slice(-k), to: 'exile' });
  } });
  if (n) items.push({ label: 'Shuffle at random into the library', hint: 'X cards', fn: k => {
    const z = seatId ? store.state.seats[seatId].zones : store.state.zones;          // read again: it may have changed
    const ids = pickRandom(z.graveyard, Math.min(k, z.graveyard.length));
    dispatch({ t: 'GY_TO_LIBRARY', ids, order: shuffle([...z.library, ...ids]) });
  } });
  openMenu(e.clientX, e.clientY, { title: seatId ? `${store.state.seats[seatId].name}'s graveyard` : 'Horde graveyard', max: Math.max(1, n), items });
}
// The graveyard's and exile's click waits out the double-click window, so a double click shows the top card instead.
const pileClick = (zone, go) => e => {
  if (!store.state || store.busy) return;
  const id = store.state.zones[zone].at(-1), x = e.clientX, y = e.clientY;
  if (id != null) cardClick(id, x, y, () => store.state && !store.busy && go({ clientX: x, clientY: y })); else go(e);
};
$('#pile-graveyard').addEventListener('click', pileClick('graveyard', e => graveyardMenu(e, null)));
$('#pile-exile').addEventListener('click', pileClick('exile', () => openViewer('exile')));
