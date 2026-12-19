// The stack on the page: who may do what with it, and how it is drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeText, causeText, deckPlaces, groupPool, mayAct, placeAt, pruneChoices, reorderTo, resolvable, stackGroups, togglePick } from '../horde/js/ui/todorules.js';

const item = (id, extra = {}) => ({ id, kind: 'trigger', ref: 'x', name: 'X', when: 'enters', i: 0, b: 1, at: 0, srcs: [1], ...extra });
const st = (stack, extra = {}) => ({ stack, nextStack: Math.max(1, ...stack.map(x => x.id + 1)), phase: 'main', zones: { reveal: [] }, ...extra });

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

test('nothing resolves while the Horde reveals: its upkeep comes before, what it cast after', () => {
  const at = (phase, reveal = [], lastCast = []) => resolvable(st([item(1)], { phase, zones: { reveal }, lastCast }));
  assert.deepEqual([at('main'), at('horde'), at('horde', [5]), at('horde', [], [5]), at('resolve', [], [5])], [true, true, false, false, true]);
  assert.equal(resolvable(st([])), false);
});

test('the badge', () => {
  assert.deepEqual([0, 1, 12, 150].map(badgeText), ['', '1', '12', '99+']);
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

test('the deck: the others peek out behind the front card, or lie in a row beside it that always fits', () => {
  const shut = deckPlaces(20, 150, 600, false), open = deckPlaces(20, 150, 900, true);
  assert.equal(shut[0], 0);
  assert.ok(shut.at(-1) <= 200 && shut.every((x, i) => !i || x > shut[i - 1]), 'from left to right');
  assert.ok(open[1] >= 150 && open.at(-1) <= 750, 'the front one is clear, the last one whole');
  assert.deepEqual(deckPlaces(3, 150, 900, true), [0, 164, 324], 'room enough: side by side');
  assert.deepEqual(deckPlaces(1, 150, 900, true), [0]);
});
test('which card of the open row the mouse is on: the part of it that shows', () => {
  const at = [0, 164, 184, 204];
  assert.deepEqual([10, 155, 170, 190, 300, 400, -5].map(x => placeAt(x, at, 150)), [0, -1, 1, 2, 3, -1, -1]);
});
test('a waiting one takes another\'s place only among its own', () => {
  const s = [item(1, { b: 1 }), item(2), item(3), item(4)].map((x, i) => (i ? { ...x, b: 2 } : x)), key = x => `${x.b}|${x.owner || ''}`;
  assert.deepEqual(reorderTo(s, 2, 4, key), [3, 4, 2]);             // from the bottom up: 2 is now the top
  assert.deepEqual(reorderTo(s, 4, 3, key), [2, 4, 3]);
  assert.equal(reorderTo(s, 1, 4, key), null, 'set off at another time');
  assert.equal(reorderTo([s[1], { ...s[3], at: 1 }], 2, 4, key), null, 'that one has started');
  assert.equal(reorderTo(s, 2, 2, key), null);
});
test('what set it off', () => {
  assert.equal(causeText('Enters', []), 'Enters');
  assert.equal(causeText('Enters', ['Grave Titan']), 'Enters: Grave Titan');
  assert.equal(causeText('Dies', ['Bear', undefined, 'Elf']), 'Dies: Bear and 2 more');
  assert.equal(causeText('Dies', [undefined]), 'Dies', 'gone, so it has no name');
});
