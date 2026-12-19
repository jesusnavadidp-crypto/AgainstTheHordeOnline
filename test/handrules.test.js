// The hand carousel (ui/handrules.js): the big card is picked from the cards' resting slots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bigBox, handRows, handZone, nudge, slotAt } from '../horde/js/ui/handrules.js';

// n cards `w` wide whose left edges are `step` apart (a step under w: they overlap)
const slots = (n, w, step, x0 = 100) => Array.from({ length: n }, (_, i) => ({ left: x0 + i * step, width: w }));

test('slotAt: one slot per card, in both directions, with and without overlap', () => {
  for (const step of [90, 70, 40, 10, 0.5]) {
    const s = slots(8, 80, step);
    // walking the pointer along by one slot always lands on the next card, never skipping one
    for (let i = 0; i < 8; i++) assert.equal(slotAt(s[i].left + Math.min(step, 80) / 2, s), i, `step ${step}, card ${i}`);
    for (let i = 7; i > 0; i--) assert.equal(slotAt(s[i].left - 0.01, s), i - 1);
  }
});

test('slotAt: the first and last slots extend outward; no cards is -1', () => {
  const s = slots(3, 80, 50);
  assert.equal(slotAt(-500, s), 0);
  assert.equal(slotAt(10000, s), 2);
  assert.equal(slotAt(s[1].left, s), 1);                       // a slot starts at its own left edge
  assert.equal(slotAt(5, []), -1);
});

test('handZone: the row picks by slot, the enlarged card above it keeps, away is null', () => {
  const row = { left: 100, right: 400, top: 500, bottom: 580 };
  const big = bigBox({ left: 100, width: 80, top: 506, height: 112 }, 2.6);
  assert.ok(big.top < row.top && big.left < row.left);          // it grows up and out past the row
  assert.equal(handZone(150, 540, row, null), 'pick');
  assert.equal(handZone(150, 400, row, null), null);            // above the row, nothing enlarged
  assert.equal(handZone(150, big.top + 5, row, big), 'keep');
  assert.equal(handZone(big.left + 1, 540, row, big), 'pick');  // beside the first card, inside the big one: slot 0
  assert.equal(handZone(900, 540, row, big), null);
  assert.equal(handZone(150, 700, row, big), null);
});

test('bigBox scales around the bottom centre and lifts 8px', () => {
  const b = bigBox({ left: 100, width: 80, top: 500, height: 100 }, 2);
  assert.deepEqual(b, { left: 60, right: 220, top: 592 - 200, bottom: 592 });
});

test('handRows: a phone shows the whole hand, in one row or two that fit', () => {
  for (const [n, w, h] of [[7, 322, 320], [7, 322, 220], [7, 280, 227], [10, 322, 320], [3, 322, 320], [7, 780, 156]]) {
    const cw = handRows(n, w, h), rows = Math.ceil(n / Math.floor((w + 8) / (cw + 8)));
    assert.ok(rows <= 2 && rows * cw * 1.4 + (rows - 1) * 8 <= h + 1, `${n} cards in ${w} × ${h}`);
  }
  assert.ok(handRows(7, 322, 320) >= 70, 'big enough to recognise');
  assert.ok(handRows(7, 780, 156) >= 95, 'on its side: one row');
});

test('nudge: the enlarged card stays inside the window', () => {
  for (const cx of [40, 195, 350]) {
    const at = cx + nudge(cx, 260, 390);
    assert.ok(at - 130 >= 8 && at + 130 <= 382, `card at ${cx}`);
  }
  assert.equal(nudge(195, 260, 390), 0);
  assert.equal(nudge(40, 400, 390), 155, 'wider than the window: centred');
});
