// The maximum hand size at the end of the Survivors' turn (cardtext.js handLimits, rules.js maxHand and handsOver).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handLimits } from '../horde/js/cardtext.js';
import { handsOver, maxHand } from '../horde/js/rules.js';
import { refusal, validAction } from '../horde/js/actions.js';
import { card, game, run } from './helpers.js';

const db = {
  tower: { type: 'Land', text: 'You have no maximum hand size.\n{T}: Add {C}.' },
  anvil: { type: 'Artifact', text: 'Players have no maximum hand size.' },
  miser: { type: 'Creature — Rat Shaman', text: "Each opponent's maximum hand size is reduced by one." },
  profusion: { type: 'Enchantment', text: 'Your maximum hand size is two.' },
  wrenn: { type: 'Legendary Planeswalker — Wrenn', text: '−8: You get an emblem with "You have no maximum hand size."' },
};
// Two Survivors, `n` cards in the first one's hand.
function table(n) {
  let s = game([card('Miser', { creature: true })]);
  for (const id of ['s1', 's2']) s = run(s, { t: 'SEAT_DECK', seat: id, name: id, deckName: 'D', order: Array.from({ length: 20 }, (_, i) => i),
    entries: Array.from({ length: 20 }, () => ({ ref: 'x', name: 'X', section: 'main' })), hand: id === 's1' ? n : 7 });
  return s;
}
const give = (s, ref, owner) => run(s, { t: 'CREATE', ref, name: ref, n: 1, ...(owner && { owner }) });

test('reading hand limits', () => {
  assert.deepEqual(handLimits(db.tower.text), [{ who: 'you', none: true }]);
  assert.deepEqual(handLimits(db.miser.text), [{ who: 'opp', by: -1 }]);
  assert.deepEqual(handLimits(db.profusion.text), [{ who: 'you', set: 2 }]);
  assert.deepEqual(handLimits('Your maximum hand size is equal to your life total.'), [{ who: 'you', none: true }]);
  assert.deepEqual(handLimits(db.wrenn.text), [], 'an emblem it only might give');
});

test('seven cards, unless a card in play says otherwise', () => {
  const s = table(9);
  assert.deepEqual(handsOver(s, db), [{ seat: 's1', n: 2 }]);
  assert.equal(maxHand(give(s, 'tower', 's1'), db, 's1'), Infinity);
  assert.equal(maxHand(give(s, 'tower', 's2'), db, 's1'), 7, 'only its own player');
  assert.equal(maxHand(give(s, 'anvil', 's2'), db, 's1'), Infinity);
  assert.equal(maxHand(give(s, 'miser'), db, 's1'), 6, 'the Horde\'s');
  assert.equal(maxHand(give(s, 'miser', 's2'), db, 's1'), 7, 'Survivors are not opponents');
  assert.equal(maxHand(give(give(s, 'profusion', 's1'), 'miser'), db, 's1'), 1);
});

test('a player can say they have no limit (an emblem), and take it back; only for their own seat', () => {
  let s = run(table(9), { t: 'HAND_LIMIT', seat: 's1', on: true });
  assert.deepEqual(handsOver(s, db), []);
  s = run(s, { t: 'HAND_LIMIT', seat: 's1', on: false });
  assert.equal(maxHand(s, db, 's1'), 7);
  assert.ok(validAction({ t: 'HAND_LIMIT', seat: 's1', on: true }));
  assert.ok(!validAction({ t: 'HAND_LIMIT', seat: 's1' }));
  assert.equal(refusal(s, { t: 'MOVE' }, 's2'), null);
});
