// Triggers that other effects make: "at the beginning of the next end step" (603.7) and "when you do" (603.12), and the "if" of a
// trigger, looked at twice (603.4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topOf } from '../horde/js/stack.js';
import { readEffects } from '../horde/js/effects.js';
import { condition, holds } from '../horde/js/effects/conditions.js';
import { reduce } from '../horde/js/game.js';
import { card, game, idOf, idsOf, run, skipSetup, zoneOf } from './helpers.js';
import { act, down, resolveAll, resolveTop } from './table.js';

const cre = (name, text, more = {}) => ({ name, type: 'Creature — Human', power: '2', toughness: '2', cmc: 3, text, ...more });
const DB = {
  bear: cre('Bear', ''), warrior: cre('Warrior', '', { type: 'Token Creature — Warrior', power: '1', toughness: '1', colors: ['R'] }),
  raid: cre('Raider', 'Mobilize 2', { parts: ['warrior'] }),
  blink: cre('Blinker', 'When this creature enters, exile target creature you control. Return that card to the battlefield under its owner\'s control at the beginning of the next end step.'),
  memory: cre('Keeper', 'When this creature enters, at the beginning of your next upkeep, draw a card.'),
  pyre: cre('Pyre', 'When this creature enters, sacrifice another creature. When you do, you gain 3 life.'),
  raise: cre('Raiser', 'When this creature enters, return target creature card from your graveyard to the battlefield. Sacrifice it at the beginning of the next end step.'),
  guard: cre('Guard', 'When this creature enters, if you control three or more creatures, you gain 5 life.'),
};
const make = (ref, owner = 's1', n = 1) => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: true, ...(owner && { owner }) });
// Ann's turn, with `board` in play.
const table = (...board) => run({ ...skipSetup(game([card('X'), card('Y'), card('Z')])), phase: 'survivors', step: 'main1' }, { t: 'SEAT', seat: 's1', name: 'Ann' }, ...board.map(x => make(x)));

test('mobilize: its tokens are sacrificed at the next end step, and only they are', () => {
  let s = table('raid', 'bear');
  s = reduce(s, { ...make('warrior') });                                 // one of its own, from before
  s = act(s, DB, { t: 'SURVIVOR_ATTACK', ids: [idOf(s, 'Raider')], damage: 2 });
  s = resolveAll(s, DB).s;
  assert.equal(idsOf(s, 'Warrior').length, 3);
  assert.equal(s.delayed.length, 1);
  assert.equal(s.stack.length, 0, 'nothing on the stack until then');
  s = act(s, DB, { t: 'END_SURVIVOR_TURN' });
  assert.deepEqual([down(s), s.delayed], [['Raider'], []]);
  s = resolveAll(s, DB).s;
  assert.equal(idsOf(s, 'Warrior').length, 1);
  assert.equal(zoneOf(s, idOf(s, 'Raider')), 'battlefield');
});

test('exiled until the next end step: it comes back then', () => {
  let s = table('bear');
  const bear = run(s, { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', entries: [{ ref: 'bear', name: 'Bear', section: 'main', creature: true }], order: [0], hand: 0 });
  s = reduce(bear, { t: 'MOVE', ids: [...bear.seats.s1.zones.battlefield], to: 'graveyard' });
  const id = s.seats.s1.zones.library[0];
  s = reduce(s, { t: 'MOVE', ids: [id], to: 'battlefield' });
  s = act(s, DB, make('blink'));
  s = resolveTop(s, DB, { choice: { vals: {}, picks: { 0: [id] }, refs: {} } });
  assert.equal(zoneOf(s, id), 'exile');
  s = resolveAll(act(s, DB, { t: 'END_SURVIVOR_TURN' }), DB).s;
  assert.equal(zoneOf(s, id), 'battlefield');
});

test('"your next upkeep" waits for that player\'s, not the other side\'s', () => {
  let s = resolveAll(act(table(), DB, make('memory', null)), DB).s;
  assert.equal(s.delayed[0].turn, 'you');
  s = act(s, DB, { t: 'END_SURVIVOR_TURN' });
  assert.equal(s.delayed.length, 1);
  s = act(s, DB, { t: 'START_HORDE_TURN' });
  assert.deepEqual([down(s), s.delayed], [['Keeper'], []]);
});

test('"when you do" is a trigger of its own, put on the stack after the first; not if nothing was done', () => {
  let s = act(table('bear'), DB, make('pyre'));
  const choice = { vals: {}, picks: {}, refs: {} };
  s = resolveTop(s, DB, { choice });
  assert.equal(zoneOf(s, idOf(s, 'Bear') ?? -1) === 'battlefield', false);
  assert.deepEqual([s.life, down(s)], [20, ['Pyre']], 'the others can respond to it');
  assert.equal(resolveTop(s, DB).life, 23);
  const none = resolveTop(act(table(), DB, make('pyre')), DB, { choice });
  assert.deepEqual([none.life, none.stack], [20, []]);
});

test('who "it" is can\'t be told: the delayed trigger still comes, and says to check the card', () => {
  const { steps, check } = readEffects('return target creature card from your graveyard to the battlefield. Sacrifice it at the beginning of the next end step.', 'Raiser');
  assert.equal(check, true);
  assert.deepEqual(steps, [{ do: 'delay', when: 'end', turn: 'each', text: 'Sacrifice <it>' }]);
  assert.deepEqual(readEffects('Sacrifice <it>', 'Raiser'), { steps: [], check: true });
});

test('the "if" of a trigger is looked at when it would trigger, and again when it resolves', () => {
  assert.deepEqual(act(table('bear'), DB, make('guard')).stack, [], 'two creatures: it doesn\'t trigger');
  let s = act(table('bear', 'bear'), DB, make('guard'));
  assert.deepEqual(down(s), ['Guard']);
  assert.equal(resolveTop(s, DB).life, 25);
  s = reduce(s, { t: 'MOVE', ids: [idsOf(s, 'Bear')[0]], to: 'graveyard' });
  assert.equal(resolveAll(s, DB).s.life, 20, 'one left meanwhile: it does nothing');
  assert.equal(topOf(resolveAll(s, DB).s), null);
});

test('conditions: what the table can tell, and what it can\'t', () => {
  const s = { ...table('bear'), life: 5, hordeLife: null }, so = (w, item = { owner: 's1', srcs: [idOf(table('bear'), 'Bear')] }) => holds(s, DB, item, w);
  assert.equal(so('you have 5 or less life'), true);
  assert.equal(so('you have 10 or more life'), false);
  assert.equal(so('you have 10 or more life', { srcs: [1] }), null, 'the Horde has no life total here');
  assert.equal(so('you control no creatures'), false);
  assert.equal(so('you control another creature'), false);
  assert.equal(so('you gained life this turn'), false);
  assert.equal(so('it\'s your turn'), true);
  assert.equal(so('it\'s not your turn'), false);
  assert.equal(so('you have no cards in hand'), true);
  assert.equal(so('the moon is full'), null);
  assert.deepEqual(condition('if you control a Bear, draw a card.'), { words: 'you control a bear', rest: 'draw a card.' });
  assert.equal(condition('draw a card if you can.'), null);
});
