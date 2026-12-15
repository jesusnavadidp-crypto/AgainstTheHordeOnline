// The stack itself (horde/js/stack.js and the STACK_* actions): order, last in first out, one press at a time, old games.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce, status, upgrade } from '../horde/js/game.js';
import { refusal, validAction } from '../horde/js/actions.js';
import { card, game, idOf, run, skipSetup, token } from './helpers.js';

const item = (name, extra = {}) => ({ ref: name.toLowerCase(), name, when: 'enters', i: 0, srcs: [1], ...extra });
const push = (...items) => ({ t: 'STACK_PUSH', items });
const table = () => run(skipSetup(game([token('A'), token('B'), card('Bolt', { spell: true }), card('Shock', { spell: true }), card('Z')])),
  ...['ann', 'bob'].map(seat => ({ t: 'SEAT', seat, name: seat })));
const horde = s => run(s, { t: 'START_HORDE_TURN' });
// Names from the top down: the order they resolve in.
const down = s => [...s.stack].reverse().map(x => x.name);
const top = s => s.stack.at(-1);
const step = (s, acts = [], extra = {}) => ({ t: 'STACK_STEP', id: top(s).id, at: top(s).at, acts, ...extra });
const pop = s => ({ t: 'STACK_POP', ids: [top(s).id] });

test('each trigger is an object of its own, and what happened first resolves first', () => {
  const s = run(table(), push(item('One'), item('Two'), item('Two')));
  assert.deepEqual(down(s), ['One', 'Two', 'Two']);
  assert.equal(new Set(s.stack.map(x => x.id)).size, 3);
  assert.deepEqual(down(run(s, push(item('Later')))), ['Later', 'One', 'Two', 'Two'], 'last in, first out');
});

test('a trigger of each side at once: the side whose turn it is puts its own on first, so the other\'s resolve first', () => {
  const both = push(item('Horde'), item('Ann', { owner: 'ann' }), item('Bob', { owner: 'bob' }));
  assert.deepEqual(down(run(horde(table()), both)), ['Bob', 'Ann', 'Horde']);
  assert.deepEqual(down(run(table(), { t: 'PHASE', phase: 'survivors' }, both)), ['Horde', 'Bob', 'Ann']);
});

test('what happened earlier in one action resolves first: cast, attack, the rest, the end step, the next upkeep', () => {
  const s = run(horde(table()), push(...['upkeep', 'end', 'hits', 'attacks', 'cast'].map(when => item(when, { when }))));
  assert.deepEqual(down(s), ['cast', 'attacks', 'hits', 'end', 'upkeep']);
  // The Horde's combat ended and it is the Survivors' turn now: the end step was still the Horde's.
  const t = run(table(), { t: 'PHASE', phase: 'survivors' }, { ...push(item('H end', { when: 'end' }), item('A end', { when: 'end', owner: 'ann' }), item('H up', { when: 'upkeep' }), item('A up', { when: 'upkeep', owner: 'ann' })), side: 'horde' });
  assert.deepEqual(down(t), ['A end', 'H end', 'H up', 'A up']);
});

test('a step does its work once, however many players press', () => {
  let s = run(table(), push(item('One')));
  const a = step(s, [{ t: 'LIFE', d: 1 }, { t: 'POISON', d: 1 }]);
  assert.ok(validAction(a));
  s = run(s, a, a);
  assert.deepEqual([s.life, s.poison, top(s).at], [21, 1, 1]);
  assert.equal(run(s, { ...a, at: 1, id: 99 }).life, 21, 'not the top one');
});

test('what a resolving ability sets off waits for it to finish, then goes on top', () => {
  let s = run(table(), push(item('First'), item('Second')));
  s = run(s, step(s, [{ t: 'LIFE', d: 1 }]), push(item('Set off')));
  assert.deepEqual(down(s), ['First', 'Second'], 'not on it yet');
  s = run(s, step(s), pop(s));
  assert.deepEqual(down(s), ['Set off', 'Second']);
});

test('numbers, cards and options chosen stay with it; a step done several times counts them', () => {
  let s = run(table(), push(item('One')));
  s = run(s, step(s, [], { vals: { 0: 4 }, picks: { 1: [1, 2] }, modes: [1], more: true }));
  assert.deepEqual([top(s).at, top(s).run, top(s).vals, top(s).picks, top(s).modes], [0, 1, { 0: 4 }, { 1: [1, 2] }, [1]]);
  assert.equal(run(s, step(s, [{ t: 'LIFE', d: 1 }])).life, 20, 'the first time again: already done');
  s = run(s, step(s, [{ t: 'LIFE', d: 1 }], { run: 1 }));
  assert.deepEqual([s.life, top(s).at, top(s).run], [21, 1, undefined]);
});

test('tokens it makes are remembered ("sacrifice them")', () => {
  let s = run(table(), push(item('One')));
  s = run(s, step(s, [{ t: 'CREATE', ref: 'a', name: 'A', n: 2, creature: true }]));
  assert.deepEqual(top(s).made, s.zones.battlefield);
});

test('only the top one resolves; any can be skipped or countered', () => {
  const s = run(table(), push(item('One'), item('Two')));
  const two = s.stack[0].id;
  assert.equal(run(s, { t: 'STACK_POP', ids: [two] }).stack.length, 2);
  assert.deepEqual(down(run(s, { t: 'STACK_POP', ids: [two], how: 'skipped' })), ['One']);
  assert.deepEqual(down(run(s, { t: 'STACK_POP', ids: s.stack.map(x => x.id), how: 'skipped' })), []);
});

test('a side\'s own, put on together, can be put in another order; nothing else can', () => {
  const s = run(horde(table()), push(item('Old')), push(item('A'), item('B'), item('Ann', { owner: 'ann' })));
  assert.deepEqual(down(s), ['Ann', 'A', 'B', 'Old']);
  const id = n => s.stack.find(x => x.name === n).id, order = (...n) => down(run(s, { t: 'STACK_ORDER', ids: n.map(id) }));
  assert.deepEqual(order('A', 'B'), ['Ann', 'B', 'A', 'Old'], 'from the bottom up');
  assert.deepEqual(order('A', 'Old'), down(s), 'put on at another time');
  assert.deepEqual(order('A', 'Ann'), down(s), 'another player\'s');
  const going = run(s, { t: 'STACK_POP', ids: [id('Ann')], how: 'skipped' }), x = run(going, step(going));
  assert.deepEqual(down(run(x, { t: 'STACK_ORDER', ids: [id('A'), id('B')] })), down(x), 'already resolving');
});

test('a Horde spell is on the stack while its card is: cast, countered, moved away', () => {
  let s = run(horde(table()), { t: 'MOVE', ids: [1, 2], to: 'graveyard' }, { t: 'REVEAL' }, { t: 'REVEAL' }, { t: 'CAST_REVEALED' });
  assert.deepEqual(down(s), ['Bolt', 'Shock'], 'revealed first, resolves first');
  assert.deepEqual([top(s).kind, top(s).card], ['spell', idOf(s, 'Bolt')]);
  s = run(s, push(item('Cast trigger', { when: 'cast' })));
  assert.equal(down(s)[0], 'Cast trigger', 'above the spells');
  s = run(s, pop(s)); s = run(s, pop(s));
  assert.ok(s.zones.graveyard.includes(idOf(s, 'Bolt')));
  assert.match(s.log.at(-1).msg, /Bolt resolved/);
  assert.match(run(s, { ...pop(s), how: 'countered' }).log.at(-1).msg, /Shock was countered/);
  const away = run(s, { t: 'MOVE', ids: [idOf(s, 'Shock')], to: 'exile' });
  assert.deepEqual(away.stack, []);
});

test('the game is not won while the Horde still has something on the stack', () => {
  const s = run(skipSetup(game([token('A')])), { t: 'MOVE', ids: [1], to: 'graveyard' });
  assert.equal(status(s), 'win');
  assert.equal(status(run(s, push(item('Rises again')))), null);
});

test('a turn ending clears what still waits', () => {
  const s = run(table(), { t: 'PHASE', phase: 'survivors' }, push(item('One')), { t: 'END_SURVIVOR_TURN' });
  assert.deepEqual(s.stack, []);
  const e = run(s, push(item('End', { when: 'end' }), item('Other')), { t: 'START_HORDE_TURN' });
  assert.deepEqual(down(e), ['End'], 'an end step is followed by the Horde\'s turn at once');
});

test('"only once each turn": not again until the next turn', () => {
  const x = item('Daily', { cap: '1.1' });
  const s = run(table(), push(x), push(x));
  assert.equal(s.stack.length, 1);
  assert.equal(run(s, push({ ...x, cap: '2.1' })).stack.length, 2);
});

test('a side that switched its triggers off gets none', () => {
  const s = run(table(), { t: 'SET_OPT', k: 'triggers', v: false, seat: 'ann' }, push(item('H'), item('A', { owner: 'ann' })));
  assert.deepEqual(down(s), ['H']);
  assert.deepEqual(down(run(table(), { t: 'SET_OPT', k: 'triggers', v: false }, push(item('H'), item('A', { owner: 'ann' })))), ['A']);
});

test('a game saved with a To do list and spells in their own zone gets a stack', () => {
  const s = run(horde(table()), { t: 'MOVE', ids: [1, 2], to: 'graveyard' }, { t: 'REVEAL' }, { t: 'REVEAL' }, { t: 'CAST_REVEALED' });
  for (const k of ['stack', 'pending', 'delayed', 'nextStack']) delete s[k];
  for (const k in s.seats) delete s.seats[k].zones.stack;
  s.todo = [{ ...item('Guard', { srcs: [1, 2], of: [3, 4], amt: 5 }), id: 4 }, { ...item('Other', { one: true }), id: 5 }]; s.nextTodo = 6;
  const u = upgrade(s);
  assert.deepEqual(down(u), ['Guard', 'Guard', 'Other', 'Bolt', 'Shock']);
  assert.deepEqual(u.stack.filter(x => x.name === 'Guard').reverse().map(x => [x.srcs, x.of, x.amt]), [[[1], [3], 3], [[2], [4], 2]]);
  assert.ok(u.seats.ann.zones.stack);
  assert.deepEqual(down(reduce(s, { t: 'NOTE', msg: 'x' })), down(u), 'in a room too');
});

test('the room server lets good ones through, stops bad ones, and guards a player\'s own', () => {
  const ok = [push(item('A'), item('B', { owner: 'a1-b2', flipped: true, of: [3] })), { ...push(item('A')), side: 'horde' }, { t: 'STACK_STEP', id: 1, at: 0, acts: [{ t: 'SEAT_DRAW', seat: 'bob', n: 1 }] },
    { t: 'STACK_POP', ids: [1], how: 'countered' }, { t: 'STACK_ORDER', ids: [2, 1] }];
  for (const a of ok) assert.ok(validAction(a), JSON.stringify(a));
  const bad = [push(), push(item('A', { when: 'never' })), push(item('A', { srcs: [] })), push(item('A', { extra: 1 })), push(item('A', { owner: '__proto__' })), push(...Array(501).fill(item('A'))),
    { ...push(item('A')), side: 'both' }, { t: 'STACK_STEP', id: 1, at: 0 }, { t: 'STACK_STEP', id: 1, at: 0, acts: [{ t: 'END_COMBAT', damage: 1 }] },
    { t: 'STACK_STEP', id: 1, at: 0, acts: [{ t: 'LIFE', d: 'x' }] }, { t: 'STACK_STEP', id: 1, at: 0, acts: [{ t: 'STACK_STEP', id: 1, at: 0, acts: [] }] }, { t: 'STACK_STEP', id: 1, at: 0, acts: [], vals: { 0: 'x' } },
    { t: 'STACK_STEP', id: 1, at: 0, acts: [], vals: { __x: 1 } }, { t: 'STACK_POP', ids: [1], how: 'eaten' }, { t: 'STACK_ORDER' }];
  for (const a of bad) assert.ok(!validAction(a), JSON.stringify(a));
  const s = run(table(), push(item('H'), item('A', { owner: 'ann' }))), a = s.stack.find(x => x.owner).id, h = s.stack.find(x => !x.owner).id;
  const why = (a0, me, here) => refusal(s, a0, me, here);
  assert.equal(why({ t: 'STACK_POP', ids: [h], how: 'skipped' }, 'bob'), null);
  assert.equal(why({ t: 'STACK_POP', ids: [a, h], how: 'skipped' }, 'ann'), null);
  assert.match(why({ t: 'STACK_POP', ids: [a, h], how: 'skipped' }, 'bob'), /another player/);
  assert.match(why({ t: 'STACK_STEP', id: a, at: 0, acts: [] }, 'bob'), /another player/);
  assert.equal(why({ t: 'STACK_STEP', id: a, at: 0, acts: [] }, 'bob', ['bob']), null, 'she left: the others go on');
  assert.match(why({ t: 'SET_OPT', k: 'triggers', v: false, seat: 'ann' }, 'bob'), /another player/);
});
