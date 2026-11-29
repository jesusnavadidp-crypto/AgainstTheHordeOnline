// Box selection, as small pure helpers so tests can import them (no DOM at load). select.js turns presses
// into boxes and card rectangles; these decide what is selected. A selection is local to this screen:
// { side, ids }, where `side` is the battlefield it lives on (HORDE, or a Survivor's seat id). It never
// spans two battlefields, and it never goes into the game state.
import { DRAG_PX } from './droprules.js';

export const HORDE = 'horde';
export const noSel = () => ({ side: null, ids: [] });

/** The battlefield a card is on: HORDE, a Survivor's seat id, or null when it isn't on one. */
export function sideOf(s, id) {
  if (s.zones.battlefield.includes(id)) return HORDE;
  for (const k in s.seats || {}) if (s.seats[k].zones.battlefield.includes(id)) return k;
  return null;
}

/** A press becomes a box once it moves DRAG_PX, as a drag does; less is a plain click. */
export const isBoxMove = (x0, y0, x, y) => Math.hypot(x - x0, y - y0) >= DRAG_PX;

/** The rectangle between the press and the pointer, whichever way it was dragged. */
export const boxOf = (x0, y0, x1, y1) => ({ left: Math.min(x0, x1), top: Math.min(y0, y1), right: Math.max(x0, x1), bottom: Math.max(y0, y1) });

const touches = (a, b) => a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;

/** The cards a box touches: `items` are the drawn cards of one battlefield, { ids, r: rect } (a stack carries all its ids). */
export function boxHits(box, items) {
  return items.filter(it => touches(box, it.r)).flatMap(it => it.ids);
}

/** What a box selects: the cards it touches, plus (Shift, `add`) what was already selected on that battlefield. */
export function boxSel(base, side, hits, add) {
  const keep = add && base.side === side ? base.ids : [];
  return { side, ids: [...keep, ...hits.filter(id => !keep.includes(id))] };
}

/**
 * Shift or Ctrl/⌘ click on a battlefield card (`ids`: its pile): adds it to the selection, or takes it out
 * when all of it was selected. A card on another battlefield starts a new selection there.
 */
export function toggleSel(sel, ids, side) {
  if (!side || !ids.length) return sel;
  if (sel.side !== side) return { side, ids: [...ids] };
  const all = ids.every(id => sel.ids.includes(id));
  const ids2 = all ? sel.ids.filter(id => !ids.includes(id)) : [...sel.ids, ...ids.filter(id => !sel.ids.includes(id))];
  return ids2.length ? { side, ids: ids2 } : noSel();
}

/**
 * The selection after a change to the game: cards no longer on its battlefield drop out (killed, exiled,
 * taken by the other side). A Survivor's board selection also ends when the dock shows another board
 * (`shown`: the seat whose board is shown). Returns `sel` itself when nothing changed.
 */
export function pruneSel(s, sel, shown) {
  if (!sel.ids.length) return sel.side ? noSel() : sel;
  if (sel.side !== HORDE && sel.side !== shown) return noSel();
  const list = sel.side === HORDE ? s.zones.battlefield : s.seats?.[sel.side]?.zones.battlefield || [];
  const ids = sel.ids.filter(id => s.cards[id] && list.includes(id));
  return ids.length === sel.ids.length ? sel : ids.length ? { side: sel.side, ids } : noSel();
}

export const isSelected = (sel, ids) => ids.some(id => sel.ids.includes(id));

/**
 * The cards an action on a card reaches (a drag, its menu, a key, its click): the whole selection when
 * that card is selected, led by the card itself, so the first id is the one that was pressed; otherwise
 * just its own pile.
 */
export function actingIds(sel, ids) {
  if (!isSelected(sel, ids)) return ids;
  return [...ids.filter(id => sel.ids.includes(id)), ...sel.ids.filter(id => !ids.includes(id))];
}
