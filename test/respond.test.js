// Who could respond to the Horde before something resolves (respond.js), passing, and what resolves by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mustPass, responses } from '../horde/js/respond.js';
import { automatic, planLine } from '../horde/js/effects.js';
import { SEAT_ACTIONS, validAction } from '../horde/js/actions.js';
import { topOf } from '../horde/js/stack.js';
import { card, game, idOf, idsOf, run, skipSetup } from './helpers.js';

const c = (name, type, text = '', cost = '', more = {}) => ({ name, type, text, cost, cmc: (cost.match(/\{\d+\}|\{[WUBRG]\}/g) || []).reduce((n, x) => n + (+x.slice(1, -1) || 1), 0), ...more });
const DB = {
  land: c('Land', 'Basic Land — Island', '({T}: Add {U}.)'), bolt: c('Bolt', 'Instant', 'Deal 3 damage.', '{R}'), sorc: c('Sorc', 'Sorcery', 'Draw a card.', '{U}'),
  snap: c('Snap', 'Creature — Human', 'Flash\nWhen this creature enters, draw a card.', '{1}{U}', { power: '2', toughness: '1' }),
  free: c('Free', 'Instant', "If you control a commander, you may cast this spell without paying its mana cost.\nCounter target spell.", '{2}{U}'),
  bear: c('Bear', 'Creature — Bear', '', '{1}{G}', { power: '2', toughness: '2' }),
  pinger: c('Pinger', 'Creature — Wizard', '{T}: This creature deals 1 damage to any target.', '{2}{U}', { power: '1', toughness: '1' }),
  ring: c('Ring', 'Artifact', '{T}: Add {C}{C}.', '{1}'), clue: c('Clue', 'Token Artifact — Clue', '{2}, Sacrifice this token: Draw a card.'),
  altar: c('Altar', 'Artifact', 'Sacrifice a creature: Target player mills three cards.', '{2}'), slow: c('Slow', 'Artifact', '{1}: Draw a card. Activate only as a sorcery.', '{2}'),
  walker: c('Walker', 'Legendary Planeswalker — Test', '+1: Draw a card.\n−2: Destroy target creature.', '{3}'), sword: c('Sword', 'Artifact — Equipment', 'Equipped creature gets +1/+1.\nEquip {2}', '{1}'),
  guard: c('Guard', 'Creature — Zombie', 'Whenever another creature enters, you gain 1 life.', '', { power: '1', toughness: '1' }),
};
const make = (ref, n = 1) => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: /Creature/.test(DB[ref].type), owner: 'ann' });
// Ann on the Horde's turn, with `hand` and `board`.
function table(hand = [], board = []) {
  let s = run(game([card('X'), card('Y')]), { t: 'SEAT_DECK', seat: 'ann', name: 'Ann', deckName: 'D', hand: hand.length, order: hand.map((_, i) => i),
    entries: hand.map(ref => ({ ref, name: DB[ref].name, section: 'main' })) }, ...board.map(x => make(x)));
  s.seats.ann.kept = true;
  s = run(skipSetup(s), { t: 'START_HORDE_TURN' });
  return s;
}
const can = (hand, board) => responses(table(hand, board), DB, 'ann');

test('instants and cards with flash, with the mana for them', () => {
  assert.deepEqual(can(['bolt', 'sorc', 'bear'], ['land']), ['Bolt']);
  assert.deepEqual(can(['bolt'], []), [], 'no mana');
  assert.deepEqual([can(['snap'], ['land']), can(['snap'], ['land', 'land']), can(['snap'], ['ring'])], [[], ['Snap'], ['Snap']]);
  assert.deepEqual(can(['free'], []), ['Free'], 'it may cost nothing');
  const s = table(['bolt'], ['land']);
  assert.deepEqual(responses(run(s, { t: 'TAP', ids: idsOf(s, 'Land'), v: true }), DB, 'ann'), [], 'tapped out');
});

test('activated abilities it can pay for; not mana, sorcery speed, loyalty or equip', () => {
  assert.deepEqual(can([], ['pinger']), ['Pinger']);
  const s = table([], ['pinger']);
  assert.deepEqual(responses(run(s, { t: 'TAP', ids: [idOf(s, 'Pinger')], v: true }), DB, 'ann'), []);
  assert.deepEqual([can([], ['clue', 'land']), can([], ['clue', 'land', 'land'])], [[], ['Clue']]);
  assert.deepEqual([can([], ['altar']), can([], ['altar', 'bear'])], [[], ['Altar']]);
  assert.deepEqual(can([], ['land', 'land', 'land', 'ring', 'slow', 'walker', 'sword', 'bear']), []);
});

const item = { ref: 'guard', name: 'Guard', when: 'enters', i: 0, srcs: [1] };
test('only the Horde\'s wait, for who is here, could respond and has not passed', () => {
  const s = run(table(['bolt'], ['land']), { t: 'SEAT', seat: 'bob', name: 'Bob' }, { t: 'STACK_PUSH', items: [item] }), here = ['ann', 'bob'];
  const wait = (x, seats = here) => mustPass(x, DB, topOf(x), seats);
  assert.deepEqual(wait(s), ['ann']);
  assert.deepEqual(wait(s, ['bob']), [], 'she left');
  const pass = { t: 'STACK_PASS', id: topOf(s).id, seat: 'ann' };
  assert.ok(validAction(pass) && SEAT_ACTIONS.has('STACK_PASS'));
  const p = run(s, pass);
  assert.deepEqual(wait(p), []);
  assert.deepEqual(wait(run(p, { t: 'STACK_PUSH', items: [item] })), ['ann'], 'the next one');
  const over = run(p, { t: 'STACK_PUSH', items: [{ ...item, owner: 'ann' }] });
  assert.deepEqual(wait(over), [], 'her own');
  assert.deepEqual(wait(run(over, { t: 'STACK_POP', ids: [topOf(over).id] })), ['ann'], 'something else resolved: she may respond again');
});

test('passing for the rest of the turn', () => {
  const s = run(table(['bolt'], ['land']), { t: 'STACK_PUSH', items: [item, item] }), p = run(s, { t: 'STACK_PASS', id: topOf(s).id, seat: 'ann', all: true });
  assert.deepEqual(mustPass(run(p, { t: 'STACK_POP', ids: [topOf(p).id] }), DB, p.stack[0], ['ann']), []);
  assert.equal(run(p, { t: 'PHASE', phase: 'combat' }, { t: 'END_COMBAT', damage: 0 }).seats.ann.passing, undefined);
});

test('what resolves by itself: nothing to choose, and read for sure', () => {
  const s = table([], ['bear', 'bear']), auto = (text, extra = {}) => { const x = { ...item, at: 0, text, ...extra }; return automatic(planLine(s, DB, x), x); };
  for (const t of ['you gain 1 life.', 'each opponent loses 2 life and you gain 2 life.', 'draw a card.', 'destroy all creatures.']) assert.equal(auto(t), true, t);
  for (const t of ['destroy target creature an opponent controls.', 'scry 1.', 'you may draw a card.', 'choose one —\n• Draw a card.\n• You gain 2 life.', 'you win the game.', 'create X 1/1 green Elf creature tokens.'])
    assert.equal(auto(t), false, t);
  assert.equal(auto('scry 1, then draw a card.', { at: 1 }), true, 'the rest, once the choice is made');
  assert.equal(auto('you may draw a card.', { at: 1 }), true, 'a player started it');
});
