// Box selection: press on an empty spot of a battlefield and drag a box over cards to select them, or
// Shift / Ctrl / ⌘ click cards (drag.js). A selected card then drags, clicks, opens its menu and takes
// keys for the whole selection (drag.js, cards.js, keys.js ask `selIds`). What is selected is decided in
// selrules.js (pure, tested); the selection lives in store.sel, on this screen only.
// On touch the table scrolls as before: a long press on an empty spot starts the box instead.
import { mySeat, store } from './store.js';
import { hideZoom } from './zoom.js';
import { closeMenu } from './menu.js';
import { LONG_PRESS_MS } from './clickrules.js';
import { HORDE, actingIds, boxHits, boxOf, boxSel, isBoxMove, isSelected, noSel, pruneSel, sideOf, toggleSel } from './selrules.js';

// The cards drawn on each battlefield: the Horde's rows and attack lane, the shown Survivor board's lanes.
const HORDE_CARDS = '#bf-other > .card, #bf-creatures > .card, #attack-lane > .card';
const SEAT_CARDS = '#seat-creatures > .card, #seat-lands > .card, #seat-other > .card';
const shownSeat = () => store.viewSeat || mySeat();
const cardsOf = side => [...document.querySelectorAll(side === HORDE ? HORDE_CARDS : SEAT_CARDS)].filter(el => el._ids && !el.classList.contains('ghost'));

/** The cards an action on this card reaches: the whole selection when it's selected (see actingIds). */
export const selIds = ids => actingIds(store.sel, ids);
export const selected = ids => isSelected(store.sel, ids);

function setSel(sel) {
  store.sel = sel;
  paintSel();
}
export function clearSel() { if (store.sel.ids.length) setSel(noSel()); }

/** Shift or Ctrl/⌘ click on a card: in or out of the selection. False when the card isn't on a battlefield. */
export function toggleCard(card) {
  const side = sideOf(store.state, card._ids[0]);
  if (!side || (side !== HORDE && side !== shownSeat())) return false;
  setSel(toggleSel(store.sel, card._ids, side));
  return true;
}

/** After every render: drop cards that left the selection's battlefield, and light up the selected ones. */
export function paintSel(preview) {
  if (store.state) store.sel = pruneSel(store.state, store.sel, shownSeat());
  const ids = new Set((preview || store.sel).ids);
  for (const el of document.querySelectorAll('.card.selected')) if (!el._ids?.some(id => ids.has(id))) el.classList.remove('selected');
  if (ids.size) for (const el of cardsOf((preview || store.sel).side)) el.classList.toggle('selected', el._ids.some(id => ids.has(id)));
}

/* =================== the box =================== */
// Where a press may start a box (an empty spot of a battlefield), and which battlefield that is.
// Presses on cards, piles and controls are theirs (drag.js, buttons); the Horde's hand and "Exiled by you" aren't battlefields.
const NOT_EMPTY = '.card, .pile, button, input, select, textarea, a, label, .num-edit, .act, #menu';
function boxSide(t) {
  if (t.closest(NOT_EMPTY)) return null;
  if (t.closest('.board') && !t.closest('.hand-wrap')) return HORDE;
  if (t.closest('.dock-board') && !t.closest('.lane-stolen') && store.state.seats?.[shownSeat()]) return shownSeat();
  return null;
}
// An empty spot of the table elsewhere (the rail, the dock's margins): a click there clears the selection too.
const emptyTable = t => !t.closest(NOT_EMPTY) && !!t.closest('.table, .dock');

let box = null;          // { x0, y0, side, add, touch, on, items, el, lp }
document.addEventListener('pointerdown', e => {
  if (!store.state || store.drag?.started || !(e.target instanceof Element) || (e.pointerType !== 'touch' && e.button !== 0)) return;
  if (!inGame()) return;
  const side = boxSide(e.target);
  if (!side) { if (emptyTable(e.target) && !e.shiftKey) clearSel(); return; }
  if (store.busy) return;
  box = { x0: e.clientX, y0: e.clientY, side, add: e.shiftKey, touch: e.pointerType === 'touch', on: false };
  // Touch: the table keeps scrolling; holding still starts the box.
  if (box.touch) { const b = box; b.lp = setTimeout(() => { if (box === b && !b.on) startBox(b, b.x0, b.y0); }, LONG_PRESS_MS); }
});
const inGame = () => document.getElementById('setup')?.classList.contains('off');

document.addEventListener('pointermove', e => {
  const b = box;
  if (!b) return;
  if (!b.on) {
    if (!isBoxMove(b.x0, b.y0, e.clientX, e.clientY)) return;
    if (b.touch) { clearTimeout(b.lp); box = null; return; }   // a swipe: the table scrolls, as before
    startBox(b, e.clientX, e.clientY);
  }
  moveBox(b, e.clientX, e.clientY);
});
// Once the box is on, a touch drag draws it instead of scrolling the table.
document.addEventListener('touchmove', e => { if (box?.on && e.cancelable) e.preventDefault(); }, { passive: false });

function startBox(b, x, y) {
  hideZoom(); closeMenu();
  b.on = true;
  // The cards it can touch, measured once (the board doesn't move while the box is drawn).
  b.items = cardsOf(b.side).map(el => ({ ids: el._ids, r: el.getBoundingClientRect() }));
  b.el = document.createElement('div');
  b.el.id = 'selbox';
  document.body.appendChild(b.el);
  document.body.classList.add('boxing');
  if (b.touch && navigator.vibrate) navigator.vibrate(10);
  moveBox(b, x, y);
}
function moveBox(b, x, y) {
  const r = boxOf(b.x0, b.y0, x, y);
  Object.assign(b.el.style, { left: r.left + 'px', top: r.top + 'px', width: r.right - r.left + 'px', height: r.bottom - r.top + 'px' });
  b.sel = boxSel(store.sel, b.side, boxHits(r, b.items), b.add);
  paintSel(b.sel);
}
function endBox(keep) {
  const b = box;
  box = null;
  if (!b) return;
  clearTimeout(b.lp);
  if (!b.on) { if (keep && !b.add) clearSel(); return; }   // a plain click on an empty spot clears the selection
  b.el.remove();
  document.body.classList.remove('boxing');
  setSel(keep ? b.sel : store.sel);
}
document.addEventListener('pointerup', () => endBox(true));
document.addEventListener('pointercancel', () => endBox(false));
// Esc while drawing: no change. (Esc otherwise clears the selection: keys.js.)
window.addEventListener('keydown', e => { if (e.key === 'Escape' && box?.on) { e.stopPropagation(); endBox(false); } }, true);
