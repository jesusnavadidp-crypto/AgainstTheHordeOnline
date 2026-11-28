// Card rules and combat (horde/js/rules.js), with a fake Scryfall `db`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combatHits, keywords, power, face, autoLane, hasKw, isWalker } from '../horde/js/rules.js';
import { card, game, run, skipSetup, castTop } from './helpers.js';

const cr = (p, t, text = '') => ({ type: 'Creature — Zombie', power: String(p), toughness: String(t), text });
const db = {
  zombie: cr(2, 2), titan: cr(6, 6), striker: cr(2, 2, 'Double strike'), first: cr(2, 2, 'First strike'),
  rat: cr(1, 1, 'Infect'), viper: cr(1, 1, 'Deathtouch'), toxic: cr(2, 2, 'Toxic 2'), wurm: cr(5, 5, 'Trample'),
  wither: cr(3, 3, 'Wither'), golem: cr(3, 3, 'Flying, deathtouch, trample'),
  wall: cr(0, 4), bear: cr(2, 2), elf: cr(1, 1), giant: cr(5, 5), stone: cr(1, 1, 'Indestructible'),
  wolf: { type: 'Creature — Wolf', power: '2', toughness: '2', text: '',
    back: { name: 'Werewolf', type: 'Creature — Werewolf', power: '4', toughness: '4', text: 'Trample' }, name: 'Wolf // Werewolf' },
  forest: { type: 'Basic Land — Forest' }, sword: { type: 'Artifact — Equipment' }, jace: { type: 'Legendary Planeswalker — Jace' },
};

// The Horde attacks with `attackers` (refs); the Survivor 's1' has `blockers` (refs) in play.
// blocks: [[attackerIndex, blockerIndex]]. Returns { s, a: attacker ids, b: blocker ids }.
function fight(attackers, blockers = [], blocks = []) {
  let s = game(attackers.map(r => card(r, { ref: r, creature: true })));
  s = run(skipSetup(s), { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'START_HORDE_TURN' });
  s = castTop(s, attackers.length);
  const a = [...s.zones.battlefield];
  s = run(s, ...blockers.map(ref => ({ t: 'CREATE', owner: 's1', ref, name: ref, n: 1, creature: true })));
  const b = [...s.seats.s1.zones.battlefield];
  s = run(s, { t: 'BEGIN_COMBAT', ids: a }, ...blocks.map(([i, j]) => ({ t: 'BLOCK', ids: [a[i]], v: true, by: b[j] })));
  return { s, a, b };
}

test('unblocked attackers hit the Survivors', () => {
  const { s } = fight(['zombie', 'titan']);
  assert.deepEqual(combatHits(s, db), { damage: 8, poison: 0, kill: [], counters: [] });
});

test('double strike deals its damage twice', () => {
  assert.equal(combatHits(fight(['striker']).s, db).damage, 4);
});

test('infect gives poison instead of damage; toxic gives both', () => {
  assert.deepEqual(combatHits(fight(['rat']).s, db), { damage: 0, poison: 1, kill: [], counters: [] });
  assert.deepEqual(combatHits(fight(['toxic']).s, db), { damage: 2, poison: 2, kill: [], counters: [] });
});

test('a blocked attacker deals no damage to the Survivors; creatures with lethal damage die', () => {
  const { s, a, b } = fight(['zombie'], ['elf'], [[0, 0]]);
  assert.deepEqual(combatHits(s, db), { damage: 0, poison: 0, kill: [b[0]], counters: [] });
  const trade = fight(['zombie'], ['bear'], [[0, 0]]);
  assert.deepEqual(combatHits(trade.s, db).kill.sort(), [trade.a[0], trade.b[0]].sort());
  assert.ok(a.length === 1);
});

test('first strike kills the blocker before it can hit back', () => {
  const { s, b } = fight(['first'], ['bear'], [[0, 0]]);
  assert.deepEqual(combatHits(s, db).kill, [b[0]]);
});

test('deathtouch kills any blocker, and the blocker still hits back', () => {
  const { s, a, b } = fight(['viper'], ['giant'], [[0, 0]]);
  assert.deepEqual(combatHits(s, db).kill.sort(), [a[0], b[0]].sort());
});

test('indestructible survives damage and deathtouch', () => {
  const { s, a } = fight(['viper'], ['stone'], [[0, 0]]);
  assert.deepEqual(combatHits(s, db).kill, [a[0]]);
});

test('trample: damage beyond lethal goes through; with deathtouch, 1 is lethal', () => {
  assert.equal(combatHits(fight(['wurm'], ['bear'], [[0, 0]]).s, db).damage, 3);
  assert.equal(combatHits(fight(['golem'], ['wall'], [[0, 0]]).s, db).damage, 2);
});

test('a transformed card fights with its back face keywords', () => {
  let { s, a } = fight(['wolf'], ['bear'], [[0, 0]]);
  s = run(s, { t: 'FLIP', ids: [a[0]] });                            // a 4/4 trampler blocked by a 2/2
  assert.equal(combatHits(s, db).damage, 2);
});

test('wither leaves -1/-1 counters instead of damage', () => {
  const { s, b } = fight(['wither'], ['wall'], [[0, 0]]);
  const r = combatHits(s, db);
  assert.deepEqual(r.counters, [[b[0], -3]]);
  assert.deepEqual(r.kill, []);
});

test('the Horde bonus (+X/+X) applies to Horde attackers only', () => {
  let { s, b } = fight(['zombie'], ['bear'], [[0, 0]]);
  s = run(s, { t: 'ANTHEM', d: 1 });
  assert.deepEqual(combatHits(s, db).kill, [b[0]]);                  // a 3/3 beats a 2/2
  assert.equal(combatHits(run(fight(['zombie']).s, { t: 'ANTHEM', d: 2 }), db).damage, 4);
});

test('an attacker whose blocker has left play deals no damage', () => {
  let { s, b } = fight(['titan'], ['bear'], [[0, 0]]);
  s = run(s, { t: 'MOVE', ids: [b[0]], to: 'graveyard' });
  assert.deepEqual(combatHits(s, db), { damage: 0, poison: 0, kill: [], counters: [] });
});

test('keywords are read from the keyword line only', () => {
  assert.ok(keywords(db, { ref: 'golem' }).deathtouch);
  assert.ok(!keywords({ x: cr(1, 1, 'Whenever a creature with deathtouch dies, draw a card.') }, { ref: 'x' }).deathtouch);
  assert.equal(keywords(db, { ref: 'toxic' }).toxic, 2);
});

test('double-faced cards: the front face, or the back once transformed', () => {
  assert.equal(face(db, { ref: 'wolf' }).name, 'Wolf');
  assert.equal(face(db, { ref: 'wolf', flipped: true }).name, 'Werewolf');
  assert.ok(hasKw(db, { ref: 'wolf', flipped: true }, 'trample'));
  assert.ok(!hasKw(db, { ref: 'wolf' }, 'trample'));
  const s = game([]);
  assert.equal(power(s, db, { ref: 'wolf', flipped: true, counters: 1 }).p, 5);
});

test('power counts counters, and the Horde bonus on Horde cards only', () => {
  const s = { anthem: 2 };
  assert.deepEqual(power(s, db, { ref: 'bear', counters: 1 }), { p: 5, t: 5, raw: true });
  assert.deepEqual(power(s, db, { ref: 'bear', counters: 1, owner: 's1' }), { p: 3, t: 3, raw: true });
  assert.equal(power(s, db, { ref: 'forest', counters: 0, owner: 's1' }).raw, false);
});

test('automatic lanes: creatures, lands, everything else', () => {
  assert.equal(autoLane(db, { ref: 'bear' }), 'cre');
  assert.equal(autoLane(db, { ref: 'forest' }), 'land');
  assert.equal(autoLane(db, { ref: 'sword' }), 'oth');
  assert.equal(autoLane({}, { ref: 'unknown', creature: true }), 'cre');
  assert.ok(isWalker(db, { ref: 'jace' }));
});
