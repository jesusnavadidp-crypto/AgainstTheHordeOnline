// Is it one event or several? What a card says ("one or more", "a creature", "only once each turn"), and a line that
// triggered three times being three events for what watches it (`times`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planStep, readEffects } from '../horde/js/effects.js';
import { newTriggers, readTriggers, triggerOf } from '../horde/js/triggers.js';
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
// What a line does when applied.
const actions = (s, item) => readEffects(triggerOf(DB, item).effect, item.name).steps.flatMap(st => planStep(s, DB, item, st).actions);

test('Ognis and Xorn: three hasty attackers, three Treasures one by one, three more', () => {
  const s = start('ognis', 'xorn', 'hasty', 'hasty', 'hasty'), atk = { t: 'SURVIVOR_ATTACK', ids: idsOf(s, 'Hasty'), damage: 6 };
  const [ognis] = set(s, atk);
  assert.deepEqual(told([ognis]), [['Ognis', 3]]);
  const [a] = actions(s, ognis);
  assert.deepEqual([a.n, a.times, validAction(a)], [3, 3, true]);
  const [xorn] = set(s, a), [b] = actions(reduce(s, a), xorn);
  assert.deepEqual([told([xorn]), b.n, b.extra], [[['Xorn', 3, 3]], 3, true]);
  assert.deepEqual(told(set(s, make('treasure', 3))), [['Xorn', 1, 3]], 'three made at once by one effect: one more');
});

test('each event counts what it made, and "one or more" sees each', () => {
  const s = start('chatter', 'arti'), a = { ...make('treasure', 4), times: 2 };
  assert.deepEqual(told(set(s, a)), [['Arti', 2, 4], ['Chatter', 2, 4]]);
  assert.deepEqual(told(set(s, make('treasure', 4))), [['Arti', 1, 4], ['Chatter', 1, 4]]);
});

test('life and counters: three gains of 1 are three triggers, and so on', () => {
  const s = start('warden', 'pride'), [w] = set(s, { ...make('bear', 3) });
  const [gain] = actions(s, w);
  assert.deepEqual([gain.d, gain.times], [3, 3]);
  const [p] = set(s, gain);
  assert.deepEqual(told([p]), [['Pride', 3, 3]]);
  const [c] = actions(s, p);
  assert.deepEqual([c.d, c.times], [3, 3]);
  const t = start('many');
  assert.deepEqual(told(set(t, { t: 'COUNTER', ids: idsOf(t, 'Many'), d: 3, times: 3 })), [['Many', 3, 3]]);
  assert.deepEqual(told(set(t, { t: 'COUNTER', ids: idsOf(t, 'Many'), d: 3 })), [['Many', 1, 3]]);
});

test('deaths: a board wipe is one event, three sacrifices are three', () => {
  const s = start('morbid', 'bear', 'bear', 'bear'), die = { t: 'MOVE', ids: idsOf(s, 'Bear'), to: 'graveyard' };
  assert.deepEqual(told(set(s, die)), [['Morbid', 1, 3]]);
  assert.deepEqual(told(set(s, { ...die, times: 3 })), [['Morbid', 3, 3]]);
});

test('"only once each turn": not again until the next turn', () => {
  const t = readTriggers(DB.daily.text, DB.daily.type, 'Daily')[0];
  assert.deepEqual([t.cap, t.effect], [true, 'draw a card.']);
  let s = start('daily');
  const go = a => { const items = set(s, a); s = run(s, a, ...(items.length ? [{ t: 'TRIGGER', items }] : [])); assert.ok(!items.length || validAction({ t: 'TRIGGER', items })); return s.todo.reduce((n, x) => n + x.srcs.length, 0); };
  assert.equal(go({ ...make('treasure', 3), times: 3 }), 1, 'three events, once');
  assert.equal(go(make('food')), 1, 'later that turn');
  s = run(s, { t: 'TRIGGER_DONE', ids: s.todo.map(x => x.id) }, { t: 'START_HORDE_TURN' });
  assert.equal(go(make('food')), 1, 'the next turn');
});

test('"you attack with two or more creatures"', () => {
  const s = start('pair', 'bear', 'bear'), [x, y] = idsOf(s, 'Bear');
  assert.deepEqual(told(set(s, { t: 'SURVIVOR_ATTACK', ids: [x], damage: 2 })), []);
  assert.deepEqual(told(set(s, { t: 'SURVIVOR_ATTACK', ids: [x, y], damage: 4 })), [['Pair', 1, 2]]);
});
