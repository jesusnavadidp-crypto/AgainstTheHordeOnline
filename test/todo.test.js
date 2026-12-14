// The To do list (TRIGGER, TRIGGER_DONE), bonuses until end of turn (PUMP) and tokens made tapped and attacking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce, upgrade, TODO_MAX } from '../horde/js/game.js';
import { refusal, validAction } from '../horde/js/actions.js';
import { bonusParts, kwOn, power, settleBoard } from '../horde/js/rules.js';
import { combatHits } from '../horde/js/combat.js';
import { familyKey, stackKey } from '../horde/js/copies.js';
import { game, run, skipSetup, token } from './helpers.js';

const db = { zombie: { name: 'Zombie', type: 'Token Creature — Zombie', text: '', power: '2', toughness: '2' }, bear: { name: 'Bear', type: 'Creature — Bear', text: '', power: '2', toughness: '2' } };
const item = (extra = {}) => ({ ref: 'zombie', name: 'Zombie', when: 'enters', i: 0, srcs: [1], ...extra });
const two = () => run(game([token('spare')]), { t: 'CREATE', ref: 'zombie', name: 'Zombie', n: 2, creature: true });
// The Horde attacks with everything it has.
const attack = s => { const h = run(skipSetup(s), { t: 'START_HORDE_TURN' }); return run(h, { t: 'PHASE', phase: 'main' }, { t: 'BEGIN_COMBAT', ids: h.zones.battlefield }); };

test('the same trigger counts up on its line; different ones get their own, with an id', () => {
  const s = run(two(), { t: 'TRIGGER', items: [item(), item({ when: 'dies' })] }, { t: 'TRIGGER', items: [item({ srcs: [2], of: [7] })] }, { t: 'TRIGGER', items: [item({ owner: 'me' })] });
  assert.deepEqual(s.todo.map(x => [x.id, x.when, x.owner, x.srcs]), [[1, 'enters', undefined, [1, 2]], [2, 'dies', undefined, [1]], [3, 'enters', 'me', [1]]]);
  assert.deepEqual(s.todo[0].of, [7]);
  assert.deepEqual(run(s, { t: 'TRIGGER_DONE', ids: [1, 3] }).todo.map(x => x.id), [2]);
});

test('the list is capped, the oldest lines go first', () => {
  const items = Array.from({ length: 40 }, (_, i) => item({ i }));
  const s = run(two(), { t: 'TRIGGER', items }, { t: 'TRIGGER', items: items.map(x => ({ ...x, when: 'dies' })) });
  assert.equal(s.todo.length, TODO_MAX);
  assert.equal(s.todo.at(-1).when, 'dies');
  assert.equal(s.todo[0].i, 20);
});

test('a turn ending clears what still waits, and bonuses until end of turn', () => {
  const busy = s => run(s, { t: 'TRIGGER', items: [item()] }, { t: 'PUMP', ids: s.zones.battlefield, dp: 2, dt: 2 });
  const clean = s => { assert.deepEqual(s.todo, []); assert.ok(Object.values(s.cards).every(c => !c.eot)); };
  clean(run(busy(two()), { t: 'END_SURVIVOR_TURN', setupLeft: 3 }));
  clean(run(busy(skipSetup(two())), { t: 'START_HORDE_TURN' }));
  clean(run(busy(attack(two())), { t: 'END_COMBAT', damage: 0 }));
});

test('old saved games have an empty list', () => {
  const s = two(); delete s.todo; delete s.nextTodo; delete s.areas;
  assert.deepEqual(upgrade(s).todo, []);
  assert.equal(run(s, { t: 'TRIGGER', items: [item()] }).todo[0].id, 1);
});

test('PUMP counts in power, combat, the preview and keywords, adds up, and ends off the battlefield', () => {
  let s = attack(two());
  const [a, b] = s.zones.battlefield;
  assert.equal(combatHits(s, db).damage, 4);
  s = run(s, { t: 'PUMP', ids: [a], dp: 2, dt: 1, kw: ['trample'] }, { t: 'PUMP', ids: [a], dp: 1, dt: 0, kw: ['infect', 'vigilance', 'trample'] });
  assert.deepEqual(s.cards[a].eot, { p: 3, t: 1, kw: ['infect', 'trample', 'vigilance'] });
  assert.deepEqual([power(s, db, s.cards[a]).p, power(s, db, s.cards[a]).t, power(s, db, s.cards[b]).p], [5, 3, 2]);
  assert.deepEqual([combatHits(s, db).damage, combatHits(s, db).poison], [2, 5]);
  assert.ok(kwOn(s, db, s.cards[a], 'vigilance') && !kwOn(s, db, s.cards[b], 'vigilance'));
  assert.deepEqual(bonusParts(s, db, s.cards[a]), [{ p: 3, t: 1, label: 'until end of turn' }]);
  assert.match(s.log.at(-1).msg, /^Zombie: \+1\/\+0, infect, vigilance, trample until end of turn\.$/);
  assert.equal(run(s, { t: 'PUMP', ids: [b], dp: 1, dt: 1 }, { t: 'PUMP', ids: [b], dp: -1, dt: -1 }).cards[b].eot, undefined);
});

test('-2/-2 until end of turn kills a 2/2, and the turn ending kills nobody', () => {
  const s = attack(two()), [a] = s.zones.battlefield;
  const t = reduce(s, { t: 'PUMP', ids: [a], dp: -2, dt: -2 });
  assert.deepEqual(settleBoard(s, t, db).die, [a]);
  const u = reduce(s, { t: 'PUMP', ids: [a], dp: 2, dt: 2 });
  assert.deepEqual(settleBoard(u, reduce(u, { t: 'END_COMBAT', damage: 0 }), db).die, []);
});

test('a pumped token stacks apart but keeps its place', () => {
  const s = two(), [a, b] = s.zones.battlefield, t = run(s, { t: 'PUMP', ids: [a], dp: 1, dt: 1 });
  assert.notEqual(stackKey(db, t.cards[a], null, t), stackKey(db, t.cards[b], null, t));
  assert.equal(familyKey(db, t.cards[a], null, t), familyKey(db, t.cards[b], null, t));
});

test('tokens made tapped and attacking join the Horde\'s combat; outside it, or for a Survivor, they only tap', () => {
  const make = { t: 'CREATE', ref: 'zombie', name: 'Zombie', n: 1, creature: true, tapped: true, attacking: true };
  const last = s => Object.values(s.cards).at(-1);
  assert.deepEqual([last(run(attack(two()), make)).attacking, last(run(attack(two()), make)).tapped], [true, true]);
  assert.deepEqual([last(run(two(), make)).attacking, last(run(two(), make)).tapped], [false, true]);
  const mine = run(attack(run(two(), { t: 'SEAT', seat: 'me', name: 'Me' })), { ...make, owner: 'me' });
  assert.equal(last(mine).attacking, false);
});

test('the room server lets good ones through, stops bad ones, and guards a player\'s own lines', () => {
  const ok = [{ t: 'TRIGGER', items: [item(), item({ owner: 'a1-b2', flipped: true, of: [3] })] }, { t: 'TRIGGER_DONE', ids: [1] },
    { t: 'PUMP', ids: [1], dp: 2, dt: -2, kw: ['first strike'] }, { t: 'PUMP', ids: [1], dp: 0, dt: 0 },
    { t: 'CREATE', ref: 'x', name: 'X', n: 2, creature: true, tapped: true, attacking: true }];
  for (const a of ok) assert.ok(validAction(a), JSON.stringify(a));
  const bad = [{ t: 'TRIGGER' }, { t: 'TRIGGER', items: [] }, { t: 'TRIGGER', items: Array(61).fill(item()) }, { t: 'TRIGGER', items: [item({ when: 'never' })] },
    { t: 'TRIGGER', items: [item({ srcs: [] })] }, { t: 'TRIGGER', items: [item({ srcs: ['1'] })] }, { t: 'TRIGGER', items: [item({ i: -1 })] }, { t: 'TRIGGER', items: [item({ extra: 1 })] },
    { t: 'TRIGGER', items: [item({ owner: '__proto__' })] }, { t: 'TRIGGER_DONE' }, { t: 'PUMP', dp: 1 }, { t: 'PUMP', ids: [1], dp: 1.5 },
    { t: 'PUMP', ids: [1], kw: ['shroudish'] }, { t: 'PUMP', ids: [1], kw: 'trample' }, { t: 'CREATE', ref: 'x', name: 'X', n: 1, attacking: 1 }];
  for (const a of bad) assert.ok(!validAction(a), JSON.stringify(a));
  const s = run(two(), { t: 'TRIGGER', items: [item(), item({ owner: 'me' })] });
  assert.equal(refusal(s, { t: 'TRIGGER_DONE', ids: [1] }, 'bob'), null);
  assert.equal(refusal(s, { t: 'TRIGGER_DONE', ids: [2] }, 'me'), null);
  assert.match(refusal(s, { t: 'TRIGGER_DONE', ids: [1, 2] }, 'bob'), /another player/);
});
