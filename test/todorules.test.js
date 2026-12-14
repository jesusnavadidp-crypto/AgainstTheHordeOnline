// Which To do lines a player sees, kept numbers, and when the tab opens by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeText, emptied, groupPool, newHordeLines, normPrefs, numKey, pruneKept, shouldAutoOpen, togglePick, visible } from '../horde/js/ui/todorules.js';

const line = (id, owner) => ({ id, ref: 'x', name: 'X', when: 'enters', i: 0, srcs: [1], ...(owner && { owner }) });
const st = (todo, nextTodo) => ({ todo, nextTodo: nextTodo ?? Math.max(1, ...todo.map(x => x.id + 1)) });
const closed = { open: false, tab: 'tokens', by: null, pinned: false };

test('online you see the Horde\'s lines and your own; offline every seat\'s', () => {
  const todo = [line(1), line(2, 'me'), line(3, 'you')];
  assert.deepEqual(visible(todo, 'me', true).map(x => x.id), [1, 2]);
  assert.deepEqual(visible(todo, 'local', false).map(x => x.id), [1, 2, 3]);
});

test('a reminder switch hides that kind, and both are on by default', () => {
  const todo = [line(1), line(2, 'me')];
  assert.deepEqual(normPrefs(null), { horde: true, mine: true });
  assert.deepEqual(normPrefs({ horde: false }), { horde: false, mine: true });
  assert.deepEqual(visible(todo, 'me', true, { horde: false }).map(x => x.id), [2]);
  assert.deepEqual(visible(todo, 'me', true, { mine: false }).map(x => x.id), [1]);
  assert.deepEqual(visible(todo, 'me', true, { horde: false, mine: false }), []);
});

test('typed numbers are kept per line and step, until the line is gone', () => {
  const kept = { [numKey(4, 0)]: 3, [numKey(4, 1)]: 2, [numKey(9, 0)]: 5 };
  assert.deepEqual(pruneKept(kept, [line(9)]), { '9:0': 5 });
  assert.deepEqual(pruneKept(kept, []), {});
});

test('only new Horde lines count; an undo bringing a line back isn\'t new', () => {
  const prev = st([line(1)], 2);
  assert.deepEqual(newHordeLines(prev, st([line(1), line(2)], 3), 'me', true).map(x => x.id), [2]);
  assert.deepEqual(newHordeLines(prev, st([line(1), line(2, 'me')], 3), 'me', true), []);          // their own cards: badge only
  assert.deepEqual(newHordeLines(prev, st([line(1), line(2)], 3), 'me', true, { horde: false }), []);
  assert.deepEqual(newHordeLines(st([], 3), st([line(2)], 3), 'me', true), []);                    // undo: id 2 existed before
  assert.deepEqual(newHordeLines(null, st([line(1)], 2), 'me', true), []);                         // joining a room
  assert.deepEqual(newHordeLines(prev, st([line(1)], 2), 'me', true), []);                         // nothing new (a merged count)
});

test('the tab opens by itself unless a player is using another tab', () => {
  const prev = st([], 1), next = st([line(1)], 2), go = panel => shouldAutoOpen(prev, next, 'me', true, undefined, panel);
  assert.equal(go(closed), true);
  assert.equal(go({ open: true, tab: 'tokens', by: 'auto', pinned: false }), true);
  assert.equal(go({ open: true, tab: 'log', by: 'user', pinned: false }), false);
  assert.equal(go({ open: true, tab: 'log', by: 'hover', pinned: false }), false);
  assert.equal(go({ open: true, tab: 'tokens', by: 'auto', pinned: true }), false);
  assert.equal(go({ open: true, tab: 'todo', by: 'user', pinned: false }), false);                 // already showing it
  assert.equal(shouldAutoOpen(prev, st([line(1, 'me')], 2), 'me', true, undefined, closed), false);
});

test('the tab waits while the Horde reveals or its spells are on the table, then opens', () => {
  const prev = st([], 1), next = st([line(1)], 2), on = (phase, stack) => ({ ...next, phase, zones: { stack } });
  const go = (p, s, held) => shouldAutoOpen(p, s, 'me', true, undefined, closed, held, false);         // it would cover the board
  assert.equal(go(prev, on('horde', [])), false);
  assert.equal(go(prev, on('combat', [])), false);
  assert.equal(go(prev, on('resolve', [7])), false);
  assert.equal(go(prev, on('resolve', [])), true);
  assert.equal(go(on('resolve', [7]), on('resolve', []), true), true);                                // nothing new, but held
  assert.equal(go(on('resolve', [7]), on('resolve', []), false), false);
});

test('beside the board, the tab opens as soon as a spell is on the stack, and in combat too', () => {
  const s = (phase, stack, todo = []) => ({ ...st(todo, 2), phase, zones: { stack } });
  const go = (p, n, prefs, panel = closed) => shouldAutoOpen(p, n, 'me', true, prefs, panel);
  assert.equal(go(s('horde', [7]), s('resolve', [7])), true);
  assert.equal(go(s('horde', []), s('horde', [7])), false);                                           // still revealing
  assert.equal(go(s('resolve', [7]), s('resolve', [7])), false);                                      // closed by hand: stays closed
  assert.equal(go(s('resolve', [7]), s('resolve', [7, 8])), true);
  assert.equal(go(s('horde', [7]), s('resolve', [7]), { horde: false }), false);
  assert.equal(go(s('horde', [7]), s('resolve', [7]), undefined, { open: true, tab: 'log', by: 'user', pinned: false }), false);
  assert.equal(go(st([], 1), s('combat', [], [line(1)])), true);
});

test('the badge and the moment the list empties', () => {
  assert.deepEqual([0, 1, 12, 150].map(badgeText), ['', '1', '12', '99+']);
  assert.equal(emptied(2, 0), true);
  assert.equal(emptied(0, 0), false);
  assert.equal(emptied(2, 1), false);
});

test('a part of a line is seen only by the Survivor who chooses; offline by all', () => {
  const todo = [line(1), { ...line(2), part: 'me' }, { ...line(3), part: 'you' }, { ...line(4), part: '' }];
  assert.deepEqual(visible(todo, 'me', true).map(x => x.id), [1, 2, 4]);
  assert.equal(visible(todo, 'local', false).length, 4);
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
