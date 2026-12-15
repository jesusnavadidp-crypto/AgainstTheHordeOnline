// Which To do lines a player sees, kept numbers, and when the tab opens by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeText, emptied, groupPool, newLines, normPrefs, numKey, pruneKept, shouldAutoOpen, togglePick, visible } from '../horde/js/ui/todorules.js';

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

test('new lines count, the Horde\'s and your own; an undo bringing a line back isn\'t new', () => {
  const prev = st([line(1)], 2);
  assert.deepEqual(newLines(prev, st([line(1), line(2)], 3), 'me', true).map(x => x.id), [2]);
  assert.deepEqual(newLines(prev, st([line(1), line(2, 'me')], 3), 'me', true).map(x => x.id), [2]);
  assert.deepEqual(newLines(prev, st([line(1), line(2, 'you')], 3), 'me', true), []);              // another player's
  assert.deepEqual(newLines(st([{ ...line(1), srcs: [1] }], 2), st([{ ...line(1), srcs: [1, 2] }], 2), 'me', true).map(x => x.id), [1]);   // it happened again
  assert.deepEqual(newLines(st([{ ...line(1), srcs: [1, 2] }], 2), st([{ ...line(1), srcs: [1] }], 2), 'me', true), []);                   // an undo
  assert.deepEqual(newLines(prev, st([line(1), line(2)], 3), 'me', true, { horde: false }), []);
  assert.deepEqual(newLines(st([], 3), st([line(2)], 3), 'me', true), []);                    // undo: id 2 existed before
  assert.deepEqual(newLines(null, st([line(1)], 2), 'me', true), []);                         // joining a room
  assert.deepEqual(newLines(prev, st([line(1)], 2), 'me', true), []);                         // nothing new
});

test('the tab opens whenever something triggers, yours too, unless another tab is pinned or in use', () => {
  const prev = st([], 1), next = st([line(1)], 2), go = panel => shouldAutoOpen(prev, next, 'me', true, undefined, panel);
  assert.equal(go(closed), true);
  assert.equal(go({ open: true, tab: 'tokens', pinned: false, using: false }), true);
  assert.equal(go({ open: true, tab: 'log', pinned: false, using: true }), false);
  assert.equal(go({ open: true, tab: 'tokens', pinned: true, using: false }), false);
  assert.equal(go({ open: true, tab: 'todo', pinned: false, using: false }), false);                 // already showing it
  assert.equal(shouldAutoOpen(prev, st([line(1, 'me')], 2), 'me', true, undefined, closed), true);
  assert.equal(shouldAutoOpen(prev, st([line(1, 'me')], 2), 'me', true, { mine: false }, closed), false);
  assert.equal(shouldAutoOpen(prev, { ...next, phase: 'combat' }, 'me', true, undefined, closed), true);
});

test('the tab waits while the Horde reveals, then opens; a spell on the stack opens it once', () => {
  const s = (phase, stack, todo = []) => ({ ...st(todo, 2), phase, zones: { stack } });
  const go = (p, n, { prefs, held, panel = closed } = {}) => shouldAutoOpen(p, n, 'me', true, prefs, panel, held);
  assert.equal(go(st([], 1), s('horde', [], [line(1)])), false);
  assert.equal(go(s('horde', [], [line(1)]), s('main', [], [line(1)]), { held: true }), true);       // nothing new, but held
  assert.equal(go(s('horde', [], [line(1)]), s('main', [], [line(1)])), false);
  assert.equal(go(s('horde', [7]), s('resolve', [7])), true);
  assert.equal(go(s('resolve', [7]), s('resolve', [7])), false);                                      // closed by hand: stays closed
  assert.equal(go(s('resolve', [7]), s('resolve', [7, 8])), true);
  assert.equal(go(s('horde', [7]), s('resolve', [7]), { prefs: { horde: false } }), false);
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
