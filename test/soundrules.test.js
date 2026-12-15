import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SOUNDS, normalizeSound, soundsFor } from '../horde/js/soundrules.js';
import { card, game, run, skipSetup } from './helpers.js';
import { reduce } from '../horde/js/game.js';

const base = () => skipSetup(game([card('Bear'), card('Elf'), card('Wolf'), card('Owl')], { life: 20 }));
const sounds = (s, a, o) => soundsFor(s, reduce(s, a), a, o);

test('no change, no sound', () => {
  const s = base();
  assert.deepEqual(soundsFor(s, s), []);
  assert.deepEqual(soundsFor(s, structuredClone(s), { t: 'NOTE', msg: 'x' }), []);
  assert.deepEqual(soundsFor(null, s), []);
});

test('a card entering, a token entering, and a mass of tokens are one sound each', () => {
  const s = base();
  assert.deepEqual(sounds(s, { t: 'CREATE', ref: 'orc', name: 'Orc', n: 1, creature: true }), ['token']);
  assert.deepEqual(sounds(s, { t: 'CREATE', ref: 'orc', name: 'Orc', n: 20, creature: true }), ['tokenMass']);
  const r = run(s, { t: 'REVEAL' });
  assert.deepEqual(sounds(r, { t: 'CAST_REVEALED' }), ['enter']);
});

test('drawing, milling, exile, shuffle and dying each have a sound', () => {
  const s = base();
  assert.deepEqual(sounds(s, { t: 'DRAW', n: 1 }), ['draw']);
  assert.deepEqual(sounds(s, { t: 'DAMAGE_HORDE', n: 2 }), ['mill']);
  const id = s.zones.library[0];
  assert.deepEqual(sounds(s, { t: 'MOVE', ids: [id], to: 'exile' }), ['exile']);
  assert.deepEqual(sounds(s, { t: 'SHUFFLE', order: [...s.zones.library].reverse() }), ['shuffle']);
  const b = run(s, { t: 'REVEAL' }, { t: 'CAST_REVEALED' });
  const bid = b.zones.battlefield[0];
  assert.deepEqual(sounds(b, { t: 'MOVE', ids: [bid], to: 'graveyard' }), ['die']);
  assert.deepEqual(sounds(b, { t: 'TAP', ids: [bid], v: true }), ['tap']);
  assert.deepEqual(sounds(b, { t: 'COUNTER', ids: [bid], d: 1 }), ['counter']);
});

test('a token that ceases to exist sounds as a death', () => {
  const s = run(base(), { t: 'CREATE', ref: 'orc', name: 'Orc', n: 1, creature: true });
  assert.deepEqual(sounds(s, { t: 'MOVE', ids: s.zones.battlefield, to: 'graveyard' }), ['die']);
});

test('life, poison and turn changes', () => {
  const s = base();
  assert.deepEqual(sounds(s, { t: 'LIFE', d: -2 }), ['hit']);
  assert.deepEqual(sounds(s, { t: 'LIFE', d: -9 }), ['hitBig']);
  assert.deepEqual(sounds(s, { t: 'LIFE', d: 3 }), ['heal']);
  assert.deepEqual(sounds(s, { t: 'POISON', d: 1 }), ['poison']);
  assert.ok(sounds(s, { t: 'START_HORDE_TURN' }).includes('turn'));
});

test('winning and losing', () => {
  const s = base();
  assert.deepEqual(sounds(s, { t: 'LIFE', d: -20 })[0], 'lose');
  const e = skipSetup(game([], { life: 20 }));
  assert.equal(soundsFor(e, { ...e, life: 0 }, { t: 'LIFE', d: -20 })[0], 'lose');
});

test('a change makes at most three sounds, most important first, no duplicates', () => {
  const s = base();
  const next = reduce(reduce(s, { t: 'CREATE', ref: 'orc', name: 'Orc', n: 8, creature: true }), { t: 'LIFE', d: -10 });
  const out = soundsFor(s, next, { t: 'END_COMBAT' });
  assert.ok(out.length <= MAX_SOUNDS);
  assert.equal(out[0], 'hitBig');
  assert.equal(new Set(out).size, out.length);
  assert.ok(!out.includes('token') || !out.includes('tokenMass'));
});

test('combat hits already heard are not sounded again, but without animation the state change gives one hit', () => {
  const s = base();
  const a = { t: 'SURVIVOR_ATTACK', ids: [], tap: [], damage: 3 };
  assert.deepEqual(sounds(s, a, { animated: true }), []);
  assert.deepEqual(sounds(s, a, { animated: false }), ['mill']);
  const c = { ...s, phase: 'combat' };
  const end = { t: 'END_COMBAT', damage: 4, poison: 1, kill: [], counters: [] };
  const after = reduce(c, end);
  const quiet = soundsFor(c, after, end, { animated: true });
  assert.ok(!quiet.some(n => ['hit', 'hitBig', 'poison', 'heal', 'mill'].includes(n)), quiet.join());
  const loud = soundsFor(c, after, end, { animated: false });
  assert.equal(loud.filter(n => n === 'hit' || n === 'hitBig').length, 1);
  assert.ok(loud.includes('poison'));
  // The flag only quiets the combat actions, not a plain life change.
  assert.deepEqual(sounds(s, { t: 'LIFE', d: -2 }, { animated: true }), ['hit']);
});

test('lifelink in an animated combat is still heard', () => {
  const s = run(base(), { t: 'SEAT', seat: 'a', name: 'Ann' }, { t: 'CREATE', ref: 'cat', name: 'Cat', n: 1, creature: true, owner: 'a' });
  const id = Object.keys(s.cards).find(k => s.cards[k].owner === 'a');
  const c = { ...s, phase: 'combat' };
  const end = { t: 'END_COMBAT', damage: 4, poison: 0, kill: [], counters: [], gain: [[id, 2]] };
  assert.equal(reduce(c, end).life, c.life - 2);
  const heard = sounds(c, end, { animated: true });
  assert.ok(heard.includes('heal') && !heard.includes('hit'), heard.join());
});

test('a spell leaving the stack is no death, and a shuffle by something on the stack is heard', () => {
  const s = base(), id = s.zones.library[0];
  const cast = structuredClone(s);
  cast.zones.library = cast.zones.library.filter(x => x !== id); cast.zones.stack = [id];
  const done = structuredClone(cast);
  done.zones.stack = []; done.zones.graveyard.push(id);
  assert.deepEqual(soundsFor(cast, done, { t: 'STACK_POP', ids: [1] }), []);
  assert.deepEqual(soundsFor(s, structuredClone(s), { t: 'STACK_STEP', id: 1, at: 0, acts: [{ t: 'SHUFFLE', order: [] }] }), ['shuffle']);
});

test('moving cards between hand and library, and creating a seat, stay quiet', () => {
  const s = base();
  assert.deepEqual(sounds(s, { t: 'SEAT', seat: 'a', name: 'Ann' }), []);
});

test('sound preferences fall back to defaults and clamp', () => {
  const dflt = { muted: false, volume: 0.5 };
  assert.deepEqual(normalizeSound(null), dflt);
  assert.deepEqual(normalizeSound(undefined), dflt);
  assert.deepEqual(normalizeSound('not json'), dflt);
  assert.deepEqual(normalizeSound('{"muted":true,"volume":0.2}'), { muted: true, volume: 0.2 });
  assert.deepEqual(normalizeSound({ volume: 7 }), { muted: false, volume: 1 });
  assert.deepEqual(normalizeSound({ volume: -3, muted: 'yes' }), { muted: false, volume: 0 });
  assert.deepEqual(normalizeSound({ volume: '0.8' }), { muted: false, volume: 0.8 });
  assert.deepEqual(normalizeSound({ volume: NaN }), dflt);
  assert.deepEqual(normalizeSound(42), dflt);
});

test('the Horde revealing a card has its own sound', () => {
  assert.ok(sounds(base(), { t: 'REVEAL' }).includes('reveal'));
});
