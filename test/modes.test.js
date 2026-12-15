// "Choose one —" (effects.js readModes, the To do tab's options) and what brings more tokens of a kind (Xorn).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planStep, readModes } from '../horde/js/effects.js';
import { newTriggers, readTriggers, triggerOf } from '../horde/js/triggers.js';
import { validAction } from '../horde/js/actions.js';
import { reduce } from '../horde/js/game.js';
import { power } from '../horde/js/rules.js';
import { modeText, toggleMode } from '../horde/js/ui/todorules.js';
import { card, game, idOf, idsOf, run, skipSetup } from './helpers.js';

const cre = (name, text, more = {}) => ({ name, type: 'Creature — Human', power: '2', toughness: '2', text, ...more });
const DB = {
  scoundrel: cre('Charming Scoundrel', 'Haste\nWhen this creature enters, choose one —\n• Discard a card, then draw a card.\n• Create a Treasure token.\n• Create a Wicked Role token attached to target creature you control.', { parts: ['role', 'treasure'] }),
  xorn: cre('Xorn', 'If you would create one or more Treasure tokens, instead create those tokens plus an additional Treasure token.', { parts: ['treasure'] }),
  maker: cre('Maker', 'If you would create a Clue, Food, or Treasure token, instead create one of each.'),
  taq: cre('Taq', 'If one or more creature tokens would be created under your control, three times that many of those tokens are created instead.'),
  bear: cre('Bear', ''), treasure: { name: 'Treasure', type: 'Token Artifact — Treasure', text: '' }, food: { name: 'Food', type: 'Token Artifact — Food', text: '' },
  role: { name: 'Cursed // Wicked', type: 'Token Enchantment — Aura Role', text: 'Enchanted creature is 1/1.', back: { name: 'Wicked', type: 'Token Enchantment — Aura Role', text: 'Enchanted creature gets +1/+1.' } },
};
const make = (ref, n = 1, owner = 's1') => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: /Creature/.test(DB[ref].type), ...(owner && { owner }) });
const start = (...refs) => run(skipSetup(game([card('X')])), { t: 'SEAT', seat: 's1', name: 'Ann' }, ...refs.map(r => make(r)));
const set = (s, a) => newTriggers(s, reduce(s, a), DB, a);

test('Xorn: one more Treasure each time Treasures are made, and not for other tokens', () => {
  const s = start('xorn'), one = a => set(s, a).map(x => [x.name, x.srcs.length]);
  assert.deepEqual(one(make('treasure')), [['Xorn', 1]]);
  assert.deepEqual(one(make('treasure', 3)), [['Xorn', 1]], 'one more, however many');
  assert.deepEqual(one(make('food')), []);
  assert.deepEqual(one(make('treasure', 1, null)), [], 'the Horde\'s');
  assert.deepEqual(one({ ...make('treasure'), extra: true }), [], 'not for the one it makes');
  assert.equal(readTriggers(DB.xorn.text, DB.xorn.type, 'Xorn')[0].effect, 'create a Treasure token.');
});

test('one of each, three times as many', () => {
  const m = set(start('maker'), make('food', 2));
  assert.equal(m.length, 1);
  assert.equal(triggerOf(DB, m[0]).effect, 'create that many Clue tokens and that many Treasure tokens.');
  assert.equal(m[0].amt, 2);
  assert.equal(set(start('taq'), make('bear', 2))[0].amt, 4, '2 made, 4 more');
  assert.deepEqual(set(start('taq'), make('food')), []);
});

test('reading the options and how many to choose', () => {
  const r = (h, n = 3) => { const { min, max, check } = readModes(`${h}\n${'• Draw a card.\n'.repeat(n).trim()}`); return [min, max, check]; };
  assert.deepEqual(r('choose one —'), [1, 1, false]);
  assert.deepEqual(r('Choose two —'), [2, 2, false]);
  assert.deepEqual(r('choose one or both —', 2), [1, 2, false]);
  assert.deepEqual(r('choose one or more —'), [1, 3, false]);
  assert.deepEqual(r('choose up to one —'), [0, 1, false]);
  assert.deepEqual(r('choose any number —'), [0, 3, false]);
  assert.deepEqual(r('choose one that hasn\'t been chosen —'), [1, 1, true]);
  assert.equal(readModes('draw a card.'), null);
  const m = readModes('choose one —\n• Sell Contraband — Create a Treasure token.\n• Win the game somehow.');
  assert.deepEqual(m.modes.map(x => x.steps.map(y => y.do)), [['token'], []]);
});

test('choosing: one replaces the other, or as many as the card allows', () => {
  assert.deepEqual(toggleMode([], 1, 1), [1]);
  assert.deepEqual(toggleMode([1], 2, 1), [2]);
  assert.deepEqual(toggleMode([1], 1, 1), []);
  assert.deepEqual(toggleMode([0, 1], 2, 2), [1, 2]);
  assert.deepEqual([modeText({ min: 1, max: 1 }, 1), modeText({ min: 2, max: 2 }, 1), modeText({ min: 1, max: 2 }, 0), modeText({ min: 1, max: 3 }, 2), modeText({ min: 0, max: 1 }, 0)],
    ['Choose one', 'Choose two: 1 chosen', 'Choose one or both', 'Choose one or more: 2 chosen', 'Choose up to one']);
});

test('each time is chosen on its own: two Scoundrels are two lines', () => {
  const s = start(), items = set(s, make('scoundrel', 2));
  assert.deepEqual(items.map(x => [x.srcs.length, x.one]), [[1, true], [1, true]]);
  assert.ok(validAction({ t: 'TRIGGER', items }));
  assert.equal(run(s, { t: 'TRIGGER', items }, { t: 'TRIGGER', items }).todo.length, 4);
});

test('a Role: the right face, on the chosen creature', () => {
  const s = start('scoundrel', 'bear'), bear = idOf(s, 'Bear'), [item] = set(start(), make('scoundrel'));
  const it = { ...item, srcs: [idOf(s, 'Charming Scoundrel')] }, step = readModes(triggerOf(DB, it).effect, it.name).modes[2].steps[0];
  const p = planStep(s, DB, it, step, undefined, [bear]);
  assert.deepEqual([p.pick.need, p.label], [1, 'Put a Wicked Role on Bear']);
  assert.ok(p.actions.every(validAction));
  const t = run(s, ...p.actions), role = t.cards[idsOf(t, 'Wicked')[0]];
  assert.deepEqual([role.attachedTo, role.flipped, role.owner], [bear, true, 's1']);
  assert.equal(power(t, DB, t.cards[bear]).p, 3);
  assert.equal(idsOf(run(t, { t: 'MOVE', ids: [bear], to: 'graveyard' }), 'Wicked').length, 0, 'it goes with the creature');
  assert.deepEqual(planStep(s, DB, it, step).actions, [], 'not before a creature is chosen');
});
