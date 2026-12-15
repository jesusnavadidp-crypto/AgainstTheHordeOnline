// Whole situations on the stack, with real card texts (the list at the end of docs/STACK.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce } from '../horde/js/game.js';
import { topOf } from '../horde/js/stack.js';
import { card, game, idOf, idsOf, run, skipSetup, zoneOf } from './helpers.js';
import { act, down, resolveAll, resolveTop, stepTop } from './table.js';

const cre = (name, text, more = {}) => ({ name, type: 'Creature — Human', power: '2', toughness: '2', cmc: 3, text, ...more });
const DB = {
  apex: cre('Apex Devastator', 'Cascade, cascade, cascade, cascade', { cmc: 10, power: '10', toughness: '10' }),
  elf: cre('Bloodbraid Elf', 'Haste\nCascade', { cmc: 4 }), rat: cre('Rat', '', { cmc: 1 }), bear: cre('Bear', ''),
  ognis: cre('Ognis', 'Haste\nWhenever a creature you control with haste attacks, create a tapped Treasure token.', { parts: ['treasure'] }),
  xorn: cre('Xorn', 'If you would create one or more Treasure tokens, instead create those tokens plus an additional Treasure token.', { parts: ['treasure'] }),
  hasty: cre('Hasty', 'Haste'), treasure: { name: 'Treasure', type: 'Token Artifact — Treasure', text: '' },
  artist: cre('Blood Artist', 'Whenever this creature or another creature dies, target player loses 1 life and you gain 1 life.'),
  warden: cre('Soul Warden', 'Whenever another creature enters, you gain 1 life.'), pride: cre('Pridemate', 'Whenever you gain life, put a +1/+1 counter on this creature.'),
  clock: { name: 'Clock', type: 'Enchantment', text: 'At the beginning of each upkeep, you gain 1 life.' },
  seer: cre('Seer', 'When this creature enters, scry 1, then draw a card.'),
};
const entry = ref => ({ ref, name: DB[ref].name, section: 'main', creature: /Creature/.test(DB[ref].type) });
const make = (ref, owner = 's1', n = 1) => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: /Creature/.test(DB[ref].type), ...(owner && { owner }) });
// Ann with `library` (top first) and `board` in play.
const table = (board = [], library = []) => run(skipSetup(game([card('X'), card('Y'), card('Z')])),
  { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', entries: library.map(entry), order: library.map((_, i) => i), hand: 0 }, ...board.map(x => make(x)));

test('Apex Devastator finds Bloodbraid Elf first: the Elf\'s cascade resolves before the other three', () => {
  let s = table([], ['apex', 'elf', 'rat', 'rat', 'rat', 'rat', 'bear']);
  const lib = st => st.seats.s1.zones.library;
  s = act(s, DB, { t: 'MOVE', ids: [lib(s)[0]], to: 'hand' });
  s = act(s, DB, { t: 'MOVE', ids: s.seats.s1.zones.hand, to: 'battlefield' });
  assert.deepEqual(down(s), Array(4).fill('Apex Devastator'));
  const asked = [], how = { ask: (a, st) => { asked.push(a.n); return [{ t: 'DIG', seat: 's1', title: 'Cascade', open: true, piles: [{ ids: [lib(st)[0]], to: 'battlefield' }] }]; } };
  s = resolveTop(s, DB, how);
  assert.deepEqual(down(s), ['Bloodbraid Elf', 'Apex Devastator', 'Apex Devastator', 'Apex Devastator']);
  assert.deepEqual(resolveAll(s, DB, how).order, ['Bloodbraid Elf', 'Apex Devastator', 'Apex Devastator', 'Apex Devastator']);
  assert.deepEqual(asked, [10, 4, 10, 10, 10]);
});

test('Ognis, Xorn and three hasty attackers: three triggers, two Treasures each', () => {
  let s = table(['ognis', 'xorn', 'hasty', 'hasty', 'hasty']);
  s = act(s, DB, { t: 'SURVIVOR_ATTACK', ids: idsOf(s, 'Hasty'), damage: 6 });
  assert.deepEqual(down(s), ['Ognis', 'Ognis', 'Ognis'], 'Xorn uses no stack');
  const counts = [];
  while (topOf(s)) { s = resolveTop(s, DB); counts.push(idsOf(s, 'Treasure').length); }
  assert.deepEqual(counts, [2, 4, 6]);
});

test('Blood Artist and a board wipe: one trigger for each creature that died, itself included', () => {
  let s = table(['artist', 'bear', 'bear']);
  s = act(s, DB, { t: 'MOVE', ids: [...s.seats.s1.zones.battlefield], to: 'graveyard' });
  assert.deepEqual(down(s), Array(3).fill('Blood Artist'));
  assert.equal(resolveAll(s, DB).s.life, 23);
});

test('a trigger of each side at once on the Horde\'s turn: the Survivors\' resolves first', () => {
  const s = act(run(table(['clock']), make('clock', null)), DB, { t: 'START_HORDE_TURN' });
  assert.deepEqual([...s.stack].reverse().map(x => x.owner), ['s1', undefined]);
});

test('Soul Warden, three creatures at once and "whenever you gain life": a gain, what it set off, then the next gain', () => {
  const s = act(table(['warden', 'pride']), DB, make('bear', 's1', 3));
  assert.deepEqual(down(s), Array(3).fill('Soul Warden'));
  const r = resolveAll(s, DB);
  assert.deepEqual(r.order, Array(3).fill(['Soul Warden', 'Pridemate']).flat());
  assert.deepEqual([r.s.life, r.s.cards[idOf(r.s, 'Pridemate')].counters], [23, 3]);
});

test('undone halfway, or a tab closed halfway: the state has all it takes to go on', () => {
  let s = table([], ['seer', 'rat', 'bear']);
  s = act(s, DB, { t: 'MOVE', ids: [s.seats.s1.zones.library[0]], to: 'battlefield' });
  const asks = [], ask = a => { asks.push(a.key); return []; };
  const half = stepTop(s, DB, { ask });
  assert.deepEqual([asks, topOf(half).at, half.seats.s1.zones.hand.length], [['scry'], 1, 0]);
  const other = JSON.parse(JSON.stringify(half));                       // a reload, or another player's tab
  const done = resolveTop(other, DB, { ask });
  assert.deepEqual([asks, done.seats.s1.zones.hand.length, done.stack], [['scry'], 1, []]);
  assert.equal(stepTop(s, DB, { ask }).stack[0].at, 1, 'undone: the scry is asked again');
});

test('two players press Resolve at once: it is done once, and sets things off once', () => {
  let s = act(table(['warden', 'pride']), DB, make('bear'));
  const sent = [];
  stepTop(s, DB, { send: a => sent.push(a) });
  for (const a of [sent[0], sent[0]]) s = act(s, DB, a);
  assert.equal(s.life, 21);
  assert.equal([...s.stack, ...s.pending].filter(x => x.name === 'Pridemate').length, 1);
  assert.equal(zoneOf(reduce(s, sent[0]), idOf(s, 'Bear')), 'battlefield');
});
