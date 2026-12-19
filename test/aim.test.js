// "Target player": whom an effect is aimed at. Doubling power, and copies of other cards. Real card texts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validAction } from '../horde/js/actions.js';
import { automatic, nextStep, planLine, readEffects } from '../horde/js/effects.js';
import { power } from '../horde/js/rules.js';
import { topOf } from '../horde/js/stack.js';
import { card, game, idOf, idsOf, run, skipSetup } from './helpers.js';
import { act, resolveTop } from './table.js';

const cre = (name, text, p = 2, t = 2) => ({ name, type: 'Creature — Beast', text, power: String(p), toughness: String(t), cmc: 3 });
const spell = (name, text) => ({ name, type: 'Instant', text, cmc: 3 });
const DB = {
  zop: cre('Zopandrel, Hunger Dominus', 'Reach\nAt the beginning of each combat, double the power and toughness of each creature you control until end of turn.', 4, 6),
  bear: cre('Bear', '', 2, 3), saproling: { name: 'Saproling', type: 'Token Creature — Saproling', text: '', power: '1', toughness: '1' },
  harvest: spell('Second Harvest', "For each token you control, create a token that's a copy of that permanent."),
  sign: spell("Night's Whisper", 'Target player draws two cards and loses 2 life.'), rot: spell('Mind Rot', 'Target player discards two cards.'),
  artist: cre('Blood Artist', 'Whenever this creature or another creature dies, target player loses 1 life and you gain 1 life.'),
  x: { name: 'X', type: 'Creature', text: '' },
};
const seat = (s, id, name) => run(s, { t: 'SEAT_DECK', seat: id, name, deckName: 'D', hand: 2, order: [0, 1, 2, 3, 4, 5], entries: Array.from({ length: 6 }, () => ({ ref: 'bear', name: 'Bear', section: 'main', creature: true })) });
const table = () => seat(seat(skipSetup(game(Array.from({ length: 8 }, () => card('X')))), 's1', 'Ann'), 's2', 'Bob');
const make = (s, ref, owner, n = 1) => run(s, { t: 'CREATE', ref, name: DB[ref].name, n, creature: true, ...(owner && { owner }) });
// A spell of `owner` (none: the Horde) on the stack.
function cast(s, ref, owner) {
  s = structuredClone(s);
  const id = s.nextId++;
  s.cards[id] = { id, ref, name: DB[ref].name, owner, spell: true, counters: 0 };
  (owner ? s.seats[owner] : s).zones.stack.push(id);
  return run(s, { t: 'NOTE', msg: '' });
}

test('target player: every player can be chosen, the Horde first for a Survivor\'s card', () => {
  const s = cast(table(), 'sign', 's1'), line = planLine(s, DB, topOf(s));
  assert.deepEqual(line.aim, { options: ['', 's1', 's2'], chosen: '' });
  assert.equal(automatic(line, topOf(s)), false, 'it waits for the player');
  const hands = who => { const r = resolveTop(s, DB, { choice: { who } }); return [r.zones.hand.length, r.seats.s1.zones.hand.length, r.seats.s2.zones.hand.length, r.life, r.zones.library.length]; };
  assert.deepEqual(hands(undefined), [2, 2, 2, 20, 4], 'the Horde draws two and loses two');
  assert.deepEqual(hands('s1'), [0, 4, 2, 18, 8], 'yourself');
  assert.deepEqual(hands('s2'), [0, 2, 4, 18, 8], 'another Survivor');
});

test('a Horde card aimed at a player: with several Survivors someone must choose', () => {
  const s = cast(table(), 'sign'), item = topOf(s);
  assert.equal(nextStep(item, planLine(s, DB, item)).need, 'choice');
  const r = resolveTop(s, DB, { choice: { who: 's2' } });
  assert.deepEqual([r.seats.s1.zones.hand.length, r.seats.s2.zones.hand.length], [2, 4]);
  assert.equal(readEffects('target opponent loses 2 life.').steps[0].aim, 'opp');
  assert.deepEqual(planLine(s, DB, { ...item, kind: 'trigger', when: 'enters', text: 'target opponent mills two cards.' }).aim.options, ['s1', 's2'], 'an opponent: not the Horde itself');
});

test('target player discards: that player chooses, on a line of their own', () => {
  let s = resolveTop(cast(table(), 'rot', 's1'), DB, { choice: { who: 's2' } });
  const item = topOf(s);
  assert.deepEqual([item.part, item.who], ['s2', 's2']);
  assert.equal(s.seats.s2.zones.hand.length, 2, 'nothing yet');
  s = resolveTop(s, DB);
  assert.deepEqual([s.seats.s2.zones.hand.length, s.seats.s1.zones.hand.length, s.stack.length], [0, 2, 0]);
});

test('Blood Artist still drains the Horde unless told otherwise', () => {
  let s = make(table(), 'artist', 's1');
  s = act(s, DB, { t: 'MOVE', ids: idsOf(s, 'Blood Artist'), to: 'graveyard' });
  const r = resolveTop(s, DB);
  assert.deepEqual([r.life, r.zones.library.length], [21, 7]);
});

test('whom it is aimed at is checked before a room takes it', () => {
  const a = who => validAction({ t: 'STACK_STEP', id: 1, at: 0, acts: [], who });
  assert.ok(a('') && a('s1'));
  assert.ok(!a('__proto__') && !a(3) && !a(null));
});

test('Zopandrel doubles power and toughness, counters included, until end of turn', () => {
  let s = make(make(table(), 'zop', 's1'), 'bear', 's1');
  const pt = (st, n) => { const { p, t } = power(st, DB, st.cards[idOf(st, n)]); return [p, t]; }, bear = s.seats.s1.zones.battlefield.at(-1);
  const at = (st, id) => { const { p, t } = power(st, DB, st.cards[id]); return [p, t]; };
  s = run(s, { t: 'PHASE', phase: 'survivors' }, { t: 'COUNTER', ids: [bear], d: 1 });
  s = act(s, DB, { t: 'STEP', step: 'combat', from: s.step || 'main1' });
  assert.equal(topOf(s)?.name, 'Zopandrel, Hunger Dominus');
  assert.ok(automatic(planLine(s, DB, topOf(s)), topOf(s)));
  s = resolveTop(s, DB);
  assert.deepEqual(pt(s, 'Zopandrel, Hunger Dominus'), [8, 12]);
  assert.deepEqual(at(s, bear), [6, 8]);
  s = run(s, { t: 'END_SURVIVOR_TURN' });
  assert.deepEqual(at(s, bear), [3, 4]);
});

test('double the power of a target, and +1/+1 counters', () => {
  assert.deepEqual(readEffects("double target creature's power until end of turn.").steps[0].then, { do: 'double', on: undefined, by: 2, what: 'p' });
  assert.deepEqual(readEffects('Double the number of +1/+1 counters on each creature you control.').steps[0].what, 'c');
  assert.equal(readEffects('double the amount of mana.').check, true);
});

test('Second Harvest copies each token once, and not what is not a token', () => {
  let s = make(table(), 'saproling', 's1', 3);
  s = make(s, 'bear', 's1');
  s = make(s, 'saproling', 's2');
  const card0 = s.seats.s1.zones.hand[0];
  s = run(s, { t: 'MOVE', ids: [card0], to: 'battlefield' });
  s = resolveTop(cast(s, 'harvest', 's1'), DB);
  const mine = s.seats.s1.zones.battlefield.map(id => s.cards[id].name);
  assert.equal(mine.filter(n => n === 'Saproling').length, 6);
  assert.equal(mine.filter(n => n === 'Bear').length, 3, 'the token Bear copied, the card not');
  assert.equal(idsOf(s, 'Saproling').length, 7);
  const many = resolveTop(cast(make(table(), 'saproling', 's1', 130), 'harvest', 's1'), DB);
  assert.equal(idsOf(many, 'Saproling').length, 260, 'a big board too');
  assert.equal(readEffects("create a token that's a copy of target creature you control, except it has haste.").check, true);
});

test('"target player loses 1 life" needs nobody while there is one opponent to aim it at', () => {
  const one = seat(skipSetup(game(Array.from({ length: 8 }, () => card('X')))), 's1', 'Ann');
  const dies = s0 => { const s = make(make(s0, 'artist'), 'saproling'); return act(s, DB, { t: 'MOVE', ids: [idOf(s, 'Saproling')], to: 'graveyard' }); };
  const s = dies(one), two = dies(table());
  assert.equal(topOf(s).name, 'Blood Artist');
  assert.equal(automatic(planLine(s, DB, topOf(s)), topOf(s)), true);
  assert.equal(automatic(planLine(two, DB, topOf(two)), topOf(two)), false, 'two Survivors: one of them is chosen');
  const draw = cast(one, 'sign', 's1');
  assert.equal(automatic(planLine(draw, DB, topOf(draw)), topOf(draw)), false, 'drawing cards is for the player to aim');
});
