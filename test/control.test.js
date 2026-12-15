// "Gain control of…" (effects.js), and giving the cards back at end of turn (game.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planStep, readEffects, readModes } from '../horde/js/effects.js';
import { newTriggers } from '../horde/js/triggers.js';
import { validAction } from '../horde/js/actions.js';
import { reduce } from '../horde/js/game.js';
import { kwOn } from '../horde/js/rules.js';
import { card, game, idsOf, run, skipSetup } from './helpers.js';

const cre = (name, power, text = '') => ({ name, type: 'Creature — Human', power: String(power), toughness: String(power), text });
const DB = { big: cre('Big', 5), small: cre('Small', 1), mine: cre('Mine', 4), soul: cre('Soul', 1, 'Whenever another creature enters, you gain 1 life.') };
const MOB = 'Choose one —\n• Gain control of all creatures with power 4 or greater until end of turn. Untap those creatures. They gain haste until end of turn.\n• Gain control of all creatures with power 3 or less until end of turn. Untap those creatures. They gain haste until end of turn.';
const make = (ref, n, owner) => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: true, tapped: true, ...(owner && { owner }) });
const setup = () => run(game([card('X')]), { t: 'SEAT', seat: 's1', name: 'Ann' }, make('big', 2), make('small', 3), make('mine', 1, 's1'));
const item = { ref: 'mob', name: 'Mob Rule', when: 'spell', i: 0, owner: 's1', srcs: [999] };
const on = (s, side) => (side ? s.seats[side].zones : s.zones).battlefield.map(id => s.cards[id].name).sort();

test('Mob Rule: each option takes its creatures, untapped and with haste, until end of turn', () => {
  const [strong, weak] = readModes(MOB, 'Mob Rule').modes;
  assert.deepEqual([strong.check, strong.steps.length, weak.check, weak.steps.length], [false, 1, false, 1]);
  const s = setup(), p = planStep(s, DB, item, strong.steps[0]);
  assert.equal(p.label, 'Gain control of 2 creatures until end of turn, untap them and give them haste');
  assert.ok(p.actions.every(validAction));
  const t = run(s, ...p.actions);
  assert.deepEqual([on(t, 's1'), on(t)], [['Big', 'Big', 'Mine'], ['Small', 'Small', 'Small']]);
  for (const id of t.seats.s1.zones.battlefield) assert.deepEqual([t.cards[id].tapped, kwOn(t, DB, t.cards[id], 'haste')], [false, true], 'yours too');
  const back = run(t, { t: 'END_SURVIVOR_TURN' });
  assert.deepEqual([on(back, 's1'), on(back)], [['Mine'], ['Big', 'Big', 'Small', 'Small', 'Small']]);
  for (const id of idsOf(back, 'Big')) assert.deepEqual([back.cards[id].orig, back.cards[id].back, back.cards[id].eot], [undefined, undefined, undefined]);
  assert.deepEqual(on(run(s, ...planStep(s, DB, item, weak.steps[0]).actions), 's1'), ['Mine', 'Small', 'Small', 'Small']);
});

test('the Horde takes yours, and they come back when its turn ends', () => {
  let s = skipSetup(setup()); s = run(s, { t: 'START_HORDE_TURN' });
  const p = planStep(s, DB, { ...item, owner: undefined }, readModes(MOB).modes[0].steps[0]);
  const t = run(s, ...p.actions);
  assert.deepEqual([on(t, 's1'), idsOf(t, 'Mine').every(id => !t.cards[id].owner)], [[], true]);
  assert.deepEqual(on(run(t, { t: 'BEGIN_COMBAT', ids: [] }, { t: 'END_COMBAT', damage: 0, poison: 0, kill: [] }), 's1'), ['Mine']);
});

test('taken for good, sacrificed, or taken twice', () => {
  const s = setup(), [x, y] = idsOf(s, 'Big'), take = { t: 'TAKE', ids: [x, y], seat: 's1', to: 'battlefield', eot: true }, end = { t: 'END_SURVIVOR_TURN' };
  let t = run(s, take, { t: 'TAKE', ids: [x], to: 'battlefield' }, { t: 'TAKE', ids: [x], seat: 's1', to: 'battlefield' }, end);
  assert.deepEqual([t.cards[x].owner, t.cards[y].owner], ['s1', undefined], 'x was given back, then taken for good');
  t = run(s, { t: 'TAKE', ids: [x], seat: 's1', to: 'battlefield' }, end);
  assert.equal(t.cards[x].owner, 's1');
  t = run(s, take, { t: 'MOVE', ids: [x], to: 'graveyard' }, end);
  assert.equal(t.seats.s1.zones.battlefield.length, 1);
  assert.ok(!t.zones.battlefield.includes(x));
  assert.ok(!validAction({ t: 'MOVE', ids: [x], to: 'graveyard', eot: true }));
});

test('other wordings', () => {
  const r = t => { const { steps, check } = readEffects(t, 'X'); return [steps.map(x => (x.do === 'pick' ? { pick: x.n, ...x.then } : x)).map(({ on, ...x }) => x), check]; };
  const all = { do: 'control', eot: true, untap: true, kw: ['haste'] };
  assert.deepEqual(r('gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn.'), [[{ pick: 1, ...all }], false]);
  assert.deepEqual(r('gain control of target permanent until end of turn. Untap that permanent. Until end of turn, it gains haste.'), [[{ pick: 1, ...all }], false]);
  assert.deepEqual(r('Untap all creatures and gain control of them until end of turn. They gain haste until end of turn.'), [[all], false]);
  assert.deepEqual(r('gain control of target creature until end of turn. Untap that creature and it gains haste until end of turn.'), [[{ pick: 1, ...all }], false]);
  assert.deepEqual(r('gain control of target creature.'), [[{ pick: 1, do: 'control' }], false]);
  assert.deepEqual(r('gain control of target creature for as long as you control this creature.'), [[], true], 'left to the player');
  assert.deepEqual(r('each opponent gains control of target creature.'), [[], true]);
});

test('a change of control is not a creature entering', () => {
  const s = run(setup(), make('soul', 1, 's1')), a = { t: 'TAKE', ids: idsOf(s, 'Big'), seat: 's1', to: 'battlefield', eot: true };
  assert.deepEqual(newTriggers(s, reduce(s, a), DB, a), []);
});
