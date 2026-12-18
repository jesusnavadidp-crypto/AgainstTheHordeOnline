// The Survivors' turn steps (STEP and what moves them) and the phase bar's rules (ui/phaserules.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hordeHp, reduce, status } from '../horde/js/game.js';
import { validAction } from '../horde/js/actions.js';
import { combatStep, clickable, path, survivorPrimary, track } from '../horde/js/ui/phaserules.js';
import { card, castTop, token, game, run, skipSetup } from './helpers.js';

const zombie = token('Zombie');
const titan = card('Grave Titan', { creature: true });

function withWall(s) {
  const entries = [{ ref: 'cmdr', name: 'Commander', section: 'commander' },
    ...Array.from({ length: 11 }, (_, i) => ({ ref: `c${i}`, name: 'Elf', section: 'main' }))];
  s = run(s, { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'SEAT_DECK', seat: 's1', entries, deckName: 'Elves' });
  return run(s, { t: 'CREATE', ref: 'wall', name: 'Wall', n: 1, creature: true, owner: 's1' });
}
// Survivors' turn 1 with a Wall, after the Horde's first turn (no combat damage).
function survivorsTurn() {
  let s = withWall(skipSetup(game([titan, zombie, zombie])));
  s = run(s, { t: 'START_HORDE_TURN' }, { t: 'BEGIN_COMBAT', ids: [] }, { t: 'END_COMBAT', damage: 0 });
  return { s, wall: s.seats.s1.zones.battlefield[0] };
}

test('END_COMBAT starts the Survivors in main 1; an old state without a step reads as main 1', () => {
  const { s } = survivorsTurn();
  assert.equal(s.phase, 'survivors');
  assert.equal(s.step, 'main1');
  const old = { ...s }; delete old.step;
  assert.equal(track(old).at, 'main1');
  assert.equal(reduce(old, { t: 'STEP', step: 'combat', from: 'main1' }).step, 'combat');
});

test('STEP moves through the steps, backwards too, and ignores a stale or wrong press', () => {
  let { s } = survivorsTurn();
  s = run(s, { t: 'STEP', step: 'combat', from: 'main1' });
  assert.equal(s.step, 'combat');
  assert.equal(run(s, { t: 'STEP', step: 'main2', from: 'main1' }).step, 'combat', 'from does not match: ignored');
  s = run(s, { t: 'STEP', step: 'main2', from: 'combat' });
  assert.equal(s.step, 'main2');
  s = run(s, { t: 'STEP', step: 'combat', from: 'main2' });   // an extra combat
  s = run(s, { t: 'STEP', step: 'main1', from: 'combat' });
  assert.equal(s.step, 'main1');
  assert.equal(run(s, { t: 'STEP', step: 'bogus', from: 'main1' }).step, 'main1');
});

test('STEP does nothing outside the Survivors\' turn', () => {
  const s = skipSetup(game([titan]));
  assert.equal(run(s, { t: 'STEP', step: 'combat', from: 'main1' }).step, undefined);
});

test('marking a Survivor attacker moves to combat; leaving combat takes attackers back out', () => {
  let { s, wall } = survivorsTurn();
  s = run(s, { t: 'ATTACK', ids: [wall], v: true });
  assert.equal(s.step, 'combat');
  assert.ok(s.cards[wall].attacking);
  s = run(s, { t: 'STEP', step: 'main2', from: 'combat' });
  assert.equal(s.step, 'main2');
  assert.ok(!s.cards[wall].attacking);
});

test('SURVIVOR_ATTACK moves to main 2; END_SURVIVOR_TURN works from any step and clears it', () => {
  let { s, wall } = survivorsTurn();
  s = run(s, { t: 'ATTACK', ids: [wall], v: true }, { t: 'SURVIVOR_ATTACK', ids: [wall], tap: [wall], damage: 1 });
  assert.equal(s.step, 'main2');
  for (const step of ['main1', 'combat', 'main2']) {
    const t = reduce({ ...survivorsTurn().s, step }, { t: 'END_SURVIVOR_TURN' });
    assert.equal(t.phase, 'horde-ready');
    assert.equal(t.step, undefined);
  }
  s = run(s, { t: 'END_SURVIVOR_TURN' }, { t: 'START_HORDE_TURN' }, { t: 'BEGIN_COMBAT', ids: [] }, { t: 'END_COMBAT', damage: 0 });
  assert.equal(s.step, 'main1', 'the next Survivors turn starts again in main 1');
});

test('Horde attackers marked with ATTACK do not touch the step', () => {
  let s = skipSetup(game([titan]));
  s = run(s, { t: 'START_HORDE_TURN' }, { t: 'REVEAL' }, { t: 'CAST_REVEALED' });
  s = run(s, { t: 'ATTACK', ids: [s.zones.battlefield[0]], v: true });
  assert.equal(s.step, undefined);
});

test('STEP validation', () => {
  assert.ok(validAction({ t: 'STEP', step: 'combat', from: 'main1' }));
  for (const bad of [{ t: 'STEP' }, { t: 'STEP', step: 'draw', from: 'main1' }, { t: 'STEP', step: 'blocks', from: 'combat' }, { t: 'STEP', step: 'main2', from: 'blocks' }, { t: 'STEP', step: 'combat', from: 'upkeep' },
    { t: 'STEP', step: 'combat' }, { t: 'STEP', step: 7, from: 'main1' }, { t: 'STEP', step: '__proto__', from: 'main1' }])
    assert.ok(!validAction(bad), JSON.stringify(bad));
});

test('track: the steps of every phase', () => {
  const g = skipSetup(game([titan, zombie]));
  const ids = t => t.steps.map(x => x.id);
  const setup = track(game([titan]));
  assert.equal(setup.title, 'Setup turn 1 of 3');
  assert.deepEqual(ids(setup), ['untap', 'draw', 'main1', 'combat', 'main2', 'end']);
  assert.equal(setup.at, 'main1');
  assert.equal(track(reduce(game([titan]), { t: 'END_SURVIVOR_TURN', setupLeft: 3 })).title, 'Setup turn 2 of 3');
  const hordeAt = (phase, extra = {}) => track({ ...g, phase, ...extra });
  assert.deepEqual(ids(hordeAt('horde-ready')), ['untap', 'reveal', 'spells', 'main', 'combat', 'end']);
  assert.equal(hordeAt('horde-ready').title, 'Horde turn 1');
  assert.deepEqual(['horde-ready', 'horde', 'resolve', 'main', 'combat'].map(p => hordeAt(p).at), ['untap', 'reveal', 'spells', 'main', 'combat']);
  const sv = track({ ...g, phase: 'survivors', turn: 3, step: 'combat' });
  assert.deepEqual(ids(sv), ['untap', 'draw', 'main1', 'combat', 'main2', 'end']);
  assert.equal(sv.side, 'survivors');
  assert.equal(sv.title, 'Survivors turn 3');
  assert.equal(sv.at, 'combat');
  assert.equal(hordeAt('main').side, 'horde');
});

const T = (kind, turn, at) => track(kind === 'horde'
  ? { phase: { untap: 'horde-ready', reveal: 'horde', spells: 'resolve', main: 'main', combat: 'combat' }[at], turn: at === 'untap' ? turn - 1 : turn }
  : kind === 'setup' ? { phase: 'setup', setupLeft: 4 - turn, step: at } : { phase: 'survivors', turn, step: at });
const stops = (a, b) => path(a, b).map(x => `${x.kind}:${x.at}`);

test('path: small moves walk stop by stop, across sides too', () => {
  assert.deepEqual(stops(T('horde', 2, 'reveal'), T('horde', 2, 'main')), ['horde:spells', 'horde:main']);
  assert.deepEqual(stops(T('horde', 2, 'combat'), T('survivors', 2, 'main1')),
    ['horde:end', 'survivors:untap', 'survivors:draw', 'survivors:main1']);
  assert.deepEqual(stops(T('survivors', 2, 'main2'), T('horde', 3, 'untap')), ['survivors:end', 'horde:untap']);
  assert.deepEqual(stops(T('survivors', 2, 'main1'), T('survivors', 2, 'main2')), ['survivors:combat', 'survivors:main2']);
  assert.deepEqual(stops(T('horde', 2, 'main'), T('horde', 2, 'spells')), ['horde:spells'], 'backwards walks back');
  assert.deepEqual(stops(T('setup', 1, 'main2'), T('setup', 2, 'main1')), ['setup:end', 'setup:untap', 'setup:draw', 'setup:main1']);
  assert.deepEqual(stops(T('setup', 3, 'main2'), T('horde', 1, 'untap')), ['setup:end', 'horde:untap']);
  assert.equal(path(T('horde', 2, 'main'), T('horde', 2, 'main')).length, 0);
});

test('path: a big jump, or no earlier bar, goes straight there', () => {
  assert.deepEqual(stops(null, T('horde', 5, 'main')), ['horde:main']);
  assert.deepEqual(stops(T('horde', 5, 'main'), T('setup', 1, 'main1')), ['setup:main1']);
  assert.deepEqual(stops(T('horde', 2, 'main'), T('horde', 6, 'reveal')), ['horde:reveal']);
});

test('clickable: which steps a player may click', () => {
  const g = skipSetup(game([titan, zombie]));
  const can = (phase, extra, busy, reveal) => [...clickable({ ...g, phase, ...extra }, busy, reveal)].sort();
  assert.deepEqual(can('setup'), ['combat', 'end', 'main2']);
  assert.deepEqual(can('survivors', { step: 'main1' }), ['combat', 'end', 'main2']);
  assert.deepEqual(can('survivors', { step: 'combat' }), ['end', 'main1', 'main2']);
  assert.deepEqual(can('survivors', { step: 'blocks' }), ['main2'], 'only on to the damage');
  assert.deepEqual(can('survivors', {}), ['combat', 'end', 'main2'], 'old state: main 1');
  assert.deepEqual(can('horde-ready'), ['reveal']);
  assert.deepEqual(can('horde'), []);
  assert.deepEqual(can('resolve', { stack: [{ id: 1 }] }), []);
  assert.deepEqual(can('resolve'), ['main']);
  assert.deepEqual(can('main'), ['combat']);
  assert.deepEqual(can('combat'), ['end']);
  assert.deepEqual(can('survivors', { step: 'main1' }, true), [], 'nothing while the Horde plays');
  assert.deepEqual(can('survivors', { step: 'main1' }, false, true), [], 'nothing while a reveal waits');
});

test('survivorPrimary: the main button follows the steps', () => {
  assert.equal(survivorPrimary('main1', 0, true), 'combat');
  assert.equal(survivorPrimary(undefined, 0, true), 'combat');
  assert.equal(survivorPrimary('combat', 0, true), 'main2');
  assert.equal(survivorPrimary('main2', 0, true), 'end');
  for (const n of [0, 2]) assert.equal(survivorPrimary('blocks', n, n > 0), 'damage');
  for (const st of ['main1', 'combat', 'main2']) assert.equal(survivorPrimary(st, 2, true), 'attack', 'attackers: attack from any step');
  for (const st of ['main1', 'combat', 'main2']) assert.equal(survivorPrimary(st, 0, false), 'end', 'no creatures: just end');
});

test('setup turns are full turns: Survivors can attack, and each one starts again in main 1', () => {
  let s = withWall(game([titan, zombie, zombie]));
  const wall = s.seats.s1.zones.battlefield[0], lib = s.zones.library.length;
  s = run(s, { t: 'STEP', step: 'combat', from: 'main1' });
  assert.equal(s.step, 'combat');
  s = run(s, { t: 'STEP', step: 'main1', from: 'combat' }, { t: 'ATTACK', ids: [wall], v: true });
  assert.equal(s.step, 'combat', 'marking an attacker moves to combat');
  s = run(s, { t: 'SURVIVOR_ATTACK', ids: [wall], tap: [wall], damage: 2 });
  assert.equal(s.step, 'main2');
  assert.equal(s.zones.library.length, lib - 2, 'the damage mills the Horde');
  s = run(s, { t: 'END_SURVIVOR_TURN', setupLeft: 3 });
  assert.equal(s.phase, 'setup');
  assert.equal(s.step, 'main1');
  assert.ok(!s.cards[wall].tapped, 'untaps for the next turn');
});

test('ending a turn takes marked attackers back out; milling the whole Horde in setup wins', () => {
  let s = withWall(game([titan, zombie]));
  const wall = s.seats.s1.zones.battlefield[0];
  assert.equal(status(s), null);
  let t = { ...s, setupLeft: 1 };
  t = run(t, { t: 'ATTACK', ids: [wall], v: true }, { t: 'END_SURVIVOR_TURN', setupLeft: 1 });
  assert.equal(t.phase, 'horde-ready');
  assert.ok(!t.cards[wall].attacking);
  s = run(s, { t: 'ATTACK', ids: [wall], v: true }, { t: 'SURVIVOR_ATTACK', ids: [wall], tap: [wall], damage: 9 });
  assert.equal(status(s), 'win');
});

test('combat has its own steps: attackers, blockers, damage', () => {
  assert.equal(combatStep({ phase: 'combat' }), 'blockers');
  assert.equal(combatStep({ phase: 'combat' }, true), 'damage');
  assert.equal(combatStep({ phase: 'survivors', step: 'combat' }), 'attackers');
  assert.equal(combatStep({ phase: 'setup', step: 'main1' }, true), 'damage');         // attacking straight from a main phase
  assert.equal(combatStep({ phase: 'survivors', step: 'blocks' }), 'blockers');
  assert.equal(combatStep({ phase: 'survivors', step: 'blocks' }, true), 'damage');
  assert.equal(combatStep({ phase: 'survivors', step: 'main1' }), null);
  assert.equal(combatStep({ phase: 'main' }), null);
});

test('damage that takes the Horde\'s last card ends the game, whatever it still has in play; the rest shows below zero', () => {
  const s = castTop(run(skipSetup(game([titan, zombie, zombie, zombie])), { t: 'START_HORDE_TURN' }), 1);
  assert.equal(hordeHp(s), 3);
  const hit = run(s, { t: 'DAMAGE_HORDE', n: 10 });
  assert.equal(status(hit), 'win');
  assert.equal(hordeHp(hit), -7);
  assert.equal(hordeHp(run(hit, { t: 'DAMAGE_HORDE', n: 2 })), -9);
  assert.equal(status(run(s, { t: 'DAMAGE_HORDE', n: 3 })), 'win', 'exactly lethal');
  assert.equal(status(run(s, { t: 'DAMAGE_HORDE', n: 2 })), null);
  assert.equal(status(run(s, { t: 'MILL', n: 3 })), null, 'milled, not damaged: its creatures fight on');
  const back = run(hit, { t: 'MOVE', ids: [hit.zones.battlefield[0]], to: 'library' });                // cards put back
  assert.deepEqual([status(back), hordeHp(back)], [null, 1]);
  const { overkill, ...old } = s;                                                                      // saved before this existed
  assert.equal(overkill, null);
  assert.equal(status(old), null);
});

test('Horde life goes first; damage over 500 is allowed', () => {
  const s = run(skipSetup(game([zombie, zombie], { hordeLife: true })), { t: 'DAMAGE_HORDE', n: 936 });
  assert.deepEqual([s.hordeLife, hordeHp(s), status(s)], [0, -914, 'win']);
  assert.ok(validAction({ t: 'DAMAGE_HORDE', n: 936 }));
  assert.ok(!validAction({ t: 'MILL', n: 936 }));
});

test('the end step waits in the turn, and the turn ends from it', () => {
  let s = withWall(game([titan]));
  s = run(s, { t: 'STEP', step: 'end', from: 'main1' });
  assert.equal(s.step, 'end');
  assert.equal(track(s).at, 'end');
  s = run(s, { t: 'END_SURVIVOR_TURN', setupLeft: 3 });
  assert.equal(s.step, 'main1');
  assert.equal(s.setupLeft, 2);
});
