// Dice: the ROLL action, and cards that roll (the roll step, "the result", result tables). Real card texts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refusal, validAction } from '../horde/js/actions.js';
import { rollWords } from '../horde/js/dice.js';
import { automatic, nextStep, planLine, readEffects } from '../horde/js/effects.js';
import { readTriggers } from '../horde/js/triggers.js';
import { topOf } from '../horde/js/stack.js';
import { card, game, idOf, idsOf, run, skipSetup } from './helpers.js';
import { act, stepTop } from './table.js';

const DB = {
  dragon: { name: 'Ancient Copper Dragon', type: 'Creature — Elder Dragon', power: '6', toughness: '5', parts: ['treasure'],
    text: 'Flying\nWhenever this creature deals combat damage to a player, roll a d20. You create a number of Treasure tokens equal to the result.' },
  treasure: { name: 'Treasure', type: 'Token Artifact — Treasure', text: '' },
  pixie: { name: 'Pixie Guide', type: 'Creature — Faerie', power: '1', toughness: '3', text: 'When this creature enters, roll a d20.\n1—9 | You gain 1 life.\n10—19 | Draw a card.\n20 | You gain 20 life.' },
  coin: { name: 'Gambler', type: 'Creature — Human', power: '1', toughness: '1', text: 'When this creature enters, flip a coin. If you win the flip, you gain 5 life. If you lose the flip, you lose 2 life.' },
};
const make = ref => ({ t: 'CREATE', ref, name: DB[ref].name, n: 1, creature: true, owner: 's1' });
const table = () => run(skipSetup(game([card('X'), card('Y')])), { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', hand: 0, order: [0], entries: [{ ref: 'pixie', name: 'Card', section: 'main' }] });
const rolls = v => ({ ask: a => [{ t: 'ROLL', die: a.die, rolls: v, seat: 's1', ...(a.coin && { coin: true }) }] });
const finish = (s, v) => { for (let n = 0; topOf(s); n++) { assert.ok(n < 20); s = stepTop(s, DB, rolls(v)); } return s; };

test('ROLL keeps the last roll, numbered, and logs it', () => {
  let s = run(table(), { t: 'ROLL', die: 20, rolls: [17], seat: 's1' });
  assert.deepEqual(s.roll, { n: 1, die: 20, rolls: [17], seat: 's1' });
  assert.equal(s.log.at(-1).msg, 'Ann rolls a d20: 17.');
  s = run(s, { t: 'ROLL', die: 6, rolls: [3, 5] });
  assert.deepEqual([s.roll.n, s.log.at(-1).msg], [2, 'The Horde rolls 2d6: 3 and 5, 8 in all.']);
  assert.equal(rollWords({ die: 6, rolls: [4] }, true), 'roll a d6: 4');
  assert.equal(rollWords({ die: 2, rolls: [1, 2], coin: true }), 'flips 2 coins: heads and tails');
});

test('a room refuses a die that doesn\'t exist and a roll it can\'t show', () => {
  for (const die of [2, 4, 6, 8, 10, 12, 20]) assert.ok(validAction({ t: 'ROLL', die, rolls: [1, die] }), 'd' + die);
  for (const a of [{ die: 7, rolls: [1] }, { die: 6, rolls: [7] }, { die: 6, rolls: [0] }, { die: 6, rolls: [] }, { die: 6 }, { rolls: [1] }, { die: 6, rolls: Array(21).fill(1) }, { die: 6, rolls: [1], coin: true }, { die: 6, rolls: [1.5] }])
    assert.equal(validAction({ t: 'ROLL', ...a }), false, JSON.stringify(a));
  assert.equal(refusal(table(), { t: 'ROLL', die: 6, rolls: [1], seat: 's1' }, 's1'), null);
});

test('rolls in card text', () => {
  const one = t => readEffects(t).steps[0];
  assert.deepEqual(one('Roll a d20.'), { do: 'roll', die: 20, dice: 1 });
  assert.deepEqual(one('Roll two d6.'), { do: 'roll', die: 6, dice: 2 });
  assert.deepEqual(one('Roll a six-sided die.'), { do: 'roll', die: 6, dice: 1 });
  assert.deepEqual(one('Flip a coin.'), { do: 'roll', die: 2, dice: 1, coin: true });
  assert.deepEqual(readEffects('Roll a d20. If the result is 10 or higher, draw a card.').steps[1], { do: 'table', rows: [{ lo: 10, hi: 999, text: 'draw a card' }] });
  const odd = readEffects('Flip a coin. If both players agree, draw a card.');
  assert.deepEqual([odd.steps.length, odd.check], [1, true], 'an "if" it can\'t judge does nothing by itself');
});

test('Ancient Copper Dragon makes as many Treasures as the die shows', () => {
  let s = act(run(table(), make('dragon')), DB, { t: 'NOTE', msg: 'x' });
  s = act(s, DB, { t: 'SURVIVOR_ATTACK', ids: [idOf(s, 'Ancient Copper Dragon')], damage: 6 });
  const line = planLine(s, DB, topOf(s));
  assert.ok(automatic(line, topOf(s)), 'nothing to choose');
  assert.deepEqual(line.plans.map(p => p.label), ['Roll a d20', 'Create X Treasure']);
  const next = nextStep(topOf(s), line);
  assert.deepEqual([next.ask.die, next.ask.n], [20, 1]);
  s = stepTop(s, DB, rolls([13]));
  assert.equal(topOf(s).roll, 13, 'kept with the game: a reload goes on from here');
  assert.equal(idsOf(finish(s, [1]), 'Treasure').length, 13);
});

test('a result table: the row the roll falls in happens, and no other', () => {
  assert.match(readTriggers(DB.pixie.text, DB.pixie.type, 'Pixie Guide')[0].effect, /20 \| You gain 20 life\./);
  const after = v => { const s = finish(act(table(), DB, make('pixie')), [v]); return [s.life, s.seats.s1.zones.hand.length]; };
  assert.deepEqual([1, 9, 10, 19, 20].map(after), [[21, 0], [21, 0], [20, 1], [20, 1], [40, 0]]);
});

test('a coin flip: only the side it landed on', () => {
  const life = v => finish(act(table(), DB, make('coin')), [v]).life;
  assert.deepEqual([life(1), life(2)], [25, 18]);
});
