// The game reducer (horde/js/game.js): one or more tests per action.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockersOf, reduce, status, survivorSick, seatOf, seatEntries, reseat } from '../horde/js/game.js';
import { card, token, game, run, skipSetup, castTop, idOf, idsOf, zoneOf } from './helpers.js';

const zombie = token('Zombie');
const titan = card('Grave Titan', { creature: true });
const bolt = card('Bolt', { spell: true });

test('a new game: library in order, setup phase, Survivor life from options', () => {
  const s = game([titan, zombie, bolt], { life: 30 });
  assert.deepEqual(s.zones.library.map(id => s.cards[id].name), ['Grave Titan', 'Zombie', 'Bolt']);
  assert.equal(s.phase, 'setup');
  assert.equal(s.setupLeft, 3);
  assert.equal(s.life, 30);
  assert.equal(s.hordeLife, null);
  assert.equal(game([zombie], { hordeLife: true }).hordeLife, 20);
});

test('reduce never changes the state it is given', () => {
  const s = game([titan, zombie]);
  const copy = structuredClone(s);
  run(s, { t: 'REVEAL' }, { t: 'CAST_REVEALED' }, { t: 'LIFE', d: -5 });
  assert.deepEqual(s, copy);
});

test('unknown actions change nothing', () => {
  const s = game([zombie]);
  assert.deepEqual(reduce(s, { t: 'NOPE' }), s);
});

/* ----- turn structure ----- */

test('three setup turns, then the Horde is ready; a repeated press is ignored', () => {
  let s = game([zombie]);
  s = run(s, { t: 'END_SURVIVOR_TURN', setupLeft: 3 });
  assert.equal(s.setupLeft, 2);
  s = run(s, { t: 'END_SURVIVOR_TURN', setupLeft: 3 });               // a second press of the same button
  assert.equal(s.setupLeft, 2);
  s = run(s, { t: 'END_SURVIVOR_TURN', setupLeft: 2 }, { t: 'END_SURVIVOR_TURN', setupLeft: 1 });
  assert.equal(s.phase, 'horde-ready');
});

test('START_HORDE_TURN starts turn 1 once, untapping the Horde', () => {
  let s = skipSetup(castTop(game([titan]), 1));
  s = run(s, { t: 'TAP', ids: [idOf(s, 'Grave Titan')], v: true });
  s = run(s, { t: 'START_HORDE_TURN' });
  assert.equal(s.turn, 1);
  assert.equal(s.phase, 'horde');
  assert.equal(s.cards[idOf(s, 'Grave Titan')].tapped, false);
  assert.equal(run(s, { t: 'START_HORDE_TURN' }).turn, 1);           // two players pressed it at once
});

test('PHASE with `from` only moves on from that phase', () => {
  const s = skipSetup(game([zombie]));
  assert.equal(run(s, { t: 'PHASE', phase: 'main', from: 'combat' }).phase, 'horde-ready');
  assert.equal(run(s, { t: 'PHASE', phase: 'main', from: 'horde-ready' }).phase, 'main');
});

/* ----- the Horde casting ----- */

test('cast revealed cards: permanents to the battlefield, instants and sorceries to the stack', () => {
  const s = castTop(game([titan, bolt]), 2);
  assert.equal(zoneOf(s, idOf(s, 'Grave Titan')), 'battlefield');
  assert.equal(zoneOf(s, idOf(s, 'Bolt')), 'stack');
  assert.deepEqual(s.lastCast, [idOf(s, 'Grave Titan'), idOf(s, 'Bolt')]);
});

test('a resolved or countered spell goes to the graveyard', () => {
  const s = castTop(game([bolt]), 1);
  const id = idOf(s, 'Bolt');
  assert.equal(zoneOf(run(s, { t: 'RESOLVE_STACK', id }), id), 'graveyard');
  assert.equal(zoneOf(run(s, { t: 'RESOLVE_STACK', id, countered: true }), id), 'graveyard');
});

test('flashback: the Horde recasts it from the graveyard, then it is exiled', () => {
  let s = castTop(game([card('Ghoulcaller', { spell: true, flashback: true })]), 1);
  const id = idOf(s, 'Ghoulcaller');
  s = run(s, { t: 'RESOLVE_STACK', id }, { t: 'GATHER_CASTS' });
  assert.equal(zoneOf(s, id), 'reveal');
  s = run(s, { t: 'CAST_REVEALED' }, { t: 'RESOLVE_STACK', id });
  assert.equal(zoneOf(s, id), 'exile');
});

test('flashback: the log says which cards come back from the graveyard', () => {
  let s = castTop(game([card('Ghoulcaller', { spell: true, flashback: true }), titan]), 1);
  const id = idOf(s, 'Ghoulcaller');
  s = run(s, { t: 'RESOLVE_STACK', id }, { t: 'DRAW', n: 1 }, { t: 'GATHER_CASTS' });
  assert.equal(s.cards[id].castFromGy, true);
  const msgs = () => s.log.map(l => l.msg);
  assert.ok(msgs().includes('Flashback: Horde casts from its graveyard: Ghoulcaller.'));
  s = run(s, { t: 'CAST_REVEALED' });
  assert.equal(msgs().at(-1), 'Horde casts Grave Titan, Ghoulcaller (flashback, from the graveyard).');
  s = run(s, { t: 'RESOLVE_STACK', id });
  assert.equal(msgs().at(-1), 'Ghoulcaller resolved (flashback) and was exiled.');
  assert.equal(s.cards[id].castFromGy, false);
});

test('the Horde casts its hand at the start of its turn', () => {
  let s = run(game([titan, zombie]), { t: 'DRAW', n: 1 });
  assert.equal(zoneOf(s, idOf(s, 'Grave Titan')), 'hand');
  s = run(s, { t: 'GATHER_CASTS' }, { t: 'CAST_REVEALED' });
  assert.equal(zoneOf(s, idOf(s, 'Grave Titan')), 'battlefield');
});

test('Continue on the reveal: players acknowledge revealed cards one at a time', () => {
  let s = run(game([titan, zombie, bolt]), { t: 'REVEAL' }, { t: 'REVEAL' });
  assert.equal(s.revealSeen, 0);
  s = run(s, { t: 'REVEAL_OK', n: 1 });
  assert.equal(s.revealSeen, 1);
  // Two players pressing Continue on the same card acknowledge it once.
  s = run(s, { t: 'REVEAL_OK', n: 1 }, { t: 'REVEAL_OK', n: 1 });
  assert.equal(s.revealSeen, 1);
  // Never past the cards actually revealed, and never back.
  assert.equal(run(s, { t: 'REVEAL_OK', n: 9 }).revealSeen, 2);
  s = run(s, { t: 'REVEAL_OK', n: 2 }, { t: 'REVEAL_OK', n: 1 });
  assert.equal(s.revealSeen, 2);
  // Casting empties the reveal, so the next turn's reveals start unseen.
  s = run(s, { t: 'CAST_REVEALED' });
  assert.equal(s.revealSeen, 0);
  assert.equal(run(s, { t: 'REVEAL' }).revealSeen, 0);
});

test('Continue on the reveal works on games saved before it existed', () => {
  const s = run(game([titan, zombie]), { t: 'REVEAL' });
  delete s.revealSeen;
  assert.equal(run(s, { t: 'REVEAL_OK', n: 1 }).revealSeen, 1);
  assert.equal(run(s, { t: 'REVEAL' }).revealSeen, undefined);
});

test('cards the Horde recasts from its hand are marked while revealed', () => {
  let s = run(game([titan, zombie, bolt]), { t: 'DRAW', n: 1 }, { t: 'GATHER_CASTS' });
  const id = idOf(s, 'Grave Titan');
  assert.equal(s.cards[id].castFromHand, true);
  s = run(s, { t: 'REVEAL' });
  assert.equal(s.cards[idOf(s, 'Zombie')].castFromHand, undefined);
  // Put back and revealed again from the library: not from the hand any more.
  s = run(s, { t: 'MOVE', ids: [id], to: 'library' }, { t: 'REVEAL' });
  assert.equal(s.cards[id].castFromHand, undefined);
});

/* ----- moving cards ----- */

test('a token that leaves the battlefield ceases to exist, unless tokens persist', () => {
  let s = castTop(game([zombie]), 1);
  const id = idOf(s, 'Zombie');
  assert.equal(run(s, { t: 'MOVE', ids: [id], to: 'graveyard' }).cards[id], undefined);
  s = run(s, { t: 'SET_OPT', k: 'tokensPersist', v: true }, { t: 'MOVE', ids: [id], to: 'graveyard' });
  assert.equal(zoneOf(s, id), 'graveyard');
});

test('MOVE to the library: top by default, or bottom', () => {
  let s = castTop(game([titan, zombie, bolt]), 1);
  const id = idOf(s, 'Grave Titan');
  s = run(s, { t: 'TAP', ids: [id], v: true });
  const top = run(s, { t: 'MOVE', ids: [id], to: 'library' });
  assert.equal(top.zones.library[0], id);
  assert.equal(top.cards[id].tapped, false);                         // leaving play resets it
  const bottom = run(s, { t: 'MOVE', ids: [id], to: 'library', pos: 'bottom' });
  assert.equal(bottom.zones.library.at(-1), id);
});

test("moving a Survivor's cards between hand and library doesn't name them in the log", () => {
  const s = withSeat(game([zombie]));
  const id = s.seats.s1.zones.hand[0];
  const after = run(s, { t: 'MOVE', ids: [id], to: 'library' });
  assert.match(after.log.at(-1).msg, /^1 card →/);
  assert.doesNotMatch(after.log.at(-1).msg, /Forest|Elf/);
});

test('MILL and DAMAGE_HORDE put the top of the library into the graveyard', () => {
  const s = game([titan, zombie, bolt]);
  const milled = run(s, { t: 'MILL', n: 2 });
  assert.equal(milled.zones.library.length, 1);
  assert.deepEqual(milled.zones.graveyard, [idOf(s, 'Grave Titan')]);   // the token ceased to exist
  assert.equal(run(s, { t: 'DAMAGE_HORDE', n: 3 }).zones.library.length, 0);
});

test('with Horde life, damage takes life first and mills the rest', () => {
  let s = game([titan, zombie, bolt], { hordeLife: true });
  s = run(s, { t: 'HORDE_LIFE', d: -18 }, { t: 'DAMAGE_HORDE', n: 3 });
  assert.equal(s.hordeLife, 0);
  assert.equal(s.zones.library.length, 2);
});

test('SHUFFLE only accepts a reordering of the current library', () => {
  const s = game([titan, zombie, bolt]);
  const [a, b, c] = s.zones.library;
  assert.deepEqual(run(s, { t: 'SHUFFLE', order: [c, a, b] }).zones.library, [c, a, b]);
  assert.deepEqual(run(s, { t: 'SHUFFLE', order: [c, a] }).zones.library, [a, b, c]);
});

test('ORDER puts cards just before or after another card', () => {
  const s = castTop(game([titan, card('Wall', { creature: true }), card('Ooze', { creature: true })]), 3);
  const [t, w, o] = ['Grave Titan', 'Wall', 'Ooze'].map(n => idOf(s, n));
  assert.deepEqual(run(s, { t: 'ORDER', ids: [o], target: t }).zones.battlefield, [o, t, w]);
  assert.deepEqual(run(s, { t: 'ORDER', ids: [t], target: o, after: true }).zones.battlefield, [w, o, t]);
});

/* ----- combat ----- */

test('a full Horde attack: blocks, deaths, damage, then the Survivors untap and draw', () => {
  let s = withSeat(skipSetup(game([titan, zombie, zombie])));
  s = run(s, { t: 'START_HORDE_TURN' });
  s = castTop(s, 3);
  const [z1, z2] = idsOf(s, 'Zombie'), t = idOf(s, 'Grave Titan');
  const wall = s.seats.s1.zones.battlefield[0];
  s = run(s, { t: 'TAP', ids: [wall], v: true }, { t: 'TAP', ids: [wall], v: false });
  s = run(s, { t: 'BEGIN_COMBAT', ids: [t, z1, z2] }, { t: 'BLOCK', ids: [z1], v: true, by: wall });
  assert.equal(s.cards[z1].blockedBy, wall);
  assert.equal(s.cards[wall].blocking, z1);
  const hand = s.seats.s1.zones.hand.length;
  s = run(s, { t: 'END_COMBAT', damage: 8, kill: [z1], counters: [] });
  assert.equal(s.life, 12);
  assert.equal(s.cards[z1], undefined);                              // dead token is gone
  assert.equal(s.phase, 'survivors');
  assert.equal(s.seats.s1.zones.hand.length, hand + 1);
  assert.ok(!s.cards[t].attacking && !s.cards[z2].attacking);
});

test('blocking with a new creature frees the old blocker', () => {
  let s = withSeat(skipSetup(game([titan])), 2);
  s = run(s, { t: 'START_HORDE_TURN' });
  s = castTop(s, 1);
  const t = idOf(s, 'Grave Titan'), [w1, w2] = s.seats.s1.zones.battlefield;
  s = run(s, { t: 'BEGIN_COMBAT', ids: [t] }, { t: 'BLOCK', ids: [t], v: true, by: w1 }, { t: 'BLOCK', ids: [t], v: true, by: w2 });
  assert.equal(s.cards[t].blockedBy, w2);
  assert.equal(s.cards[w1].blocking ?? null, null);
});

test('Horde attackers in `tap` tap when they attack, and untap at the next Horde turn', () => {
  let s = skipSetup(game([titan, zombie]));
  s = castTop(run(s, { t: 'START_HORDE_TURN' }), 2);
  const t = idOf(s, 'Grave Titan'), z = idOf(s, 'Zombie');
  s = run(s, { t: 'BEGIN_COMBAT', ids: [t, z], tap: [t] });             // the Zombie has vigilance
  assert.ok(s.cards[t].tapped && s.cards[t].attacking);
  assert.ok(!s.cards[z].tapped && s.cards[z].attacking);
  s = run(s, { t: 'END_COMBAT', damage: 4 }, { t: 'END_SURVIVOR_TURN' }, { t: 'START_HORDE_TURN' });
  assert.ok(!s.cards[t].tapped);
});

test('BEGIN_COMBAT without `tap` (an older client) taps nothing; `tap` only taps attackers', () => {
  let s = skipSetup(game([titan, zombie]));
  s = castTop(run(s, { t: 'START_HORDE_TURN' }), 2);
  const t = idOf(s, 'Grave Titan'), z = idOf(s, 'Zombie');
  assert.ok(!run(s, { t: 'BEGIN_COMBAT', ids: [t, z] }).cards[t].tapped);
  assert.ok(!run(s, { t: 'BEGIN_COMBAT', ids: [t], tap: [t, z] }).cards[z].tapped);
});

test('a creature added to the attack taps; taken back out, it untaps (but stays tapped if it was before)', () => {
  let s = skipSetup(game([titan, zombie]));
  s = castTop(run(s, { t: 'START_HORDE_TURN' }), 2);
  const t = idOf(s, 'Grave Titan'), z = idOf(s, 'Zombie');
  s = run(s, { t: 'BEGIN_COMBAT', ids: [] }, { t: 'ATTACK', ids: [t], v: true, tap: [t] });
  assert.ok(s.cards[t].tapped && s.cards[t].attacking);
  assert.ok(!run(s, { t: 'ATTACK', ids: [t], v: false }).cards[t].tapped);
  s = run(s, { t: 'TAP', ids: [z], v: true }, { t: 'ATTACK', ids: [z], v: true, tap: [z] }, { t: 'ATTACK', ids: [z], v: false });
  assert.ok(s.cards[z].tapped);
});

test('"All attack" is one ATTACK: everyone listed joins and taps (but those left out of `tap`), with one log line', () => {
  let s = skipSetup(game([titan, zombie, zombie]));
  s = castTop(run(s, { t: 'START_HORDE_TURN' }), 3);
  const t = idOf(s, 'Grave Titan'), [z1, z2] = idsOf(s, 'Zombie');
  s = run(s, { t: 'BEGIN_COMBAT', ids: [t], tap: [t] }, { t: 'ATTACK', ids: [z1, z2], v: true, tap: [z1] });
  assert.ok([t, z1, z2].every(id => s.cards[id].attacking));
  assert.ok(s.cards[z1].tapped && !s.cards[z2].tapped);
  assert.equal(s.log.at(-1).msg, '2× Zombie join the attack.');
});

test('KW forces a keyword on or off per card, or back to automatic; unknown keywords are ignored', () => {
  const s = castTop(game([titan, zombie]), 2);
  const t = idOf(s, 'Grave Titan'), z = idOf(s, 'Zombie');
  let n = run(s, { t: 'KW', ids: [t, z], kw: 'vigilance', on: true }, { t: 'KW', ids: [t], kw: 'defender', on: false });
  assert.deepEqual(n.cards[t].kw, { vigilance: true, defender: false });
  assert.deepEqual(n.cards[z].kw, { vigilance: true });
  n = run(n, { t: 'KW', ids: [t], kw: 'vigilance', on: null }, { t: 'KW', ids: [z], kw: 'vigilance', on: null });
  assert.deepEqual(n.cards[t].kw, { defender: false });
  assert.equal(n.cards[z].kw, undefined);                              // nothing left: automatic again
  assert.deepEqual(run(s, { t: 'KW', ids: [t], kw: 'banding', on: true }), s);
});

test('a keyword set by hand ends when the card leaves the battlefield', () => {
  let s = castTop(game([titan]), 1);
  const t = idOf(s, 'Grave Titan');
  s = run(s, { t: 'KW', ids: [t], kw: 'defender', on: true }, { t: 'MOVE', ids: [t], to: 'hand' });
  assert.equal(s.cards[t].kw, undefined);
});

test('SIDE_KW sets an ability per side: Active (true), Inactive (false) or Auto (null, no entry)', () => {
  let s = withSeat(game([zombie]));
  s = run(s, { t: 'SIDE_KW', kw: 'vigilance', v: true });
  assert.deepEqual(s.sideKw, { vigilance: true });
  assert.equal(s.seats.s1.sideKw, undefined);
  assert.equal(s.log.at(-1).msg, "The Horde's creatures all have Vigilance.");
  s = run(s, { t: 'SIDE_KW', seat: 's1', kw: 'defender', v: false });
  assert.deepEqual(s.seats.s1.sideKw, { defender: false });
  assert.equal(s.log.at(-1).msg, `${s.seats.s1.name}'s creatures all lack Defender.`);   // no "Name: Name:" in rooms
  s = run(s, { t: 'SIDE_KW', kw: 'vigilance', v: null });
  assert.equal(s.sideKw, undefined);                                   // all Auto: no field
  assert.equal(s.log.at(-1).msg, "The Horde's Vigilance follows card text again.");
  assert.deepEqual(run(s, { t: 'SIDE_KW', seat: 'nobody', kw: 'defender', v: true }), s);
  assert.deepEqual(run(s, { t: 'SIDE_KW', kw: 'banding', v: true }), s);    // unknown keyword: ignored
  assert.deepEqual(run(s, { t: 'SIDE_KW', kw: 'defender' }), s);           // no setting
  assert.deepEqual(run(s, { t: 'SIDE_KW', kw: 'defender', on: true }), s); // an old client's switch
});

test('the last change wins: a side change clears card switches for that ability on that side\'s battlefield', () => {
  let s = withSeat(castTop(game([titan, zombie]), 2));
  const t = idOf(s, 'Grave Titan'), z = idOf(s, 'Zombie'), wall = s.seats.s1.zones.battlefield[0];
  s = run(s, { t: 'KW', ids: [t, z, wall], kw: 'defender', on: true }, { t: 'KW', ids: [t], kw: 'vigilance', on: true });
  s = run(s, { t: 'SIDE_KW', kw: 'defender', v: false });
  assert.deepEqual(s.cards[t].kw, { vigilance: true });                // other abilities stay
  assert.equal(s.cards[z].kw, undefined);
  assert.deepEqual(s.cards[wall].kw, { defender: true });              // another side's card: untouched
  s = run(s, { t: 'KW', ids: [z], kw: 'defender', on: true });         // a card switch after the side change
  assert.deepEqual(s.cards[z].kw, { defender: true });
  s = run(s, { t: 'SIDE_KW', kw: 'defender', v: null });               // back to Auto clears it too
  assert.equal(s.cards[z].kw, undefined);
  s = run(s, { t: 'SIDE_KW', seat: 's1', kw: 'defender', v: true });
  assert.equal(s.cards[wall].kw, undefined);
});

test('old saved states: allKw becomes Active, the "apply from card text" switches (autoKw) are dropped', () => {
  const old = withSeat(game([zombie]));
  old.autoKw = false;
  old.allKw = { defender: true };
  old.seats.s1.autoKw = { vigilance: false };
  old.seats.s1.allKw = { vigilance: true };
  const s = run(old, { t: 'NOTE', msg: 'hi' });
  assert.equal(s.autoKw, undefined);
  assert.equal(s.seats.s1.autoKw, undefined);
  assert.equal(s.allKw, undefined);
  assert.deepEqual(s.sideKw, { defender: true });
  assert.deepEqual(s.seats.s1.sideKw, { vigilance: true });
  assert.equal(old.autoKw, false);                                     // the input is untouched
});

test('a rematch starts every side on Auto', () => {
  let old = withSeat(game([zombie]));
  old = run(old, { t: 'SIDE_KW', kw: 'vigilance', v: true }, { t: 'SIDE_KW', seat: 's1', kw: 'defender', v: false });
  const s = reseat(game([zombie]), old);
  assert.equal(s.sideKw, undefined);
  assert.equal(s.seats.s1.sideKw, undefined);
});

test('poison: 10 counters lose the game, except against a poison Horde', () => {
  const s = run(game([zombie]), { t: 'POISON', d: 10 });
  assert.equal(status(s), 'lose');
  assert.equal(status({ ...s, deck: { ...s.deck, poison: true } }), null);
});

test('win when the Horde has nothing left to play or attack with; lose at 0 life', () => {
  let s = skipSetup(game([zombie]));
  assert.equal(status(s), null);
  s = run(s, { t: 'MILL', n: 1 });
  assert.equal(status(s), 'win');
  assert.equal(status(run(s, { t: 'LIFE', d: -20 })), 'lose');
});

test('Survivors attacking the Horde mill it and tap the attackers', () => {
  let s = withSeat(game([titan, zombie, bolt]));
  const wall = s.seats.s1.zones.battlefield[0];
  s = run(s, { t: 'SURVIVOR_ATTACK', ids: [wall], tap: [wall], damage: 2 });
  assert.equal(s.zones.library.length, 1);
  assert.equal(s.cards[wall].tapped, true);
});

/* ----- counters, tokens, attachments ----- */

test('counters: +1/+1 by default, loyalty, and generic marks that stay at 0 or more', () => {
  let s = castTop(game([titan]), 1);
  const id = idOf(s, 'Grave Titan');
  s = run(s, { t: 'COUNTER', ids: [id], d: 2 }, { t: 'COUNTER', ids: [id], d: 3, kind: 'loyalty' }, { t: 'COUNTER', ids: [id], d: -4, kind: 'generic' });
  assert.equal(s.cards[id].counters, 2);
  assert.equal(s.cards[id].loy, 3);
  assert.equal(s.cards[id].marks, 0);
});

test('CREATE makes N tokens for the Horde or for a Survivor', () => {
  let s = withSeat(game([titan]));
  s = run(s, { t: 'CREATE', ref: 'zombie', name: 'Zombie', n: 3, creature: true });
  assert.equal(s.zones.battlefield.length, 3);
  s = run(s, { t: 'CREATE', ref: 'squirrel', name: 'Squirrel', n: 1, creature: true, owner: 's1' });
  const elf = idOf(s, 'Squirrel');
  assert.equal(s.cards[elf].owner, 's1');
  assert.ok(survivorSick(s, s.cards[elf]));
});

test('an Aura goes to the graveyard with its host; Equipment stays on the battlefield', () => {
  let s = run(castTop(game([titan, card('Rancor'), card('Sword')]), 3), { t: 'SET_OPT', k: 'tokensPersist', v: true });
  const [t, aura, sword] = ['Grave Titan', 'Rancor', 'Sword'].map(n => idOf(s, n));
  s = run(s, { t: 'ATTACH', id: aura, host: t, aura: true }, { t: 'ATTACH', id: sword, host: t, aura: false });
  assert.equal(s.cards[aura].attachedTo, t);
  s = run(s, { t: 'MOVE', ids: [t], to: 'graveyard' });
  assert.equal(zoneOf(s, aura), 'graveyard');
  assert.equal(zoneOf(s, sword), 'battlefield');
  assert.equal(s.cards[sword].attachedTo, null);
});

test('no attachment chains: you cannot attach to something that is itself attached', () => {
  let s = castTop(game([titan, card('Rancor'), card('Sword')]), 3);
  const [t, aura, sword] = ['Grave Titan', 'Rancor', 'Sword'].map(n => idOf(s, n));
  s = run(s, { t: 'ATTACH', id: aura, host: t, aura: true }, { t: 'ATTACH', id: sword, host: aura });
  assert.equal(s.cards[sword].attachedTo ?? null, null);
});

test('FLIP transforms a double-faced card and back', () => {
  let s = castTop(game([titan]), 1);
  const id = idOf(s, 'Grave Titan');
  s = run(s, { t: 'FLIP', ids: [id] });
  assert.equal(s.cards[id].flipped, true);
  assert.equal(run(s, { t: 'FLIP', ids: [id] }).cards[id].flipped, false);
});

test('FLIP on a card that is not double-faced turns it face down, then face up, and the log says so', () => {
  let s = castTop(game([titan]), 1);
  const id = idOf(s, 'Grave Titan');
  s = run(s, { t: 'FLIP', ids: [id] });
  assert.equal(s.cards[id].flipped, true);
  assert.equal(s.log.at(-1).msg, 'Grave Titan turned face down.');
  s = run(s, { t: 'FLIP', ids: [id] });
  assert.equal(s.cards[id].flipped, false);
  assert.equal(s.log.at(-1).msg, 'Grave Titan turned face up.');
  assert.equal(run(s, { t: 'FLIP', ids: [id], dfc: true }).log.at(-1).msg, 'Grave Titan transformed.');
});

test('a face-down card turns face up when it leaves the battlefield', () => {
  let s = castTop(game([titan]), 1);
  const id = idOf(s, 'Grave Titan');
  s = run(s, { t: 'FLIP', ids: [id] }, { t: 'MOVE', ids: [id], to: 'graveyard' });
  assert.equal(s.cards[id].flipped, false);
});

test('a revealed card turned to its other face is cast on that face; it resolves back to its front', () => {
  let s = run(game([card('Spell // Land', { spell: true })]), { t: 'REVEAL' });
  const id = idOf(s, 'Spell // Land');
  s = run(s, { t: 'FLIP', ids: [id] }, { t: 'CAST_REVEALED' });
  assert.equal(zoneOf(s, id), 'stack');
  assert.equal(s.cards[id].flipped, true);
  s = run(s, { t: 'RESOLVE_STACK', id });
  assert.equal(zoneOf(s, id), 'graveyard');
  assert.equal(s.cards[id].flipped, false);
});

/* ----- Survivor seats ----- */

// A seat 's1' with a 12-card deck (one commander), the hand drawn, and `walls` Wall tokens in play.
function withSeat(s, walls = 1) {
  const entries = [{ ref: 'cmdr', name: 'Commander', section: 'commander' },
    ...Array.from({ length: 11 }, (_, i) => ({ ref: `c${i}`, name: i % 2 ? 'Forest' : 'Elf', section: 'main' }))];
  s = run(s, { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'SEAT_DECK', seat: 's1', entries, deckName: 'Elves' });
  for (let i = 0; i < walls; i++) s = run(s, { t: 'CREATE', ref: 'wall', name: 'Wall', n: 1, creature: true, owner: 's1' });
  return s;
}

test('SEAT_DECK: commander to the command zone, library in the given order, 7 cards drawn', () => {
  const entries = [{ ref: 'cmdr', name: 'Commander', section: 'commander' },
    ...Array.from({ length: 9 }, (_, i) => ({ ref: `c${i}`, name: `Card ${i}`, section: 'main' }))];
  const order = [8, 7, 6, 5, 4, 3, 2, 1, 0];
  const s = run(game([zombie]), { t: 'SEAT_DECK', seat: 's1', name: 'Ann', entries, order, deckName: 'Test' });
  const seat = seatOf(s, 's1');
  assert.equal(seat.zones.command.length, 1);
  assert.ok(s.cards[seat.zones.command[0]].commander);
  assert.equal(seat.zones.hand.length, 7);
  assert.equal(s.cards[seat.zones.hand[0]].name, 'Card 8');
  assert.equal(seat.zones.library.length, 2);
});

test('SEAT_DECK ignores an order that is not a shuffle of the deck', () => {
  const entries = Array.from({ length: 3 }, (_, i) => ({ ref: `c${i}`, name: `Card ${i}` }));
  const s = run(game([zombie]), { t: 'SEAT_DECK', seat: 's1', entries, order: [0, 0, 1], hand: 0 });
  assert.deepEqual(s.seats.s1.zones.library.map(id => s.cards[id].name), ['Card 0', 'Card 1', 'Card 2']);
});

test('mulligan, then keep with cards on the bottom', () => {
  let s = withSeat(game([zombie]), 0);
  const seat = () => s.seats.s1;
  const all = [...seat().zones.library, ...seat().zones.hand];
  s = run(s, { t: 'SEAT_MULLIGAN', seat: 's1', order: [...all].reverse(), n: 7 });
  assert.equal(seat().mull, 1);
  assert.equal(seat().zones.hand.length, 7);
  const bottom = seat().zones.hand[0];
  s = run(s, { t: 'SEAT_KEEP', seat: 's1', ids: [bottom] });
  assert.equal(seat().kept, true);
  assert.equal(seat().zones.hand.length, 7, '6 kept, and the first turn draws one');
  assert.equal(seat().zones.library.at(-1), bottom);
});

test('the first turn draws a card too, once, when the opening hand is kept', () => {
  const keep = { t: 'SEAT_KEEP', seat: 's1', ids: [] }, hand = x => x.seats.s1.zones.hand.length;
  const entries = Array.from({ length: 20 }, (_, i) => ({ ref: `c${i}`, name: `Card ${i}` }));
  const s = run(game([zombie]), { t: 'SEAT_DECK', seat: 's1', entries, order: entries.map((_, i) => i), hand: 7 });
  assert.equal(hand(s), 7, 'nothing before the hand is kept');
  const k = run(s, keep);
  assert.equal(hand(k), 8);
  assert.equal(hand(run(k, keep)), 8, 'keeping twice draws once');
  assert.equal(hand(run(k, { t: 'END_SURVIVOR_TURN', setupLeft: 3 })), 9, 'the next turn draws its own');
  assert.equal(hand(run({ ...s, phase: 'horde' }, keep)), 7, 'joined during the Horde\'s turn: the next Survivor turn draws');
});

test('SEAT_TOP: a seat reveals its top card on and off; a new deck, a bad value or an unknown seat change nothing', () => {
  let s = withSeat(game([zombie]), 0);
  assert.ok(!s.seats.s1.topUp);                                        // old and new states: off
  s = run(s, { t: 'SEAT_TOP', seat: 's1', on: true });
  assert.equal(s.seats.s1.topUp, true);
  assert.match(s.log.at(-1).msg, /top card of their library revealed/);
  const logged = s.log.length;
  assert.equal(run(s, { t: 'SEAT_TOP', seat: 's1', on: true }).log.length, logged);    // no change, no log line
  assert.deepEqual(run(s, { t: 'SEAT_TOP', seat: 's1', on: 'yes' }), s);
  assert.deepEqual(run(s, { t: 'SEAT_TOP', seat: 'nobody', on: false }), s);
  assert.equal(run(s, { t: 'SEAT_TOP', seat: 's1', on: false }).seats.s1.topUp, false);
  // bringing a deck (a rematch too) starts with it off
  s = run(s, { t: 'SEAT_DECK', seat: 's1', entries: [{ ref: 'c', name: 'C' }], order: [0], hand: 0 });
  assert.equal(s.seats.s1.topUp, false);
});

test('a mulligan with a stale library order is ignored', () => {
  const s = withSeat(game([zombie]), 0);
  assert.deepEqual(run(s, { t: 'SEAT_MULLIGAN', seat: 's1', order: [1, 2, 3] }), s);
});

test('Survivors untap and draw at the start of their turn; UNTAP_ALL and SEAT_DRAW', () => {
  let s = withSeat(game([zombie]));
  const wall = s.seats.s1.zones.battlefield[0];
  s = run(s, { t: 'TAP', ids: [wall], v: true }, { t: 'UNTAP_ALL', seat: 's1' });
  assert.equal(s.cards[wall].tapped, false);
  const hand = s.seats.s1.zones.hand.length;
  assert.equal(run(s, { t: 'SEAT_DRAW', seat: 's1', n: 2 }).seats.s1.zones.hand.length, hand + 2);
});

test('gaining control of a Horde creature; it goes back to the Horde when it dies', () => {
  let s = withSeat(castTop(game([titan]), 1));
  const t = idOf(s, 'Grave Titan');
  s = run(s, { t: 'TAKE', ids: [t], seat: 's1', to: 'battlefield' });
  assert.equal(s.cards[t].owner, 's1');
  assert.ok(s.seats.s1.zones.battlefield.includes(t));
  s = run(s, { t: 'MOVE', ids: [t], to: 'graveyard' });
  assert.equal(s.cards[t].owner, undefined);
  assert.ok(s.zones.graveyard.includes(t));
});

test('exiling the top of the Horde library into a Survivor\'s area', () => {
  let s = withSeat(game([titan, zombie]));
  const t = s.zones.library[0];
  s = run(s, { t: 'AREA', ids: [t], seat: 's1' });
  assert.ok(s.seats.s1.zones['area:1'].includes(t));
  s = run(s, { t: 'MOVE', ids: [t], to: 'battlefield' });             // the Survivor plays it
  assert.ok(s.seats.s1.zones.battlefield.includes(t));
});

test('a borrowed card goes home when its Survivor loads a new deck', () => {
  let s = withSeat(castTop(game([titan]), 1));
  const t = idOf(s, 'Grave Titan');
  s = run(s, { t: 'TAKE', ids: [t], seat: 's1', to: 'battlefield' }, { t: 'SEAT_DECK', seat: 's1', entries: [], hand: 0 });
  assert.ok(s.zones.graveyard.includes(t));
});

test('GY_TO_LIBRARY shuffles chosen graveyard cards back in, in the given order', () => {
  let s = run(game([titan, card('Ooze'), card('Wall')]), { t: 'MILL', n: 2 });
  const [t, o] = [idOf(s, 'Grave Titan'), idOf(s, 'Ooze')];
  const w = idOf(s, 'Wall');
  s = run(s, { t: 'GY_TO_LIBRARY', ids: [t], order: [t, w] });
  assert.deepEqual(s.zones.library, [t, w]);
  assert.deepEqual(s.zones.graveyard, [o]);
});

test('commander deaths are counted, never below 0', () => {
  let s = withSeat(game([zombie]));
  const c = s.seats.s1.zones.command[0];
  s = run(s, { t: 'CMD_DEATH', id: c, d: 1 }, { t: 'CMD_DEATH', id: c, d: 1 });
  assert.equal(s.cards[c].deaths, 2);
  assert.equal(run(s, { t: 'CMD_DEATH', id: c, d: -5 }).cards[c].deaths, 0);
});

test('LANE: a card can be moved to another lane, or back to automatic', () => {
  let s = withSeat(game([zombie]));
  const wall = s.seats.s1.zones.battlefield[0];
  s = run(s, { t: 'LANE', ids: [wall], lane: 'oth' });
  assert.equal(s.cards[wall].lane, 'oth');
  assert.equal(run(s, { t: 'LANE', ids: [wall], lane: 'bogus' }).cards[wall].lane, null);
});

test('the log keeps the last 400 entries', () => {
  let s = game([zombie]);
  for (let i = 0; i < 450; i++) s = run(s, { t: 'NOTE', msg: `note ${i}` });
  assert.equal(s.log.length, 400);
  assert.equal(s.log.at(-1).msg, 'note 449');
});

/* ----- rematch: the same seats and decks at a fresh game ----- */

test('seatEntries rebuilds the deck a seat brought, wherever its cards are now (not tokens)', () => {
  const entries = [
    { ref: 'cmd', name: 'Cmd', type: 'card', creature: true, section: 'commander' },
    ...Array.from({ length: 10 }, (_, i) => ({ ref: 'c' + i, name: 'C' + i, type: 'card', creature: i < 3, spell: i === 9, section: 'main' })),
  ];
  let s = run(game([titan]), { t: 'SEAT_DECK', seat: 's1', name: 'Ann', entries, deckName: 'Elves', hand: 7 },
    { t: 'SEAT_DECK', seat: 's2', name: 'Bob', entries: [card('Other')], deckName: 'B', hand: 1 });
  s = castTop(s, 1);
  const hand = s.seats.s1.zones.hand;
  s = run(s, { t: 'MOVE', ids: [hand[0]], to: 'battlefield' }, { t: 'MOVE', ids: [hand[1]], to: 'graveyard' },
    { t: 'MOVE', ids: [hand[2]], to: 'battlefield' },
    { t: 'TAKE', ids: [hand[2]], seat: null, to: 'battlefield' },                        // the Horde steals one
    { t: 'TAKE', ids: [idOf(s, 'Grave Titan')], seat: 's1', to: 'battlefield' },         // Ann steals the Titan
    { t: 'CREATE', owner: 's1', ref: 'elf', name: 'Elf', n: 2, creature: true });
  const got = seatEntries(s, 's1');
  assert.deepEqual(got.map(e => e.name).sort(), entries.map(e => e.name).sort());
  assert.deepEqual(got.find(e => e.name === 'Cmd').section, 'commander');
  assert.equal(got.find(e => e.name === 'C9').spell, true);
  assert.equal(got.find(e => e.name === 'C0').creature, true);
  assert.equal(seatEntries(s, 's2').length, 1);
});

test('reseat: every seat gets its deck back, reshuffled, commanders in the command zone, a fresh 7', () => {
  const entries = [{ ref: 'cmd', name: 'Cmd', type: 'card', creature: true, section: 'commander' },
    ...Array.from({ length: 10 }, (_, i) => ({ ref: 'c' + i, name: 'C' + i, type: 'card', section: 'main' }))];
  let old = run(game([titan, zombie], { life: 40 }), { t: 'SEAT', seat: 's2', name: 'Bob' },
    { t: 'SEAT_DECK', seat: 's1', name: 'Ann', entries, deckName: 'Elves', hand: 7, freeMull: true },
    { t: 'SEAT_KEEP', seat: 's1', ids: [] }, { t: 'LIFE', d: -12 });
  old = run(old, { t: 'MOVE', ids: old.seats.s1.zones.hand.slice(0, 3), to: 'graveyard' },
    { t: 'MOVE', ids: old.seats.s1.zones.command, to: 'battlefield' });
  const order = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
  const s = reseat(game([titan, zombie], { life: 40 }), old, { s1: order });
  const ann = s.seats.s1;
  assert.equal(s.life, 40);
  assert.equal(ann.name, 'Ann');
  assert.equal(ann.deckName, 'Elves');
  assert.equal(ann.kept, false);
  assert.equal(ann.mull, 0);
  assert.equal(ann.freeMull, true);
  assert.deepEqual(ann.zones.command.map(id => s.cards[id].name), ['Cmd']);
  assert.ok(s.cards[ann.zones.command[0]].commander);
  assert.deepEqual([...ann.zones.hand, ...ann.zones.library].map(id => s.cards[id].name), order.map(i => 'C' + i));
  assert.equal(ann.zones.hand.length, 7);
  assert.equal(ann.zones.graveyard.length + ann.zones.battlefield.length, 0);
  assert.deepEqual(s.seats.s2.zones.library, []);                    // a seat without a deck keeps its place
  assert.equal(s.seats.s2.name, 'Bob');
  assert.equal(s.zones.library.length, 2);
});

test('life, poison and Horde life changes by hand log one line per run of changes', () => {
  let s = run(game([card('A')], { hordeLife: true }), { t: 'LIFE', d: -1 }, { t: 'LIFE', d: -1 }, { t: 'LIFE', d: -12 });
  assert.equal(s.life, 6);
  assert.equal(s.log.at(-1).msg, "Survivors' life 20 → 6.");
  assert.equal(s.log.filter(l => l.total === 'life').length, 1);
  s = run(s, { t: 'POISON', d: 3 }, { t: 'HORDE_LIFE', d: -5 }, { t: 'LIFE', d: 2 });
  assert.deepEqual(s.log.slice(-3).map(l => l.msg), ['Poison 0 → 3.', 'Horde life 20 → 15.', "Survivors' life 6 → 8."]);
  // Back to where the run started: no line at all.
  s = run(s, { t: 'LIFE', d: -2 });
  assert.equal(s.log.at(-1).msg, 'Horde life 20 → 15.');
});

test('a hand card turned to its other face is played on that face; other moves turn it back', () => {
  let s = withSeat(game([zombie]), 0);
  const [a, b, c] = seatOf(s, 's1').zones.hand;
  s = run(s, { t: 'FLIP', ids: [a, b, c] });
  s = run(s, { t: 'MOVE', ids: [a], to: 'battlefield' }, { t: 'MOVE', ids: [b], to: 'graveyard' }, { t: 'MOVE', ids: [c], to: 'exile' });
  assert.equal(s.cards[a].flipped, true, 'played on the face its player chose');
  assert.equal(s.cards[b].flipped, false);
  assert.equal(s.cards[c].flipped, false);
  s = run(s, { t: 'MOVE', ids: [a], to: 'hand' });
  assert.equal(s.cards[a].flipped, false, 'back to hand: front face');
  const cmd = seatOf(s, 's1').zones.command[0];
  s = run(s, { t: 'FLIP', ids: [cmd] }, { t: 'MOVE', ids: [cmd], to: 'battlefield' });
  assert.equal(s.cards[cmd].flipped, true, 'a commander too');
  s = run(s, { t: 'FLIP', ids: [a] }, { t: 'MOVE', ids: [a], to: 'battlefield' }, { t: 'MOVE', ids: [cmd], to: 'graveyard' });
  assert.equal(s.cards[cmd].flipped, false, 'leaving the battlefield: front face');
});

/* ----- several blockers on one attacker ----- */

function gang() {
  let s = withSeat(skipSetup(game([titan])), 3);
  s = castTop(run(s, { t: 'START_HORDE_TURN' }), 1);
  const t = idOf(s, 'Grave Titan'), [w1, w2, w3] = s.seats.s1.zones.battlefield;
  s = run(s, { t: 'BEGIN_COMBAT', ids: [t] }, { t: 'BLOCK', ids: [t], v: true, by: w1, also: [w2] });
  return { s, t, w1, w2, w3 };
}
const noDangling = s => {
  for (const c of Object.values(s.cards)) {
    for (const b of [c.blockedBy, ...(c.blockedAlso || [])]) if (b != null) assert.equal(s.cards[b]?.blocking, c.id);
    if (c.blocking) assert.ok([s.cards[c.blocking].blockedBy, ...(s.cards[c.blocking].blockedAlso || [])].includes(c.id));
  }
};

test('BLOCK with also: two blockers on one attacker', () => {
  const { s, t, w1, w2 } = gang();
  assert.equal(s.cards[t].blockedBy, w1);
  assert.deepEqual(s.cards[t].blockedAlso, [w2]);
  assert.equal(s.cards[w1].blocking, t);
  assert.equal(s.cards[w2].blocking, t);
  assert.ok(s.cards[t].blocked);
  assert.equal(blockersOf(s.cards[t]).length, 2);
  noDangling(s);
});

test('re-blocking frees every old blocker; unblocking frees them all', () => {
  let { s, t, w1, w2, w3 } = gang();
  s = run(s, { t: 'BLOCK', ids: [t], v: true, by: w3 });
  assert.equal(s.cards[t].blockedBy, w3);
  assert.equal(s.cards[t].blockedAlso, undefined);
  assert.equal(s.cards[w1].blocking ?? null, null);
  assert.equal(s.cards[w2].blocking ?? null, null);
  noDangling(s);
  s = run(gang().s, { t: 'BLOCK', ids: [t], v: false });
  assert.ok(!s.cards[t].blocked && s.cards[t].blockedBy == null && s.cards[t].blockedAlso === undefined);
  assert.equal(s.cards[w1].blocking ?? null, null);
  assert.equal(s.cards[w2].blocking ?? null, null);
});

test('a blocker that leaves: the rest still block (promoted); the last leaving keeps it blocked', () => {
  let { s, t, w1, w2 } = gang();
  s = run(s, { t: 'MOVE', ids: [w1], to: 'graveyard' });
  assert.equal(s.cards[t].blockedBy, w2);
  assert.equal(s.cards[t].blockedAlso, undefined);
  assert.ok(s.cards[t].blocked);
  noDangling(s);
  s = run(s, { t: 'MOVE', ids: [w2], to: 'graveyard' });
  assert.ok(s.cards[t].blocked);
  assert.equal(s.cards[t].blockedBy, null);
  noDangling(s);
});

test('moving one of several blockers to another attacker keeps the first blocked', () => {
  let s = withSeat(skipSetup(game([titan, zombie])), 2);
  s = castTop(run(s, { t: 'START_HORDE_TURN' }), 2);
  const t = idOf(s, 'Grave Titan'), z = idOf(s, 'Zombie'), [w1, w2] = s.seats.s1.zones.battlefield;
  s = run(s, { t: 'BEGIN_COMBAT', ids: [t, z] }, { t: 'BLOCK', ids: [t], v: true, by: w1, also: [w2] },
    { t: 'BLOCK', ids: [z], v: true, by: w2 });
  assert.equal(s.cards[t].blockedBy, w1);
  assert.equal(s.cards[t].blockedAlso, undefined);
  assert.ok(s.cards[t].blocked);
  assert.equal(s.cards[w2].blocking, z);
  noDangling(s);
  s = run(s, { t: 'BLOCK', ids: [z], v: true, by: w1 });             // w1 was the last blocker on the Titan
  assert.ok(!s.cards[t].blocked);
  noDangling(s);
});

test('a blocker taken by the Horde, and the end of combat, leave no dangling ids', () => {
  let { s, t, w1, w2 } = gang();
  s = run(s, { t: 'TAKE', ids: [w1], seat: null, to: 'battlefield' });
  assert.equal(s.cards[t].blockedBy, w2);
  noDangling(s);
  s = run(s, { t: 'END_COMBAT', damage: 0 });
  assert.ok(!s.cards[t].blocked && s.cards[t].blockedBy == null && s.cards[t].blockedAlso === undefined);
  assert.equal(s.cards[w2].blocking ?? null, null);
});

test('an attacker leaving frees all its blockers', () => {
  let { s, t, w1, w2 } = gang();
  s = run(s, { t: 'MOVE', ids: [t], to: 'graveyard' });
  assert.equal(s.cards[w1].blocking ?? null, null);
  assert.equal(s.cards[w2].blocking ?? null, null);
});

/* ----- Clone and copies ----- */

test('CLONE makes n tokens that copy a card, for the Horde or a Survivor', () => {
  let s = withSeat(skipSetup(game([titan])), 1);
  s = castTop(run(s, { t: 'START_HORDE_TURN' }), 1);
  const t = idOf(s, 'Grave Titan');
  s = run(s, { t: 'COUNTER', ids: [t], d: 2 }, { t: 'TAP', ids: [t], v: true }, { t: 'CLONE', id: t, n: 2 }, { t: 'CLONE', id: t, n: 1, owner: 's1' });
  const copies = idsOf(s, 'Grave Titan').filter(id => id !== t);
  assert.equal(copies.length, 3);
  const mine = copies.filter(id => s.cards[id].owner === 's1');
  assert.equal(mine.length, 1);
  for (const id of copies) {
    const c = s.cards[id];
    assert.ok(c.token && c.creature && !c.spell && !c.flashback && !c.tapped && c.counters === 0 && !c.flipped);
    assert.equal(c.ref, s.cards[t].ref);
  }
  assert.equal(s.zones.battlefield.filter(id => s.cards[id].token).length, 2);
  assert.ok(s.seats.s1.zones.battlefield.includes(mine[0]));
  assert.match(s.log.at(-2).msg, /Cloned 2× Grave Titan for the Horde/);
  s = run(s, { t: 'MOVE', ids: [copies[0]], to: 'graveyard' });
  assert.equal(s.cards[copies[0]], undefined);                        // tokens vanish
});

test('CLONE copies the back face of a double-faced card only when told it is one', () => {
  let s = castTop(run(skipSetup(game([titan])), { t: 'START_HORDE_TURN' }), 1);
  const t = idOf(s, 'Grave Titan');
  s = run(s, { t: 'FLIP', ids: [t], dfc: true }, { t: 'CLONE', id: t, n: 1, dfc: true }, { t: 'CLONE', id: t, n: 1 });
  const [c1, c2] = idsOf(s, 'Grave Titan').filter(id => id !== t);
  assert.ok(s.cards[c1].flipped);
  assert.ok(!s.cards[c2].flipped);
  assert.deepEqual(reduce(s, { t: 'CLONE', id: 9999, n: 1 }), s);
});

function copier() {
  let s = withSeat(skipSetup(game([titan, zombie])), 1);
  s = castTop(run(s, { t: 'START_HORDE_TURN' }), 2);
  const t = idOf(s, 'Grave Titan'), z = idOf(s, 'Zombie'), w = s.seats.s1.zones.hand[0];   // a real card, not a token
  s = run(s, { t: 'MOVE', ids: [w], to: 'battlefield' });
  return { s, t, z, w };
}

test('COPY: a permanent takes another one\'s identity, keeps its counters, and gets its own back on leaving', () => {
  let { s, t, z, w } = copier();
  const was = { ...s.cards[w] };
  s = run(s, { t: 'COUNTER', ids: [w], d: 1 }, { t: 'TAP', ids: [w], v: true }, { t: 'COPY', id: w, of: t });
  const c = s.cards[w];
  assert.equal(c.name, 'Grave Titan');
  assert.equal(c.ref, s.cards[t].ref);
  assert.ok(c.creature && c.tapped && c.counters === 1 && c.owner === 's1' && !c.token);
  assert.deepEqual(c.copy, { ref: was.ref, name: was.name, creature: !!was.creature, spell: !!was.spell, cantAttack: !!was.cantAttack, flipped: false });
  s = run(s, { t: 'COPY', id: w, of: z });                            // copying again keeps the first identity
  assert.equal(s.cards[w].name, 'Zombie');
  assert.equal(s.cards[w].copy.name, was.name);
  s = run(s, { t: 'MOVE', ids: [w], to: 'hand' });
  assert.equal(s.cards[w].name, was.name);
  assert.equal(s.cards[w].ref, was.ref);
  assert.equal(s.cards[w].copy, undefined);
});

test('COPY with of null stops being a copy; refused for cards off the battlefield or itself', () => {
  let { s, t, w } = copier();
  const was = s.cards[w].name;
  s = run(s, { t: 'COPY', id: w, of: t }, { t: 'COPY', id: w, of: null });
  assert.equal(s.cards[w].name, was);
  assert.equal(s.cards[w].copy, undefined);
  assert.deepEqual(reduce(s, { t: 'COPY', id: w, of: w }), s);
  const hand = s.seats.s1.zones.hand[0];
  assert.deepEqual(reduce(s, { t: 'COPY', id: hand, of: t }), s);
  assert.deepEqual(reduce(s, { t: 'COPY', id: w, of: hand }), s);
});

test('COPY: the target\'s back face comes along when it is double-faced', () => {
  let { s, t, w } = copier();
  s = run(s, { t: 'FLIP', ids: [t], dfc: true }, { t: 'COPY', id: w, of: t, dfc: true });
  assert.ok(s.cards[w].flipped);
  s = run(s, { t: 'COPY', id: w, of: null });
  assert.ok(!s.cards[w].flipped);
});

test('seatEntries uses what a copy really is', () => {
  let { s, t, w } = copier();
  const before = seatEntries(s, 's1');
  s = run(s, { t: 'COPY', id: w, of: t });
  assert.deepEqual(seatEntries(s, 's1'), before);
});

test('a copy token of a copy shows what the copied card shows', () => {
  let { s, t, w } = copier();
  s = run(s, { t: 'COPY', id: w, of: t }, { t: 'CLONE', id: w, n: 1, owner: 's1' });
  const id = idsOf(s, 'Grave Titan').find(i => i !== t && i !== w);
  assert.equal(s.cards[id].ref, s.cards[t].ref);
  assert.equal(s.cards[id].copy, undefined);
});

test('a creature and the Aura token on it can be destroyed together', () => {
  let s = run(game([card('Bear', { creature: true })]), { t: 'MOVE', ids: [1], to: 'battlefield' }, { t: 'CREATE', ref: 'role', name: 'Role', n: 1, creature: false });
  const [bear, role] = s.zones.battlefield;
  s = run(s, { t: 'ATTACH', id: role, host: bear, aura: true });
  for (const a of [{ t: 'MOVE', ids: [bear, role], to: 'graveyard' }, { t: 'SBA', ids: [bear, role] }]) {
    const r = run(s, a);
    assert.deepEqual([r.zones.battlefield, r.zones.graveyard, r.cards[role]], [[], [bear], undefined]);
  }
});

test('a tapped creature can\'t be put on an attacker; one that already blocks may tap and stay', () => {
  let { s, t, w1, w2, w3 } = gang();
  s = run(s, { t: 'TAP', ids: [w3], v: true });
  const no = run(s, { t: 'BLOCK', ids: [t], v: true, by: w3 });
  assert.deepEqual(blockersOf(no.cards[t]), [w1, w2], 'nothing changes');
  assert.deepEqual(blockersOf(run(s, { t: 'BLOCK', ids: [t], v: true, by: w1, also: [w2, w3] }).cards[t]), [w1, w2]);
  s = run(s, { t: 'TAP', ids: [w1], v: true }, { t: 'TAP', ids: [w3], v: false }, { t: 'BLOCK', ids: [t], v: true, by: w1, also: [w2, w3] });
  assert.deepEqual(blockersOf(s.cards[t]), [w1, w2, w3]);
  noDangling(s);
});
