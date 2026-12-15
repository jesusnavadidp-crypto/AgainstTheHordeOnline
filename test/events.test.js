// Is it one event or several? What a card says ("one or more", "a creature", "only once each turn"), and each event
// being a trigger of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newTriggers, readTriggers } from '../horde/js/triggers.js';
import { validAction } from '../horde/js/actions.js';
import { reduce } from '../horde/js/game.js';
import { card, game, idsOf, run, skipSetup } from './helpers.js';

const cre = (name, text, more = {}) => ({ name, type: 'Creature — Human', power: '2', toughness: '2', text, ...more });
const DB = {
  ognis: cre('Ognis', 'Whenever a creature you control with haste attacks, create a tapped Treasure token.', { parts: ['treasure'] }),
  xorn: cre('Xorn', 'If you would create one or more Treasure tokens, instead create those tokens plus an additional Treasure token.', { parts: ['treasure'] }),
  chatter: cre('Chatter', 'If one or more tokens would be created under your control, those tokens plus that many Food tokens are created instead.', { parts: ['food'] }),
  arti: cre('Arti', 'Whenever one or more artifacts you control enter, draw a card.'),
  daily: cre('Daily', 'Whenever one or more artifacts you control enter, draw a card. This ability triggers only once each turn.'),
  warden: cre('Warden', 'Whenever another creature enters, you gain 1 life.'),
  pride: cre('Pride', 'Whenever you gain life, put a +1/+1 counter on this creature.'),
  many: cre('Many', 'Whenever one or more +1/+1 counters are put on this creature, draw a card.'),
  morbid: cre('Morbid', 'Whenever one or more other creatures die, draw a card.'),
  pair: cre('Pair', 'Whenever you attack with two or more creatures, draw a card.'),
  hasty: cre('Hasty', 'Haste'), bear: cre('Bear', ''),
  treasure: { name: 'Treasure', type: 'Token Artifact — Treasure', text: '' }, food: { name: 'Food', type: 'Token Artifact — Food', text: '' },
};
const make = (ref, n = 1) => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: /Creature/.test(DB[ref].type), owner: 's1' });
const start = (...refs) => run(skipSetup(game([card('X')])), { t: 'SEAT', seat: 's1', name: 'Ann' }, ...refs.map(r => make(r)));
const set = (s, a) => newTriggers(s, reduce(s, a), DB, a);
const told = items => items.map(x => [x.name, x.srcs.length, ...(x.amt ? [x.amt] : [])]);

test('a trigger for each event, with what it counted; "one or more" is one', () => {
  const s = start('arti', 'warden', 'morbid', 'bear', 'bear', 'bear');
  assert.deepEqual(told(set(s, make('treasure', 4))), [['Arti', 1, 4]]);
  assert.deepEqual(told(set(s, make('bear', 3))), Array(3).fill(['Warden', 1]));
  assert.deepEqual(told(set(s, { t: 'MOVE', ids: idsOf(s, 'Bear'), to: 'graveyard' })), [['Morbid', 1, 3]]);
  const t = start('many');
  assert.deepEqual(told(set(t, { t: 'COUNTER', ids: idsOf(t, 'Many'), d: 3 })), [['Many', 1, 3]]);
});

test('"only once each turn": not again until the next turn', () => {
  const t = readTriggers(DB.daily.text, DB.daily.type, 'Daily')[0];
  assert.deepEqual([t.cap, t.effect], [true, 'draw a card.']);
  let s = start('daily');
  const go = a => { const items = set(s, a); s = run(s, a, ...(items.length ? [{ t: 'STACK_PUSH', items }] : [])); assert.ok(!items.length || validAction({ t: 'STACK_PUSH', items })); return s.stack.length; };
  assert.equal(go(make('treasure', 3)), 1);
  assert.equal(go(make('food')), 1, 'later that turn');
  s = run(s, { t: 'STACK_POP', ids: s.stack.map(x => x.id), how: 'skipped' }, { t: 'START_HORDE_TURN' });
  assert.equal(go(make('food')), 1, 'the next turn');
});

test('"you attack with two or more creatures"', () => {
  const s = start('pair', 'bear', 'bear'), [x, y] = idsOf(s, 'Bear');
  assert.deepEqual(told(set(s, { t: 'SURVIVOR_ATTACK', ids: [x], damage: 2 })), []);
  assert.deepEqual(told(set(s, { t: 'SURVIVOR_ATTACK', ids: [x, y], damage: 4 })), [['Pair', 1, 2]]);
});
