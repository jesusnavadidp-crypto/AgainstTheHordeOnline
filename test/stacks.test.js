// Card sizes that fit a space, and spreading stacks of identical cards over the free space.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PILES, chunks, flowNeed, lanesNeed, largest, perLine, splitStacks, spreadIn } from '../horde/js/stacks.js';

test('cards per line: tapped cards take more room, and there is always at least one', () => {
  assert.equal(perLine(1000, 88), 10);                 // 10 × (88 + 12) = 1000 + the last gap
  assert.ok(perLine(1000, 88, 1) < perLine(1000, 88));
  assert.equal(perLine(50, 88), 1);
});

test('the Horde board: rows share a line when they fit together, else each wraps on its own lines', () => {
  const line = 100 * 88 / 63 + 18;
  assert.equal(flowNeed([], 100, 1000), 0);
  assert.equal(flowNeed([{ n: 4, tapped: 0 }, { n: 4, tapped: 0 }], 100, 1000), line);
  assert.equal(flowNeed([{ n: 6, tapped: 0 }, { n: 4, tapped: 0 }], 100, 1000), 2 * line);
  assert.equal(flowNeed([{ n: 20, tapped: 0 }, { n: 0, tapped: 0 }], 100, 1000), 3 * line);   // 9 per line
});

test('a Survivor board: lanes on one line share its width; the side box sets a minimum height', () => {
  const one = 60 * 88 / 63;
  assert.equal(lanesNeed([[{ n: 3, tapped: 0, att: 0 }], []], 60, 800), one + 14);
  assert.equal(lanesNeed([[], [{ n: 1, tapped: 0, att: 0 }]], 60, 800, { w: 150, h: 104 }), 104 + 14);
  // attached cards tuck behind their host: they take no room on the line
  assert.equal(lanesNeed([[{ n: 11, tapped: 0, att: 1 }], []], 60, 800), one + 60 * 0.42 + 14);
});

test('the biggest card size that fits, never below the minimum', () => {
  assert.equal(largest(cw => cw <= 101, 40, 200), 100);
  assert.equal(largest(() => false, 40, 200), 40);
  assert.equal(largest(() => true, 40, 200), 200);
});

test('stacks split while they fit, the biggest pile first', () => {
  assert.deepEqual(splitStacks([30], k => k[0] <= 6, Infinity), [6]);
  assert.deepEqual(splitStacks([20, 5], k => k[0] + k[1] <= 10, Infinity), [8, 2]);
  assert.deepEqual(splitStacks([3, 1], () => true), [3, 1]);                // all spread out, one card each
  assert.deepEqual(splitStacks([12, 12], () => false), [1, 1]);             // no room: stay stacked
});

test('spreading: at the comfortable size while there is room, never onto more lines when there is none', () => {
  const W = 1000, rows = k => [{ n: 2 + k.reduce((a, b) => a + b, 0), tapped: 0 }];
  const need = (k, cw) => flowNeed(rows(k), cw, W);
  // A big empty board: 30 Zombies and 2 other cards all spread out.
  assert.deepEqual(spreadIn([30], need, 2000, 58, 92, Infinity), [30]);
  // Room for two lines of comfortable cards: 2 + 16 piles = 18 = 2 lines of 9.
  const two = 2 * (92 * 88 / 63 + 18);
  assert.deepEqual(spreadIn([30], need, two, 58, 92, Infinity), [16]);
  // A board too short even for one line: the stack still spreads along that one line.
  const k = spreadIn([30], need, 10, 58, 92, Infinity)[0];
  assert.ok(k > 1 && need([k], 58) === need([1], 58), String(k));
});

test('a stack spreads to at most 5 piles: 5 copies side by side, 21 Zombies in 5 even piles', () => {
  assert.equal(MAX_PILES, 5);
  const roomy = () => true;
  assert.deepEqual(splitStacks([5], roomy), [5]);
  assert.deepEqual(splitStacks([21], roomy), [5]);
  assert.deepEqual(chunks([...Array(21).keys()], 5).map(p => p.length), [5, 4, 4, 4, 4]);
  assert.deepEqual(splitStacks([21, 3, 8], roomy), [5, 3, 5]);          // each stack on its own
  // On a big empty board too, and still fewer piles when space runs out.
  const W = 1000, need = (k, cw) => flowNeed([{ n: k.reduce((a, b) => a + b, 0), tapped: 0 }], cw, W);
  assert.deepEqual(spreadIn([30], need, 2000, 58, 92), [5]);
  assert.deepEqual(spreadIn([30, 30], need, 10, 58, 92), [5, 5]);       // 10 piles: one line of small cards
  assert.deepEqual(splitStacks([21, 21], k => k[0] + k[1] <= 6), [3, 3]);
});

test('a stack splits into even runs, bigger first', () => {
  assert.deepEqual(chunks([1, 2, 3, 4, 5, 6, 7], 3), [[1, 2, 3], [4, 5], [6, 7]]);
  assert.deepEqual(chunks([1, 2], 5), [[1], [2]]);
  assert.deepEqual(chunks([1, 2, 3], 1), [[1, 2, 3]]);
});
