// The numbers the table shows big: the Horde's life and the count on the big reveal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countSteps, lifeChange } from '../horde/js/counts.js';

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
