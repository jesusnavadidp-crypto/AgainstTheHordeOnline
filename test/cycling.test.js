// Cycling: what it costs now, what it does and sets off. Real card texts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validAction } from '../horde/js/actions.js';
import { cyclings, readCycling } from '../horde/js/cycling.js';
import { readEffects } from '../horde/js/effects.js';
import { responses } from '../horde/js/respond.js';
import { readTriggers } from '../horde/js/triggers.js';
import { card, game, idsOf, run, skipSetup } from './helpers.js';
import { act, down, resolveAll } from './table.js';

const cre = (name, text) => ({ name, type: 'Creature — Human', text, power: '2', toughness: '3', cmc: 3 });
const DB = {
  x: { name: 'X', type: 'Creature', text: '' }, land: { name: 'Plains', type: 'Basic Land — Plains', text: '' },
  vengeance: { name: "Akroma's Vengeance", type: 'Sorcery', cmc: 6, text: 'Destroy all artifacts, creatures, and enchantments.\nCycling {3} ({3}, Discard this card: Draw a card.)' },
  cat: { name: 'Dinosaur Cat', type: 'Token Creature — Dinosaur Cat', text: '', power: '2', toughness: '2', colors: ['R', 'W'] },
  gavi: { parts: ['cat'], ...cre('Gavi, Nest Warden', 'You may pay {0} rather than pay the cycling cost of the first card you cycle each turn.\nWhenever you draw your second card each turn, create a 2/2 red and white Dinosaur Cat creature token.') },
  stinger: cre('Drannith Stinger', 'Whenever you cycle another card, this creature deals 1 damage to each opponent.\nCycling {1} ({1}, Discard this card: Draw a card.)'),
  rescuer: cre('Valiant Rescuer', 'Whenever you cycle another card for the first time each turn, create a 1/1 white Human Soldier creature token.\nCycling {2} ({2}, Discard this card: Draw a card.)'),
  curator: cre('Curator of Mysteries', 'Flying\nWhenever you cycle or discard another card, scry 1.\nCycling {U} ({U}, Discard this card: Draw a card.)'),
  shark: { name: 'Shark Typhoon', type: 'Enchantment', text: "Whenever you cast a noncreature spell, create an X/X blue Shark creature token with flying, where X is that spell's mana value.\nCycling {X}{1}{U} ({X}{1}{U}, Discard this card: Draw a card.)\nWhen you cycle this card, create an X/X blue Shark creature token with flying." },
  decree: { name: 'Decree of Justice', type: 'Sorcery', text: 'Create X 4/4 white Angel creature tokens with flying.\nCycling {2}{W} ({2}{W}, Discard this card: Draw a card.)\nWhen you cycle this card, you may pay {X}. If you do, create X 1/1 white Soldier creature tokens.' },
  wraith: cre('Street Wraith', "Swampwalk (This creature can't be blocked as long as defending player controls a Swamp.)\nCycling—Pay 2 life. (Pay 2 life, Discard this card: Draw a card.)"),
  fluctuator: { name: 'Fluctuator', type: 'Artifact', text: 'Cycling abilities you activate cost {2} less to activate.' },
  perspectives: { name: 'New Perspectives', type: 'Enchantment', text: 'When this enchantment enters, draw three cards.\nAs long as you have seven or more cards in hand, you may pay {0} rather than pay cycling costs.' },
};
// Ann's hand is `hand`, over a library of Plains; `board` is on her battlefield.
function table(hand, board = []) {
  const refs = [...hand, ...Array(12).fill('land')], s0 = skipSetup(game(Array.from({ length: 8 }, () => card('X'))));
  const s = run(s0, { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', hand: hand.length, order: refs.map((_, i) => i), entries: refs.map(ref => ({ ref, name: DB[ref].name, section: 'main' })) });
  return board.reduce((t, ref) => run(t, { t: 'CREATE', ref, name: DB[ref].name, n: 1, creature: /Creature/.test(DB[ref].type), owner: 's1' }), s);
}
const inHand = (s, ref) => s.seats.s1.zones.hand.map(id => s.cards[id]).find(c => c.ref === ref);
const price = (s, ref) => cyclings(s, DB, 's1', inHand(s, ref)).map(x => [x.cost, x.by]);
// As activate.js does it.
function cycle(s, ref) {
  const c = inHand(s, ref), x = cyclings(s, DB, 's1', c)[0];
  s = act(s, DB, { t: 'STACK_PUSH', items: [{ ref, name: c.name, when: 'activated', i: 0, text: x.effect, owner: 's1', srcs: [c.id] }] });
  s = act(s, DB, { t: 'MOVE', ids: [c.id], to: 'graveyard', cycle: true });
  return x.life ? act(s, DB, { t: 'LIFE', d: -x.life, seat: 's1' }) : s;
}

test('reading cycling and its kinds', () => {
  assert.deepEqual(readCycling(DB.vengeance.text), [{ name: 'Cycling', cost: '{3}', effect: 'Draw a card.' }]);
  assert.deepEqual(readCycling('Basic landcycling {1} ({1}, Discard this card: …)').map(x => [x.name, x.effect]), [['Basic landcycling', 'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.']]);
  assert.deepEqual(readCycling('Forestcycling {2}, plainscycling {2} ({2}, Discard…)').map(x => x.name), ['Forestcycling', 'Plainscycling']);
  assert.equal(readCycling('Plainscycling {2}')[0].effect, 'Search your library for a Plains card, reveal it, put it into your hand, then shuffle.');
  assert.deepEqual(readCycling(DB.fluctuator.text), [], 'a card about cycling doesn\'t have it');
  assert.equal(readTriggers(DB.vengeance.text, 'Sorcery', '').length, 1);
});

test('cycling a board wipe draws a card and destroys nothing', () => {
  let s = table(['vengeance'], ['stinger']);
  const board = s.seats.s1.zones.battlefield.length;
  s = resolveAll(cycle(s, 'vengeance'), DB).s;
  assert.equal(s.seats.s1.zones.battlefield.length, board);
  assert.deepEqual([s.seats.s1.zones.hand.length, s.seats.s1.zones.graveyard.length, s.seats.s1.cycled], [1, 1, 1]);
  assert.ok(validAction({ t: 'MOVE', ids: [1], to: 'graveyard', cycle: true }) && !validAction({ t: 'MOVE', ids: [1], to: 'exile', cycle: true }));
});

test('Gavi: the first card each turn is free, and the second draw makes a Dinosaur Cat', () => {
  let s = table(['vengeance', 'wraith', 'stinger'], ['gavi']);
  assert.deepEqual(price(s, 'vengeance'), [['free', 'Gavi, Nest Warden']]);
  s = resolveAll(cycle(s, 'vengeance'), DB).s;
  assert.deepEqual(price(s, 'stinger'), [['1 mana', null]], 'only the first');
  const life = s.life, again = cycle(s, 'wraith');
  assert.equal(again.life, life - 2, 'the second is paid for');
  assert.equal(s.seats.s1.drew, 1);
  assert.equal(idsOf(s, 'Dinosaur Cat').length, 0);
  const done = resolveAll(again, DB).s;
  assert.deepEqual([done.seats.s1.drew, idsOf(done, 'Dinosaur Cat').length], [2, 1]);
  const later = run(again, { t: 'END_SURVIVOR_TURN' }, { t: 'START_HORDE_TURN' });
  assert.equal(later.seats.s1.cycled, undefined, 'a new turn');
});

test('other cards that change the cost', () => {
  assert.deepEqual(price(table(['vengeance', 'stinger'], ['fluctuator']), 'vengeance'), [['1 mana', null]]);
  assert.deepEqual(price(table(['stinger'], ['fluctuator']), 'stinger'), [['free', null]]);
  assert.deepEqual(price(table(['vengeance'], ['perspectives']), 'vengeance'), [['3 mana', null]]);
  assert.deepEqual(price(table(['vengeance', ...Array(6).fill('land')], ['perspectives']), 'vengeance'), [['free', 'New Perspectives']]);
  assert.deepEqual(price(table(['wraith']), 'wraith'), [['2 life', null]]);
});

test('"whenever you cycle", "for the first time each turn", "cycle or discard", and "when you cycle this card"', () => {
  const s = table(['vengeance', 'shark', 'decree', 'land'], ['stinger', 'rescuer', 'curator', 'shark']);
  const one = cycle(s, 'vengeance');
  assert.deepEqual(down(one).sort(), ["Akroma's Vengeance", 'Curator of Mysteries', 'Drannith Stinger', 'Valiant Rescuer'], 'the Typhoon in play says nothing');
  assert.equal(one.stack[0].name, "Akroma's Vengeance", 'the draw resolves last');
  const two = cycle({ ...one, stack: [] }, 'shark');
  assert.deepEqual(down(two).sort(), ['Curator of Mysteries', 'Drannith Stinger', 'Shark Typhoon', 'Shark Typhoon'], 'its own trigger, and no Rescuer: not the first');
  const three = cycle({ ...two, stack: [] }, 'decree');
  assert.equal(down(three).filter(n => n === 'Decree of Justice').length, 2);
  const thrown = act(s, DB, { t: 'MOVE', ids: [inHand(s, 'land').id], to: 'graveyard' });
  assert.deepEqual(down(thrown), ['Curator of Mysteries'], 'discarded, not cycled');
});

test('a player who can pay for cycling may respond with it', () => {
  const s = table(['vengeance'], ['land', 'land']);
  assert.deepEqual(responses(s, DB, 's1'), []);
  assert.deepEqual(responses(table(['vengeance'], ['land', 'land', 'land']), DB, 's1'), ["Akroma's Vengeance (cycle)"]);
  assert.deepEqual(responses(table(['vengeance'], ['gavi']), DB, 's1'), ["Akroma's Vengeance (cycle)"], 'free with Gavi');
  assert.equal(readEffects('Draw a card.').steps.length, 1);
  assert.equal(idsOf(s, 'Plains').length > 0, true);
});
