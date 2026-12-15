// The Stack tab: who may do what, how it is drawn, and when it opens by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrived, badgeText, emptied, groupPool, mayAct, pruneChoices, resolvable, shouldAutoOpen, stackGroups, togglePick } from '../horde/js/ui/todorules.js';

const item = (id, extra = {}) => ({ id, kind: 'trigger', ref: 'x', name: 'X', when: 'enters', i: 0, b: 1, at: 0, srcs: [1], ...extra });
const st = (stack, extra = {}) => ({ stack, nextStack: Math.max(1, ...stack.map(x => x.id + 1)), phase: 'main', zones: { reveal: [] }, ...extra });
const closed = { open: false, tab: 'tokens', by: null, pinned: false };

test('who may resolve it: anyone the Horde\'s, its player their own, anyone what someone who left has there', () => {
  const may = x => ['ann', 'bob'].map(me => mayAct(x, me, ['ann', 'bob']));
  assert.deepEqual([may(item(1)), may(item(1, { owner: 'ann' })), may(item(1, { part: 'bob' }))], [[true, true], [true, false], [false, true]]);
  assert.equal(mayAct(item(1, { owner: 'ann' }), 'bob', ['bob']), true);
});

test('drawn from the top down, the same next to each other as one', () => {
  const keyOf = x => x.text, ids = list => stackGroups(list, keyOf).map(g => g.map(x => x.id));
  assert.deepEqual(ids([item(1), item(2), item(3, { i: 1 }), item(4, { text: 'a' }), item(5)]), [[5], [4], [3, 2, 1]]);
  assert.deepEqual(ids([item(1), item(2, { b: 2 }), item(3, { b: 2, at: 1 })]), [[3], [2], [1]], 'put on at another time, or started');
  assert.deepEqual(ids([item(1, { kind: 'spell' }), item(2, { kind: 'spell' })]), [[2], [1]]);
});

test('what was chosen is kept until it leaves the stack', () => {
  const c = { 4: { vals: { 0: 3 } }, 9: { vals: {} } };
  assert.deepEqual(pruneChoices(c, [item(9)]), { 9: { vals: {} } });
  assert.deepEqual(pruneChoices(c, []), {});
});

test('what just arrived: an undo bringing one back isn\'t news', () => {
  const ids = (a, b) => arrived(a, b).map(x => x.id);
  assert.deepEqual(ids(st([item(1)]), st([item(1), item(2)])), [2]);
  assert.deepEqual(ids(st([], { nextStack: 3 }), st([item(2)])), []);
  assert.deepEqual(ids(null, st([item(1)])), [], 'joining a room');
});

test('nothing resolves while the Horde reveals: its upkeep comes before, what it cast after', () => {
  const at = (phase, reveal = [], lastCast = []) => resolvable(st([item(1)], { phase, zones: { reveal }, lastCast }));
  assert.deepEqual([at('main'), at('horde'), at('horde', [5]), at('horde', [], [5]), at('resolve', [], [5])], [true, true, false, false, true]);
  assert.equal(resolvable(st([])), false);
});

test('the tab opens when something arrives, unless another tab is pinned or in use, or it has to wait', () => {
  const prev = st([]), next = st([item(1)]), go = (panel, held, n = next) => shouldAutoOpen(prev, n, panel, held);
  assert.equal(go(closed), true);
  assert.equal(go({ open: true, tab: 'tokens', pinned: false, using: false }), true);
  assert.equal(go({ open: true, tab: 'log', pinned: false, using: true }), false);
  assert.equal(go({ open: true, tab: 'tokens', pinned: true, using: false }), false);
  assert.equal(go({ open: true, tab: 'todo', pinned: false, using: false }), false, 'already showing it');
  assert.equal(go(closed, false, { ...next, phase: 'horde', lastCast: [1] }), false);
  assert.equal(shouldAutoOpen(next, next, closed), false);
  assert.equal(shouldAutoOpen(next, next, closed, true), true, 'it had to wait');
});

test('the badge and the moment the list empties', () => {
  assert.deepEqual([0, 1, 12, 150].map(badgeText), ['', '1', '12', '99+']);
  assert.equal(emptied(2, 0), true);
  assert.equal(emptied(0, 0), false);
  assert.equal(emptied(2, 1), false);
});

test('choosing cards: identical ones are one pile; each click takes one more, then none', () => {
  assert.deepEqual(groupPool([1, 2, 3, 4], id => (id < 3 ? 'a' : null)), [[1, 2], [3], [4]]);
  assert.deepEqual(togglePick([], [1, 2], 3), [1]);
  assert.deepEqual(togglePick([1], [1, 2], 3), [1, 2]);
  assert.deepEqual(togglePick([1, 2], [1, 2], 3), []);
  assert.deepEqual(togglePick([1], [1, 2], 1), []);
  assert.deepEqual(togglePick([1], [3], 1), [3]);                // one to choose: the new one replaces it
  assert.deepEqual(togglePick([1, 3], [4], 2), [3, 4]);
  assert.deepEqual(togglePick([], [4], 0), []);
});
