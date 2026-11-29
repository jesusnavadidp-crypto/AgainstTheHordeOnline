// The numbers the table shows big: the Horde's life and the count on the big reveal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countSteps, floatTone, lifeChange, revealCount } from '../horde/js/counts.js';
import { card, token, game, run, skipSetup } from './helpers.js';

const zombie = token('Zombie');
const titan = card('Grave Titan', { creature: true });
const ghoul = card('Ghoul', { creature: true });
const bolt = card('Bolt', { spell: true });

test('Horde life follows the library both ways: cards put back count up', () => {
  assert.equal(lifeChange(45, 48, 5, 2), 'gain');          // graveyard → library
  assert.equal(lifeChange(45, 60, 0, 0), 'gain');          // a rematch, or undo
  assert.equal(lifeChange(45, 42, 0, 3), 'hit');           // milled or dealt damage
  assert.equal(lifeChange(45, 44, 0, 0), 'count');         // revealed or drawn
  assert.equal(lifeChange(45, 45, 0, 3), null);            // the library didn't change
  assert.equal(lifeChange(null, 45, 0, 0), null);          // first draw: just show it
});

test('Horde life counts one card at a time, in bigger steps for big changes', () => {
  assert.deepEqual(countSteps(45, 48), { every: 90, by: 1 });
  assert.deepEqual(countSteps(48, 45), { every: 90, by: 1 });
  const big = countSteps(0, 300);
  assert.ok(big.every >= 16 && big.by > 1 && 300 / big.by * big.every <= 1000);
  assert.ok(countSteps(5, 5).by >= 1);                     // never a step of 0
});

// The Horde's turn as turn.js plays it: reveal, the players press Continue, reveal again...
const seeNext = s => run(s, { t: 'REVEAL_OK', n: (s.revealSeen || 0) + 1 });
const label = s => { const r = revealCount(s); return r.kind === 'token' ? 'token' : `${r.kind} ${r.n}/${r.of}`; };

test('the reveal count numbers only the cards from the library: tokens never change it', () => {
  // 3 reveals a turn; the library: token, Titan, token, token, Ghoul, Bolt.
  let s = run(skipSetup(game([zombie, titan, zombie, zombie, ghoul, bolt, titan], { draws: 3 })), { t: 'START_HORDE_TURN' });
  const seen = [];
  for (let i = 0; i < 6; i++) { s = run(s, { t: 'REVEAL' }); seen.push(label(s)); s = seeNext(s); }
  assert.deepEqual(seen, ['token', 'card 1/3', 'token', 'token', 'card 2/3', 'card 3/3']);
});

test('the reveal count: a library that runs out lowers the total, and nothing waiting shows nothing', () => {
  let s = run(skipSetup(game([titan, zombie], { draws: 3 })), { t: 'START_HORDE_TURN' });
  assert.equal(revealCount(s), null);
  s = run(s, { t: 'REVEAL' });
  assert.equal(label(s), 'card 1/2');                       // only a token is left after it
  s = run(seeNext(s), { t: 'REVEAL' });
  assert.equal(label(s), 'token');
});

test('the reveal count after a refresh or in a room: worked out from the state alone', () => {
  // Two cards revealed, the first already seen (REVEAL_OK from any player): the second is card 2 of 3.
  let s = run(skipSetup(game([titan, zombie, ghoul, bolt, titan], { draws: 3 })), { t: 'START_HORDE_TURN' },
    { t: 'REVEAL' }, { t: 'REVEAL_OK', n: 1 }, { t: 'REVEAL' }, { t: 'REVEAL' });
  assert.equal(label(s), 'token');                          // still on the token: the Ghoul waits behind it
  s = seeNext(s);
  assert.equal(label(s), 'card 2/3');
  s = run(seeNext(s), { t: 'REVEAL' });
  assert.equal(label(s), 'card 3/3');
});

test('cards recast from the hand or graveyard are counted on their own, before the reveals', () => {
  let s = skipSetup(game([titan, bolt, ghoul, titan, ghoul], { draws: 2 }));
  s = run(s, { t: 'DRAW', n: 2 }, { t: 'START_HORDE_TURN' }, { t: 'GATHER_CASTS' });
  assert.equal(label(s), 'recast 1/2');
  s = seeNext(s);
  assert.equal(label(s), 'recast 2/2');
  s = run(seeNext(s), { t: 'REVEAL' });
  assert.equal(label(s), 'card 1/2');
});

test('floating numbers: the Horde losing cards or life is damage (red), gaining them is green', () => {
  assert.deepEqual(floatTone(-1, 'signed'), { heal: false, hurt: false });   // a mill: red, but no dark screen
  assert.deepEqual(floatTone(3, 'signed'), { heal: true, hurt: false });     // cards put back into the library
  assert.deepEqual(floatTone(-4, false), { heal: false, hurt: true });       // the Survivors' life
  assert.deepEqual(floatTone(2, false), { heal: true, hurt: false });
  assert.deepEqual(floatTone(1, true), { heal: true, hurt: false });         // poison counters stay green
});
