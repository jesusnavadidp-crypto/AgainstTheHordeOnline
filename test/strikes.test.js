// Planning the Horde's strikes hit by hit (horde/js/strikes.js): grouping, totals and timing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitStrikes, groupStrikes, HIT_AT, splitHit, strikePlan, volleyOrder } from '../horde/js/strikes.js';

const strikes = [{ id: 'a', damage: 3, poison: 0 }, { id: 'g1', damage: 1, poison: 0 }, { id: 'g2', damage: 1, poison: 0 }, { id: 'r', damage: 0, poison: 2 }];

test('one hit per card on screen; a stack of identical tokens is one hit ×N', () => {
  assert.deepEqual(groupStrikes(strikes, [['r'], ['g1', 'g2', 'g3'], ['a'], ['blocked']]), [
    { ids: ['r'], n: 1, damage: 0, poison: 2 },
    { ids: ['g1', 'g2'], n: 2, damage: 2, poison: 0 },                // g3 was blocked: not in the hit
    { ids: ['a'], n: 1, damage: 3, poison: 0 }]);
});

test('strikes from cards not on screen still land, last', () => {
  assert.deepEqual(groupStrikes(strikes, [['a']]).map(h => h.ids), [['a'], ['g1'], ['g2'], ['r']]);
});

test('hits always add up to the END_COMBAT totals', () => {
  const hits = groupStrikes(strikes, []);
  assert.equal(fitStrikes(hits, 5, 2), hits);
  assert.deepEqual(fitStrikes(hits, 7, 2), [{ ids: ['a', 'g1', 'g2', 'r'], n: 4, damage: 7, poison: 2 }]);
  assert.deepEqual(fitStrikes(hits, 0, 0), []);
  assert.deepEqual(fitStrikes([], 4, 0), [{ ids: [], n: 0, damage: 4, poison: 0 }]);
});

test('the first hits land one by one, later ones speed up, and the volley stays short', () => {
  assert.deepEqual(strikePlan(0), []);
  assert.deepEqual(strikePlan(1), [{ at: 0, dur: 640 }]);
  for (const n of [2, 3, 5, 12, 40, 200]) {
    const p = strikePlan(n), end = p.at(-1).at + p.at(-1).dur;
    assert.equal(p.length, n);
    assert.ok(end <= 3201, `${n} hits end at ${end}`);
    const gaps = p.slice(1).map((x, i) => x.at - p[i].at);
    assert.ok(gaps.every((g, i) => g > 0 && (i === 0 || g <= gaps[i - 1] + 1)), `gaps shrink: ${gaps}`);
  }
  const three = strikePlan(3);                                          // room to read each one
  assert.ok(three[1].at - three[0].at >= 500 && three[0].dur * HIT_AT < three[1].at);
});

test('the volley follows the attackers on screen: a blocked one strikes each blocker, then what tramples through', () => {
  const hits = [{ ids: [1], n: 1, damage: 2, poison: 0 }, { ids: [3], n: 1, damage: 1, poison: 0 }];
  const order = volleyOrder(hits, [{ id: 3, by: [{ id: 8, dealt: 2, taken: 1 }, { id: 9, dealt: 3, taken: 0 }] }], [[1], [2], [3]]);
  assert.deepEqual(order.map(h => h.on ?? `life ${h.damage}`), ['life 2', 8, 9, 'life 1']);
  assert.deepEqual(order[1], { ids: [3], on: 8, dealt: 2, taken: 1 });
});

test('a hit on the Horde takes its Horde life first, the rest from its library', () => {
  assert.deepEqual(splitHit(5, 3), { life: 3, cards: 2 });
  assert.deepEqual(splitHit(2, 3), { life: 2, cards: 0 });
  assert.deepEqual(splitHit(4, 0), { life: 0, cards: 4 });
});
