// Card rules and combat (horde/js/rules.js), with a fake Scryfall `db`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { power, face, autoLane, hasKw, isWalker, kwOn, vigilant, defender, hordeAttackers, attackTaps, allAttackers, survivorCanAttack, isFaceDown, canTurnOver, CARD_BACK, sideKw, kwState, peekFace, entryCounters, settleBoard } from '../horde/js/rules.js';
import { combatClashes, combatHits, combatStrikes, survivorStrikes, keywords } from '../horde/js/combat.js';
import { card, game, run, skipSetup, castTop, zoneOf } from './helpers.js';

const cr = (p, t, text = '') => ({ type: 'Creature — Zombie', power: String(p), toughness: String(t), text });
const db = {
  zombie: cr(2, 2), titan: cr(6, 6), striker: cr(2, 2, 'Double strike'), first: cr(2, 2, 'First strike'),
  rat: cr(1, 1, 'Infect'), viper: cr(1, 1, 'Deathtouch'), toxic: cr(2, 2, 'Toxic 2'), wurm: cr(5, 5, 'Trample'),
  wither: cr(3, 3, 'Wither'), golem: cr(3, 3, 'Flying, deathtouch, trample'),
  wall: cr(0, 4), bear: cr(2, 2), elf: cr(1, 1), giant: cr(5, 5), stone: cr(1, 1, 'Indestructible'),
  wolf: { type: 'Creature — Wolf', power: '2', toughness: '2', text: '',
    back: { name: 'Werewolf', type: 'Creature — Werewolf', power: '4', toughness: '4', text: 'Trample' }, name: 'Wolf // Werewolf' },
  angel: cr(4, 4, 'Flying, vigilance'), barrier: cr(0, 5, 'Defender'),
  scout: { type: 'Creature — Human', power: '1', toughness: '1', text: '',
    back: { name: 'Sentry', type: 'Creature — Human', power: '1', toughness: '3', text: 'Defender, vigilance' }, name: 'Scout // Sentry' },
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

test('combat strikes: what each attacker deals, in order, adding up to the totals', () => {
  const { s, a } = fight(['zombie', 'rat', 'toxic', 'titan', 'elf'], ['bear'], [[3, 0]]);
  assert.deepEqual(combatStrikes(s, db), [
    { id: a[0], damage: 2, poison: 0 }, { id: a[1], damage: 0, poison: 1 }, { id: a[2], damage: 2, poison: 2 }, { id: a[4], damage: 1, poison: 0 }]);
  const t = fight(['wurm', 'zombie'], ['bear'], [[0, 0]]);           // trample goes through a block
  assert.deepEqual(combatStrikes(t.s, db), [{ id: t.a[0], damage: 3, poison: 0 }, { id: t.a[1], damage: 2, poison: 0 }]);
  for (const f of [fight(['zombie', 'rat', 'toxic']), t]) {
    const all = combatStrikes(f.s, db), hits = combatHits(f.s, db);
    assert.equal(all.reduce((n, x) => n + x.damage, 0), hits.damage);
    assert.equal(all.reduce((n, x) => n + x.poison, 0), hits.poison);
  }
  assert.deepEqual(combatStrikes(fight(['wall']).s, db), []);         // 0 power: no hit
});

test('keywords are read from the keyword line only', () => {
  assert.ok(keywords(game([]), db, { ref: 'golem' }).deathtouch);
  assert.ok(!keywords(game([]), { x: cr(1, 1, 'Whenever a creature with deathtouch dies, draw a card.') }, { ref: 'x' }).deathtouch);
  assert.equal(keywords(game([]), db, { ref: 'toxic' }).toxic, 2);
});

test('double-faced cards: the front face, or the back once transformed', () => {
  assert.equal(face(db, { ref: 'wolf' }).name, 'Wolf');
  assert.equal(face(db, { ref: 'wolf', flipped: true }).name, 'Werewolf');
  assert.ok(hasKw(db, { ref: 'wolf', flipped: true }, 'trample'));
  assert.ok(!hasKw(db, { ref: 'wolf' }, 'trample'));
  const s = game([]);
  assert.equal(power(s, db, { ref: 'wolf', flipped: true, counters: 1 }).p, 5);
});

test('a face-down card (not double-faced) is a nameless 2/2 with no text or abilities, showing the card back', () => {
  const c = { ref: 'angel', flipped: true, counters: 0 };              // a 4/4 with flying and vigilance, face down
  const f = face(db, c);
  assert.equal(f.name, '');
  assert.equal(f.text, '');
  assert.equal(f.type, '');
  assert.equal(f.img, CARD_BACK);
  assert.ok(isFaceDown(db, c));
  assert.ok(!isFaceDown(db, { ref: 'wolf', flipped: true }), 'a transformed double-faced card is face up');
  assert.ok(!hasKw(db, c, 'vigilance'));
  assert.ok(!vigilant(game([]), db, c));
  assert.deepEqual(keywords(game([]), db, { ref: 'golem', flipped: true }), keywords(game([]), db, { ref: 'zombie' }));
  assert.deepEqual(power(game([]), db, { ...c, counters: 1 }), { p: 3, t: 3, raw: true });
  assert.equal(autoLane(db, { ref: 'forest', flipped: true }), 'cre');
  assert.ok(!isWalker(db, { ref: 'jace', flipped: true }));
  assert.equal(face(db, { ref: 'angel' }).text, 'Flying, vigilance', 'face up again: the card itself');
});

test('a closer look (hover, full screen) shows a face-down card\'s real front; otherwise the face that is up', () => {
  const down = { ref: 'angel', flipped: true };
  assert.equal(face(db, down).img, CARD_BACK);                         // the table still shows the back
  assert.equal(peekFace(db, down).text, 'Flying, vigilance');
  assert.equal(peekFace(db, { ref: 'wolf', flipped: true }).name, 'Werewolf');   // transformed: its back face, as on the table
  assert.equal(peekFace(db, { ref: 'angel' }).text, 'Flying, vigilance');
});

test('any card turns over on the battlefield or in a hand; double-faced cards anywhere', () => {
  assert.ok(canTurnOver(db, { ref: 'bear' }, 'battlefield'));
  assert.ok(canTurnOver(db, { ref: 'bear' }, 'hand'));
  assert.ok(!canTurnOver(db, { ref: 'bear' }, 'reveal'));
  assert.ok(!canTurnOver(db, { ref: 'bear' }, 'graveyard'));
  assert.ok(canTurnOver(db, { ref: 'wolf' }, 'reveal'));
  assert.ok(!canTurnOver(db, null, 'battlefield'));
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

/* ----- vigilance and defender ----- */

// A Horde turn with `refs` on the battlefield (all able to attack), and Survivor 's1' seated.
function hordeBoard(refs) {
  let s = game(refs.map(r => card(r, { ref: r, creature: true })));
  s = run(skipSetup(s), { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'START_HORDE_TURN' });
  return castTop(s, refs.length);
}

test('vigilance and defender come from the face that is up', () => {
  const s = game([]);
  assert.ok(vigilant(s, db, { ref: 'angel' }) && !defender(s, db, { ref: 'angel' }));
  assert.ok(defender(s, db, { ref: 'barrier' }));
  assert.ok(!defender(s, db, { ref: 'scout' }) && defender(s, db, { ref: 'scout', flipped: true }));
  assert.ok(vigilant(s, db, { ref: 'scout', flipped: true }));
});

test('a value forced on the card wins over its text, either way', () => {
  const s = game([]);
  assert.ok(!kwOn(s, db, { ref: 'angel', kw: { vigilance: false } }, 'vigilance'));
  assert.ok(kwOn(s, db, { ref: 'bear', kw: { defender: true } }, 'defender'));
  assert.ok(kwOn(s, db, { ref: 'angel', kw: { defender: false } }, 'vigilance'));     // other keywords stay automatic
});

test('a side setting: Active gives the ability to all its creatures, Inactive takes it away, Auto follows text', () => {
  let s = run(game([]), { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'SIDE_KW', kw: 'vigilance', v: true });
  assert.ok(vigilant(s, db, { ref: 'bear' }) && !vigilant(s, db, { ref: 'bear', owner: 's1' }));   // the Survivor's setting is separate
  assert.ok(!defender(s, db, { ref: 'bear' }) && defender(s, db, { ref: 'barrier' }));            // only vigilance; text counts
  assert.ok(!vigilant(s, db, { ref: 'bear', kw: { vigilance: false } }));                         // a card switch wins
  s = run(s, { t: 'SIDE_KW', seat: 's1', kw: 'defender', v: true });
  assert.ok(defender(s, db, { ref: 'bear', owner: 's1' }) && !vigilant(s, db, { ref: 'bear', owner: 's1' }));
  s = run(s, { t: 'SIDE_KW', kw: 'vigilance', v: false });
  assert.ok(!vigilant(s, db, { ref: 'bear' }) && !vigilant(s, db, { ref: 'angel' }));             // Inactive: even with the text
  assert.ok(vigilant(s, db, { ref: 'angel', kw: { vigilance: true } }));
  assert.ok(sideKw(s, 's1', 'defender') === true && sideKw(s, undefined, 'vigilance') === false && sideKw(s, 's1', 'vigilance') === null);
  s = run(s, { t: 'SIDE_KW', kw: 'vigilance', v: null });
  assert.ok(!vigilant(s, db, { ref: 'bear' }) && vigilant(s, db, { ref: 'angel' }));
});

test('kwState says where an ability comes from: a card switch, the side\'s setting, or the card text', () => {
  let s = run(game([]), { t: 'SEAT', seat: 's1', name: 'Ann' });
  assert.deepEqual(kwState(s, db, { ref: 'angel' }, 'vigilance'), { on: true, from: 'text' });
  assert.deepEqual(kwState(s, db, { ref: 'angel', flipped: true }, 'vigilance'), { on: false, from: 'text' });   // face down: no text
  s = run(s, { t: 'SIDE_KW', seat: 's1', kw: 'defender', v: false });
  assert.deepEqual(kwState(s, db, { ref: 'barrier', owner: 's1' }, 'defender'), { on: false, from: 'side' });
  assert.deepEqual(kwState(s, db, { ref: 'barrier', owner: 's1', kw: { defender: true } }, 'defender'), { on: true, from: 'card' });
});

test('old states: the "apply from card text" switches are ignored; allKw counts as Active before any action', () => {
  const old = run(game([]), { t: 'SEAT', seat: 's1', name: 'Ann' });
  old.autoKw = false;
  old.seats.s1.autoKw = { vigilance: false };
  assert.ok(vigilant(old, db, { ref: 'angel' }) && vigilant(old, db, { ref: 'angel', owner: 's1' }));
  assert.ok(!vigilant(old, db, { ref: 'bear' }) && sideKw(old, 's1', 'vigilance') === null);
  old.allKw = { defender: true };
  assert.ok(defender(old, db, { ref: 'bear' }) && sideKw(old, undefined, 'defender') === true);
});

test('defenders don\'t attack when the Horde attacks; vigilance attackers don\'t tap', () => {
  const s = hordeBoard(['bear', 'barrier', 'angel']);
  const [bear, barrier, angel] = s.zones.battlefield;
  const ids = hordeAttackers(s, db);
  assert.deepEqual(ids, [bear, angel]);
  assert.deepEqual(attackTaps(s, db, ids), [bear]);
  const after = run(s, { t: 'BEGIN_COMBAT', ids, tap: attackTaps(s, db, ids) });
  assert.ok(after.cards[bear].tapped && !after.cards[angel].tapped && !after.cards[barrier].attacking);
  assert.deepEqual(hordeAttackers(run(s, { t: 'KW', ids: [barrier], kw: 'defender', on: false }), db), [bear, barrier, angel]);
  const allDef = run(s, { t: 'SIDE_KW', kw: 'defender', v: true });
  assert.deepEqual(hordeAttackers(allDef, db), []);
  const allVig = run(s, { t: 'SIDE_KW', kw: 'vigilance', v: true });
  assert.deepEqual(attackTaps(allVig, db, hordeAttackers(allVig, db)), []);
});

test('a Horde deck\'s "can\'t attack" flag (walls) is Defender, so Inactive or a card switch sends them in', () => {
  const s = hordeBoard(['bear', 'angel']);
  const [bear, wall] = s.zones.battlefield;
  s.cards[wall].cantAttack = true;                                      // the deck file's "d" flag
  assert.deepEqual(hordeAttackers(s, db), [bear]);
  assert.deepEqual(kwState(s, db, s.cards[wall], 'defender'), { on: true, from: 'text' });
  assert.deepEqual(hordeAttackers(run(s, { t: 'SIDE_KW', kw: 'defender', v: false }), db), [bear, wall]);
  assert.deepEqual(hordeAttackers(run(s, { t: 'KW', ids: [wall], kw: 'defender', on: false }), db), [bear, wall]);
  assert.deepEqual(allAttackers(run(s, { t: 'SIDE_KW', kw: 'defender', v: false }), db), [bear, wall]);
});

test('all attack: untapped Horde creatures not attacking yet, even summoning sick, but not defenders', () => {
  let s = hordeBoard(['bear', 'barrier', 'angel', 'zombie']);
  const [bear, barrier, angel, zombie] = s.zones.battlefield;
  s.deck.haste = 'none';                                                // all of them are summoning sick
  s = run(s, { t: 'BEGIN_COMBAT', ids: [] }, { t: 'ATTACK', ids: [bear], v: true }, { t: 'TAP', ids: [zombie], v: true });
  assert.deepEqual(allAttackers(s, db), [angel]);
  assert.deepEqual(allAttackers(run(s, { t: 'SIDE_KW', kw: 'defender', v: true }), db), []);
  assert.deepEqual(allAttackers(run(s, { t: 'KW', ids: [barrier], kw: 'defender', on: false }), db), [barrier, angel]);
});

test('a defender switched off joins the automatic Horde attack and "All attack": side Inactive or its own switch Off', () => {
  // Playtest: "cards that have defender inactive are not auto-joining the attack".
  let s = hordeBoard(['bear', 'barrier', 'angel']);
  const [bear, barrier, angel] = s.zones.battlefield;
  const off = run(s, { t: 'SIDE_KW', kw: 'defender', v: false });
  assert.deepEqual(hordeAttackers(off, db), [bear, barrier, angel]);
  assert.deepEqual(allAttackers(off, db), [bear, barrier, angel]);
  const after = run(off, { t: 'BEGIN_COMBAT', ids: hordeAttackers(off, db), tap: attackTaps(off, db, hordeAttackers(off, db)) });
  assert.ok(after.cards[barrier].attacking && after.cards[barrier].tapped);
  const own = run(s, { t: 'KW', ids: [barrier], kw: 'defender', on: false });
  assert.deepEqual(hordeAttackers(own, db), [bear, barrier, angel]);
  assert.deepEqual(allAttackers(own, db), [bear, barrier, angel]);
  // Switched off by hand, then the side made Active: the last change wins, so it stays home again.
  assert.deepEqual(hordeAttackers(run(own, { t: 'SIDE_KW', kw: 'defender', v: true }), db), []);
  // Side Inactive, then this card switched back on: just this one stays home.
  assert.deepEqual(hordeAttackers(run(off, { t: 'KW', ids: [barrier], kw: 'defender', on: true }), db), [bear, angel]);
});

test('a Survivor\'s side setting: Defender Inactive lets a defender attack, Vigilance Active keeps attackers untapped', () => {
  let s = hordeBoard([]);
  s = run(s, ...['barrier', 'bear'].map(ref => ({ t: 'CREATE', owner: 's1', ref, name: ref, n: 1, creature: true })));
  s = run(s, { t: 'BEGIN_COMBAT', ids: [] }, { t: 'END_COMBAT', damage: 0 });
  const [barrier, bear] = s.seats.s1.zones.battlefield;
  assert.ok(!survivorCanAttack(s, db, s.cards[barrier]));
  s = run(s, { t: 'SIDE_KW', seat: 's1', kw: 'defender', v: false }, { t: 'SIDE_KW', seat: 's1', kw: 'vigilance', v: true });
  assert.ok(survivorCanAttack(s, db, s.cards[barrier]));
  assert.deepEqual(attackTaps(s, db, [barrier, bear]), []);
});

test('Survivors can\'t mark a defender to attack, nor a tapped or summoning-sick creature', () => {
  let s = hordeBoard([]);
  s = run(s, ...['barrier', 'angel', 'bear'].map(ref => ({ t: 'CREATE', owner: 's1', ref, name: ref, n: 1, creature: true })));
  const [barrier, angel, bear] = s.seats.s1.zones.battlefield.map(id => s.cards[id]);
  assert.ok(!survivorCanAttack(s, db, angel));                          // came in this turn
  s = run(s, { t: 'BEGIN_COMBAT', ids: [] }, { t: 'END_COMBAT', damage: 0 });   // the Survivors' next turn
  assert.ok(survivorCanAttack(s, db, s.cards[angel.id]) && !survivorCanAttack(s, db, s.cards[barrier.id]));
  const tapped = run(s, { t: 'TAP', ids: [bear.id], v: true });
  assert.ok(!survivorCanAttack(tapped, db, tapped.cards[bear.id]));
  assert.ok(!survivorCanAttack(run(s, { t: 'SIDE_KW', seat: 's1', kw: 'defender', v: true }), db, s.cards[angel.id]));
  assert.ok(survivorCanAttack(run(s, { t: 'SIDE_KW', kw: 'defender', v: true }), db, s.cards[angel.id]));   // the Horde's switch
});

/* ---------- entering with +1/+1 counters, and 0 toughness (settleBoard, entryCounters) ---------- */
const UNBREATHING = 'Unbreathing Horde enters with a +1/+1 counter on it for each other Zombie you control and each Zombie card in your graveyard.\nIf Unbreathing Horde would be dealt damage, prevent that damage and remove a +1/+1 counter from it.';
const edb = {
  ...db,
  unbreathing: { name: 'Unbreathing Horde', type: 'Creature — Zombie', power: '0', toughness: '0', text: UNBREATHING },
  hydra: { name: 'Fixed Hydra', type: 'Creature — Hydra', power: '0', toughness: '0', text: 'Trample\nFixed Hydra enters with three +1/+1 counters on it.' },
  walker: { name: 'Hangarback Walker', type: 'Artifact Creature — Construct', power: '0', toughness: '0', text: 'Hangarback Walker enters with X +1/+1 counters on it.' },
  kicked: { name: 'Kicked Beast', type: 'Creature — Beast', power: '2', toughness: '2', text: 'Kicker {2}\nIf this spell was kicked, it enters with two +1/+1 counters on it.' },
  lord: { name: 'Lord', type: 'Creature — Elf', power: '2', toughness: '2', text: 'Each other creature you control enters with an additional +1/+1 counter on it.' },
  army: { name: 'Zombie Army', type: 'Token Creature — Zombie Army', power: '0', toughness: '0', text: '' },
  goyf: { name: 'Goyf', type: 'Creature — Lhurgoyf', power: '*', toughness: '1+*', text: '' },
  imp: { name: 'Imp', type: 'Creature — Imp', power: '1', toughness: '1', text: '' },
};
// A Horde turn: `onField` refs cast first, `inGy` refs milled into the graveyard, then `entering` is cast.
function enterAfter(entering, onField = [], inGy = []) {
  const refs = [...onField, ...inGy, entering];
  let s = game(refs.map(r => card(r, { ref: r, creature: true })));
  s = run(skipSetup(s), { t: 'START_HORDE_TURN' });
  s = castTop(s, onField.length);
  s = run(s, { t: 'MILL', n: inGy.length });
  const prev = s, next = castTop(s, 1);
  return { prev, s: next, id: next.zones.battlefield.at(-1) };
}

test('Unbreathing Horde enters with a counter for each other Zombie in play and Zombie card in the graveyard', () => {
  const { prev, s, id } = enterAfter('unbreathing', ['zombie', 'zombie', 'imp'], ['zombie', 'imp']);
  assert.deepEqual(entryCounters(s, edb, s.cards[id]), { n: 3 });
  assert.deepEqual(settleBoard(prev, s, edb), { counters: [[id, 3]], die: [], unknown: [] });
});

test('with no other Zombies, Unbreathing Horde enters as a 0/0 and dies; it never attacks', () => {
  const { prev, s, id } = enterAfter('unbreathing', ['imp']);
  assert.deepEqual(settleBoard(prev, s, edb), { counters: [], die: [id], unknown: [] });
  assert.ok(!hordeAttackers(s, edb).includes(id), 'a 0/0 does not attack');
  const after = run(s, { t: 'SBA', ids: [id] });
  assert.equal(zoneOf(after, id), 'graveyard');
});

test('a fixed number of counters is added; X, kicker and other cards\' text are not counted', () => {
  let e = enterAfter('hydra');
  assert.deepEqual(settleBoard(e.prev, e.s, edb), { counters: [[e.id, 3]], die: [], unknown: [] });
  e = enterAfter('walker');
  assert.deepEqual(settleBoard(e.prev, e.s, edb), { counters: [], die: [], unknown: [e.id] }, 'X: the players add them, it does not die');
  e = enterAfter('kicked');
  assert.deepEqual(entryCounters(e.s, edb, e.s.cards[e.id]), { unknown: true });
  e = enterAfter('lord');
  assert.equal(entryCounters(e.s, edb, e.s.cards[e.id]), null, 'about other creatures');
  assert.deepEqual(settleBoard(e.prev, e.s, edb).counters, []);
});

test('a printed 0/0 with no such text (an Army token) is not killed as it enters; at 0 toughness later, it dies', () => {
  let s = run(skipSetup(game([])), { t: 'START_HORDE_TURN' });
  const prev = s;
  s = run(s, { t: 'CREATE', ref: 'army', name: 'Zombie Army', n: 1, creature: true });
  const id = s.zones.battlefield[0];
  assert.deepEqual(settleBoard(prev, s, edb), { counters: [], die: [], unknown: [] });
  const two = run(s, { t: 'COUNTER', ids: [id], d: 2 });
  assert.deepEqual(settleBoard(s, two, edb).die, []);
  const zero = run(two, { t: 'COUNTER', ids: [id], d: -2 });
  assert.deepEqual(settleBoard(two, zero, edb).die, [id]);
});

test('0 toughness from counters or a Horde -X/-X kills; a "*" toughness is left alone', () => {
  const { s, id } = enterAfter('imp');
  const minus = run(s, { t: 'COUNTER', ids: [id], d: -1 });
  assert.deepEqual(settleBoard(s, minus, edb).die, [id]);
  const shrink = run(s, { t: 'ANTHEM', d: -1 });
  assert.equal(shrink.anthem, -1);
  assert.deepEqual(settleBoard(s, shrink, edb).die, [id]);
  const g = enterAfter('goyf');
  assert.deepEqual(settleBoard(g.prev, g.s, edb), { counters: [], die: [], unknown: [] });
});

test('a Survivor creature that gets -1/-1 counters down to 0 toughness dies too', () => {
  let s = run(game([]), { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'CREATE', owner: 's1', ref: 'imp', name: 'Imp', n: 1, creature: true });
  const id = s.seats.s1.zones.battlefield[0];
  const after = run(s, { t: 'COUNTER', ids: [id], d: -1 });
  assert.deepEqual(settleBoard(s, after, edb).die, [id]);
  assert.equal(zoneOf(run(after, { t: 'SBA', ids: [id] }), id), null, 'a token ceases to exist');
});

/* ----- Menace and several blockers ----- */

test('Menace is a keyword switch like Vigilance, read from card text', () => {
  const m = { ...db, lion: cr(2, 2, 'Menace') };
  const s = run(game([]), { t: 'SEAT', seat: 's1', name: 'Ann' });
  assert.ok(kwOn(s, m, { ref: 'lion' }, 'menace'));
  assert.ok(!kwOn(s, m, { ref: 'bear' }, 'menace'));
  assert.ok(!kwOn(s, m, { ref: 'lion', kw: { menace: false } }, 'menace'));
  assert.ok(kwOn(run(s, { t: 'SIDE_KW', kw: 'menace', v: true }), m, { ref: 'bear' }, 'menace'));
});

test('two blockers: both deal damage, the attacker splits its damage in order', () => {
  const { s, a, b } = fight(['giant'], ['bear', 'bear'], [[0, 0]]);
  const s2 = run(s, { t: 'BLOCK', ids: [a[0]], v: true, by: b[0], also: [b[1]] });
  const r = combatHits(s2, db);
  assert.equal(r.damage, 0);
  assert.deepEqual(r.kill.sort(), [...b].sort());                    // 5 damage: 2 + 3, both 2/2 die; each deals 2, the 5/5 lives
  const s3 = run(fight(['wall'], ['giant', 'giant'], []).s);
  assert.equal(combatHits(s3, db).damage, 0);
});

test('two blockers together can kill an attacker neither could alone', () => {
  const { s, a, b } = fight(['titan'], ['giant', 'giant']);
  const one = run(s, { t: 'BLOCK', ids: [a[0]], v: true, by: b[0] });
  assert.deepEqual(combatHits(one, db).kill, [b[0]]);                // 6 damage kills one 5/5 and no more... 
  const two = run(s, { t: 'BLOCK', ids: [a[0]], v: true, by: b[0], also: [b[1]] });
  const r = combatHits(two, db);
  assert.ok(r.kill.includes(a[0]));                                  // 10 damage on a 6/6
  assert.ok(r.kill.includes(b[0]) && !r.kill.includes(b[1]));        // 6 damage: lethal (5) to the first, 1 to the second
});

test('trample over two blockers: the excess over both goes to the Survivors', () => {
  const { s, a, b } = fight(['wurm'], ['bear', 'bear']);
  const two = run(s, { t: 'BLOCK', ids: [a[0]], v: true, by: b[0], also: [b[1]] });
  const r = combatHits(two, db);
  assert.equal(r.damage, 1);                                         // 5 - 2 - 2
  assert.deepEqual(r.kill.sort(), [...b].sort());
  assert.deepEqual(combatStrikes(two, db), [{ id: a[0], damage: 1, poison: 0 }]);
});

test('deathtouch over two blockers: one damage each is lethal', () => {
  const { s, a, b } = fight(['golem'], ['giant', 'giant']);
  const r = combatHits(run(s, { t: 'BLOCK', ids: [a[0]], v: true, by: b[0], also: [b[1]] }), db);
  assert.ok(r.kill.includes(b[0]) && r.kill.includes(b[1]));
  assert.equal(r.damage, 1);                                         // trample: 3 - 1 - 1
});

test('first strike against two blockers: the ones it kills deal no damage', () => {
  const { s, a, b } = fight(['first'], ['bear', 'elf']);
  const r = combatHits(run(s, { t: 'BLOCK', ids: [a[0]], v: true, by: b[0], also: [b[1]] }), db);
  assert.ok(r.kill.includes(b[0]));                                  // 2 first-strike damage kills the first bear
  assert.ok(!r.kill.includes(b[1]) && !r.kill.includes(a[0]));       // the elf (1 power) survives; the 2/2 takes 1
});

test('wither counters from an attacker are split over the blockers', () => {
  const { s, a, b } = fight(['wither'], ['bear', 'giant']);
  const r = combatHits(run(s, { t: 'BLOCK', ids: [a[0]], v: true, by: b[0], also: [b[1]] }), db);
  assert.deepEqual(r.counters.filter(([id]) => id !== a[0]), [[b[0], -2], [b[1], -1]]);
});

test('a blocker that left the table is skipped; the rest still fight', () => {
  const { s, a, b } = fight(['giant'], ['bear', 'bear']);
  let t = run(s, { t: 'BLOCK', ids: [a[0]], v: true, by: b[0], also: [b[1]] }, { t: 'MOVE', ids: [b[0]], to: 'graveyard' });
  assert.deepEqual(combatHits(t, db).kill, [b[1]]);
  t = run(t, { t: 'MOVE', ids: [b[1]], to: 'graveyard' });
  assert.deepEqual(combatHits(t, db), { damage: 0, poison: 0, kill: [], counters: [] });   // still blocked, deals nothing
});

test('each block\'s blows, for the animation: what the attacker deals to each blocker and takes back', () => {
  const { s, a, b } = fight(['titan'], ['bear', 'elf', 'bear']);
  const t = run(s, { t: 'BLOCK', ids: [a[0]], v: true, by: b[0], also: [b[1]] });
  const [c] = combatClashes(t, db), hits = combatHits(t, db);
  assert.equal(c.id, a[0]);
  assert.deepEqual(c.by.map(x => x.id), [b[0], b[1]]);
  assert.equal(c.by.reduce((n, x) => n + x.dealt, 0), 6);
  assert.deepEqual(c.by.map(x => x.taken), [2, 1]);
  assert.deepEqual(hits.kill.sort(), [b[0], b[1]].sort());
  assert.deepEqual(Object.keys(hits).sort(), ['counters', 'damage', 'kill', 'poison'], 'not sent to the room');
  assert.deepEqual(combatClashes(s, db), []);
});

test('the Survivors\' strikes: one per creature that deals damage, double strike twice', () => {
  const { s, b } = fight(['zombie'], ['bear', 'barrier', 'striker']);
  assert.deepEqual(survivorStrikes(s, db, b), [{ id: b[0], damage: 2, poison: 0 }, { id: b[2], damage: 4, poison: 0 }]);
});
