// Identical cards keep their place on the battlefield when their counters change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyKey, inPlace, stackKey } from '../horde/js/copies.js';
import { chunks } from '../horde/js/stacks.js';
import { game, run, token } from './helpers.js';

const db = { zombie: { type: 'Token Creature — Zombie' }, bat: { type: 'Token Creature — Bat' }, forest: { type: 'Basic Land — Forest' } };

// A lane as view.js builds it: one group per stack key, in order of first appearance, spread to at most `n` piles each.
function lane(s, n = 5, seat = null) {
  const list = (seat ? s.seats[seat].zones : s.zones).battlefield, groups = new Map();
  for (const id of list) {
    const c = s.cards[id], k = stackKey(db, c, seat, s);
    if (!groups.has(k)) groups.set(k, { ids: [], family: familyKey(db, c, seat, s) });
    groups.get(k).ids.push(id);
  }
  return inPlace([...groups.values()].flatMap(g => chunks(g.ids, n).map(ids => ({ ...g, ids }))), list).map(p => p.ids);
}
const tokens = (...names) => names.reduce((s, name) => run(s, { t: 'CREATE', ref: name, name, n: 1, creature: true }), game([token('zombie')]));

test('a counter leaves its card, and the others, where they were', () => {
  const s = tokens('zombie', 'zombie', 'zombie', 'zombie', 'bat'), before = lane(s), ids = before.flat();
  for (const id of ids) {
    assert.deepEqual(lane(run(s, { t: 'COUNTER', ids: [id], d: 1 })), before, '+1/+1 on ' + id);
    assert.deepEqual(lane(run(s, { t: 'COUNTER', ids: [id], d: -1 })), before, '-1/-1 on ' + id);
  }
  assert.deepEqual(lane(run(s, { t: 'COUNTER', ids: [ids[1]], d: 1 }, { t: 'COUNTER', ids: [ids[3]], d: 2 }, { t: 'COUNTER', ids: [ids[1]], d: 1 })), before);
});

test('lands with any other counter stay put too', () => {
  const entries = Array.from({ length: 4 }, () => ({ ref: 'forest', name: 'Forest', section: 'main' }));
  let s = run(game([token('zombie')]), { t: 'SEAT_DECK', seat: 'me', name: 'Me', entries, order: [0, 1, 2, 3], hand: 4 });
  s = run(s, { t: 'MOVE', ids: s.seats.me.zones.hand, to: 'battlefield' });
  const before = lane(s, 5, 'me');
  assert.equal(before.length, 4);
  assert.deepEqual(lane(run(s, { t: 'COUNTER', ids: [before[1][0]], d: 1, kind: 'generic' }), 5, 'me'), before);
});

test('in a bigger stack, the card with the counter stands next to the pile it was in', () => {
  const s = tokens(...Array(8).fill('zombie')), [a, b, c, d, e, f, g, h] = s.zones.battlefield;
  assert.deepEqual(lane(s), [[a, b], [c, d], [e, f], [g], [h]]);
  assert.deepEqual(lane(run(s, { t: 'COUNTER', ids: [c], d: 1 })), [[a, b], [c], [d, e], [f], [g], [h]]);
});

test('anything else still groups as before: kinds together, tapped ones apart', () => {
  const s = tokens('zombie', 'bat', 'zombie', 'bat'), [z1, b1, z2, b2] = s.zones.battlefield;
  assert.deepEqual(lane(s), [[z1], [z2], [b1], [b2]]);
  const t = tokens('zombie', 'zombie', 'zombie'), [x, y, z] = t.zones.battlefield;
  assert.deepEqual(lane(run(t, { t: 'TAP', ids: [y], v: true })), [[x], [z], [y]]);
});

test('sending one of your identical tokens to attack or block doesn\'t move it; tapped ones still go apart', () => {
  const db = { bear: { type: 'Token Creature — Bear' } }, c = { ref: 'bear', token: true, creature: true, counters: 0, tapped: false, attacking: false, owner: 's1' };
  const fam = x => familyKey(db, { ...c, ...x }, 's1');
  assert.equal(fam({ attacking: true }), fam({}));
  assert.equal(fam({ blocking: 4 }), fam({}));
  assert.notEqual(fam({ tapped: true }), fam({}));
  assert.notEqual(stackKey(db, { ...c, attacking: true }, 's1'), stackKey(db, c, 's1'));
});
test('a Horde token blocked by a creature is its own pile, so its blockers are plain to see', () => {
  const db = { zombie: { type: 'Token Creature — Zombie' } }, z = { ref: 'zombie', token: true, counters: 0, tapped: true, attacking: true, blocked: true };
  assert.equal(stackKey(db, { ...z, blockedBy: 3 }, null), null);
  assert.ok(stackKey(db, z, null));
});
