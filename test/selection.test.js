// Box selection (ui/selrules.js): which battlefield a card is on, what a box touches, Shift / Ctrl click
// toggling, Shift + box adding, pruning cards that left, and which cards an action on a card reaches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HORDE, actingIds, boxHits, boxOf, boxSel, isBoxMove, isSelected, noSel, pruneSel, sideOf, toggleSel } from '../horde/js/ui/selrules.js';
import { DRAG_PX, dropPlan } from '../horde/js/ui/droprules.js';
import { card, game, run } from './helpers.js';

// A Horde with five cards on its battlefield (ids 1–5), and a Survivor 's1' with two (6, 7) of their own.
function table() {
  let s = game(['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(n => card(n)));
  s = run(s, { t: 'MOVE', ids: [1, 2, 3, 4, 5], to: 'battlefield' }, { t: 'SEAT', seat: 's1', name: 'Ann' });
  return run(s, { t: 'TAKE', ids: [6, 7], seat: 's1', to: 'battlefield' });
}
const rect = (left, top, w = 60, h = 84) => ({ left, top, right: left + w, bottom: top + h });

test('a card is on the Horde\'s battlefield, a Survivor\'s, or none', () => {
  const s = table();
  assert.equal(sideOf(s, 1), HORDE);
  assert.equal(sideOf(s, 6), 's1');
  const s2 = run(s, { t: 'MOVE', ids: [2], to: 'graveyard' });
  assert.equal(sideOf(s2, 2), null);
});

test('a press becomes a box only once it moves the drag threshold; less is a plain click', () => {
  assert.equal(isBoxMove(10, 10, 10 + DRAG_PX - 1, 10), false);
  assert.equal(isBoxMove(10, 10, 13, 13), false);
  assert.equal(isBoxMove(10, 10, 10 + DRAG_PX, 10), true);
  assert.equal(isBoxMove(10, 10, 10, 10 - DRAG_PX - 3), true);
});

test('the box spans from the press to the pointer, whichever way it is dragged', () => {
  assert.deepEqual(boxOf(100, 50, 20, 200), { left: 20, top: 50, right: 100, bottom: 200 });
  assert.deepEqual(boxOf(20, 200, 100, 50), { left: 20, top: 50, right: 100, bottom: 200 });
});

test('a box selects every card it touches, even partly; a stack brings all its cards', () => {
  const items = [{ ids: [1], r: rect(0, 0) }, { ids: [2, 3], r: rect(70, 0) }, { ids: [4], r: rect(140, 0) }, { ids: [5], r: rect(0, 100) }];
  assert.deepEqual(boxHits(boxOf(50, 10, 75, 20), items), [1, 2, 3]);        // the edge of 1 and of the stack
  assert.deepEqual(boxHits(boxOf(-10, -10, 300, 300), items), [1, 2, 3, 4, 5]);
  assert.deepEqual(boxHits(boxOf(61, 90, 69, 95), items), []);              // only the gaps
});

test('a box replaces the selection; with Shift it adds to it on the same battlefield', () => {
  const sel = { side: HORDE, ids: [1, 2] };
  assert.deepEqual(boxSel(sel, HORDE, [3, 2], false), { side: HORDE, ids: [3, 2] });
  assert.deepEqual(boxSel(sel, HORDE, [3, 2], true), { side: HORDE, ids: [1, 2, 3] });
  // One battlefield at a time: Shift + a box on a Survivor's board starts over there.
  assert.deepEqual(boxSel(sel, 's1', [6], true), { side: 's1', ids: [6] });
  assert.deepEqual(boxSel(noSel(), HORDE, [], false), { side: HORDE, ids: [] });
});

test('Shift or Ctrl click adds a card to the selection or takes it out', () => {
  let sel = toggleSel(noSel(), [1], HORDE);
  assert.deepEqual(sel, { side: HORDE, ids: [1] });
  sel = toggleSel(sel, [3], HORDE);
  assert.deepEqual(sel, { side: HORDE, ids: [1, 3] });
  sel = toggleSel(sel, [1], HORDE);
  assert.deepEqual(sel, { side: HORDE, ids: [3] });
  assert.deepEqual(toggleSel(sel, [3], HORDE), noSel());
  // a stack: all of it goes in; all of it comes out only when all of it was in
  assert.deepEqual(toggleSel({ side: HORDE, ids: [4] }, [4, 5], HORDE), { side: HORDE, ids: [4, 5] });
  assert.deepEqual(toggleSel({ side: HORDE, ids: [4, 5, 1] }, [4, 5], HORDE), { side: HORDE, ids: [1] });
  // a card on another battlefield starts a new selection there; a card on none changes nothing
  assert.deepEqual(toggleSel({ side: HORDE, ids: [1] }, [6], 's1'), { side: 's1', ids: [6] });
  const keep = { side: HORDE, ids: [1] };
  assert.equal(toggleSel(keep, [9], null), keep);
});

test('cards that leave the selection\'s battlefield drop out of it', () => {
  const s = table(), sel = { side: HORDE, ids: [1, 2, 3] };
  assert.equal(pruneSel(s, sel, 's1'), sel);                              // nothing changed: the same object
  assert.deepEqual(pruneSel(run(s, { t: 'MOVE', ids: [2], to: 'graveyard' }), sel, 's1'), { side: HORDE, ids: [1, 3] });
  assert.deepEqual(pruneSel(run(s, { t: 'TAKE', ids: [1], seat: 's1', to: 'battlefield' }), sel, 's1'), { side: HORDE, ids: [2, 3] });
  assert.deepEqual(pruneSel(run(s, { t: 'MOVE', ids: [1, 2, 3], to: 'exile' }), sel, 's1'), noSel());
  // moved within the battlefield (tapped, reordered): still selected
  assert.equal(pruneSel(run(s, { t: 'TAP', ids: [1, 2], v: true }), sel, 's1'), sel);
});

test('a Survivor board selection ends when the dock shows another board, or the seat is gone', () => {
  const s = table(), sel = { side: 's1', ids: [6, 7] };
  assert.equal(pruneSel(s, sel, 's1'), sel);
  assert.deepEqual(pruneSel(s, sel, 's2'), noSel());
  assert.deepEqual(pruneSel(run(s, { t: 'MOVE', ids: [6], to: 'graveyard' }), sel, 's1'), { side: 's1', ids: [7] });
  const gone = structuredClone(s); delete gone.seats.s1;
  assert.deepEqual(pruneSel(gone, sel, 's1'), noSel());
  // the Horde's battlefield is always on screen
  assert.deepEqual(pruneSel(s, { side: HORDE, ids: [1] }, 's2'), { side: HORDE, ids: [1] });
});

test('an action on a selected card reaches the whole selection, led by that card; on another card, only it', () => {
  const sel = { side: HORDE, ids: [1, 2, 3] };
  assert.deepEqual(actingIds(sel, [2]), [2, 1, 3]);
  assert.deepEqual(actingIds(sel, [3, 9]), [3, 1, 2]);                      // a stack only partly selected: its selected cards
  const own = [4, 5];
  assert.equal(actingIds(sel, own), own);
  assert.equal(actingIds(noSel(), own), own);
  assert.equal(isSelected(sel, [9, 1]), true);
  assert.equal(isSelected(sel, [9]), false);
});

test('dragging a selected card drops the whole selection in one step (one undo)', () => {
  const s = table(), ids = actingIds({ side: HORDE, ids: [1, 2, 3] }, [2]);
  const plan = dropPlan(s, {}, ids, { seat: null, zone: 'graveyard' }, 's1');
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.steps, [{ a: { t: 'MOVE', ids: [2, 1, 3], to: 'graveyard' } }]);
  const after = run(s, plan.steps[0].a);
  assert.deepEqual([...after.zones.graveyard].sort(), [1, 2, 3]);
});
