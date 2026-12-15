// DIG: cards off the top of a library go where the player chose, in one step (cascade, scry, "reveal until").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce, seatOf } from '../horde/js/game.js';
import { refusal, validAction } from '../horde/js/actions.js';
import { card, game, run, token, zoneOf } from './helpers.js';

const names = ['A', 'B', 'C', 'D', 'E', 'F'];
const horde = (entries = names.map(n => card(n))) => game(entries);
const lib = s => s.zones.library;
const lastLog = s => s.log.at(-1).msg;
const dig = (s, piles, extra = {}) => reduce(s, { t: 'DIG', piles, ...extra });
// A Survivor 'ann' with the library A..F (top first) and an empty hand.
function seated() {
  const entries = names.map(n => ({ ref: n.toLowerCase(), name: n, type: 'card', section: 'main' }));
  return run(game([card('Z')]), { t: 'SEAT', seat: 'ann', name: 'Ana' },
    { t: 'SEAT_DECK', seat: 'ann', entries, order: entries.map((_, i) => i), hand: 0 });
}

test('top piles: the first id listed is topmost; bottom piles: the first id is nearest the top of them', () => {
  const s = horde(), [a, b, c, d] = lib(s);
  const r = dig(s, [{ ids: [b, a], to: 'library', pos: 'top' }, { ids: [d, c], to: 'library', pos: 'bottom' }]);
  const rest = lib(s).slice(4);
  assert.deepEqual(lib(r), [b, a, ...rest, d, c]);
  assert.ok(validAction({ t: 'DIG', piles: [{ ids: [1], to: 'library', pos: 'top' }] }));
});

test('several piles at once: an earlier top pile lies above a later one, and each goes to its zone', () => {
  const s = horde(), [a, b, c, d, e] = lib(s);
  const r = dig(s, [
    { ids: [a], to: 'library', pos: 'top' }, { ids: [b], to: 'library', pos: 'top' },
    { ids: [c], to: 'battlefield' }, { ids: [d], to: 'graveyard' }, { ids: [e], to: 'exile' },
  ]);
  assert.deepEqual(lib(r).slice(0, 2), [a, b]);
  assert.equal(zoneOf(r, c), 'battlefield');
  assert.equal(zoneOf(r, d), 'graveyard');
  assert.equal(zoneOf(r, e), 'exile');
  assert.equal(lib(r).length, 6 - 3);
});

test('a stale, repeated or non-top set of ids changes nothing and logs nothing', () => {
  const s = horde(), [a, b, c] = lib(s);
  const top = [{ ids: [a, b], to: 'library', pos: 'bottom' }];
  for (const piles of [
    [{ ids: [a, c], to: 'graveyard' }],                        // not the top 2
    [{ ids: [b], to: 'graveyard' }],                           // not the top 1
    [{ ids: [a, a], to: 'graveyard' }],                        // repeated
    [{ ids: [a], to: 'graveyard' }, { ids: [a], to: 'exile' }],
    [{ ids: [9999], to: 'graveyard' }],                        // unknown card
    [{ ids: lib(s).concat(lib(s)), to: 'graveyard' }],         // more than the library
  ]) assert.deepEqual(dig(s, piles), s);
  assert.deepEqual(dig(s, top, { seat: 'nobody' }), s);        // unknown seat
  const moved = run(s, { t: 'MILL', n: 1 });                   // the library changed meanwhile
  assert.deepEqual(dig(moved, top), moved);
});

test('the input state is not mutated', () => {
  const s = horde(), copy = structuredClone(s), [a, b] = lib(s);
  dig(s, [{ ids: [a], to: 'hand' }, { ids: [b], to: 'library', pos: 'bottom' }], { open: true });
  assert.deepEqual(s, copy);
});

test('Horde tokens survive going back to the library and to the hand, and cease to exist in the graveyard', () => {
  const s = horde([token('Zombie'), token('Rat'), token('Imp'), card('A')]);
  const [z, r, i] = lib(s);
  const x = dig(s, [{ ids: [z], to: 'library', pos: 'bottom' }, { ids: [r], to: 'hand' }, { ids: [i], to: 'graveyard' }]);
  assert.equal(zoneOf(x, z), 'library');
  assert.equal(x.zones.library.at(-1), z);
  assert.equal(zoneOf(x, r), 'hand');
  assert.ok(!x.cards[i], 'a token milled ceases to exist');
  assert.ok(!dig(s, [{ ids: [z, r, i], to: 'exile' }]).cards[z]);
});

test('a Survivor library: its own top cards, hand, bottom, and a stack of its own', () => {
  const s = seated(), [a, b, c, d] = seatOf(s, 'ann').zones.library;
  const r = dig(s, [{ ids: [a], to: 'hand' }, { ids: [b], to: 'stack' }, { ids: [c], to: 'graveyard' }, { ids: [d], to: 'library', pos: 'bottom' }], { seat: 'ann' });
  const zs = seatOf(r, 'ann').zones;
  assert.deepEqual(zs.hand, [a]);
  assert.deepEqual(zs.stack, [b]);
  assert.deepEqual(r.stack.map(x => [x.card, x.owner]), [[b, 'ann']]);
  assert.deepEqual(zs.graveyard, [c]);
  assert.equal(zs.library.at(-1), d);
  assert.equal(zs.library.length, 3);
  assert.deepEqual(r.zones, s.zones, 'the Horde is untouched');
  assert.deepEqual(dig(s, [{ ids: [lib(s)[0]], to: 'hand' }], { seat: 'ann' }), s, 'the Horde\'s ids are not that library\'s top');
});

test('Horde: stack puts a card on the stack, and a card entering the battlefield is like MOVE from the library', () => {
  const s = horde(), [a, b] = lib(s);
  const r = dig(s, [{ ids: [a], to: 'stack' }, { ids: [b], to: 'battlefield' }]);
  assert.equal(zoneOf(r, a), 'stack');
  const m = reduce(s, { t: 'MOVE', ids: [b], to: 'battlefield' });
  assert.deepEqual(r.cards[b], m.cards[b]);
  assert.equal(r.cards[b].enteredTurn, r.turn);
  const t = seated(), [x] = seatOf(t, 'ann').zones.library;
  const u = dig(t, [{ ids: [x], to: 'battlefield' }], { seat: 'ann' });
  assert.deepEqual(u.cards[x], reduce(t, { t: 'MOVE', ids: [x], to: 'battlefield' }).cards[x]);
  assert.equal(u.cards[x].enteredS, u.sTurn);
});

test('log: open names every revealed card and the destinations', () => {
  const s = horde([card('Forest'), card('Bear'), card('Elk')]), [f, b, e] = lib(s);
  const r = dig(s, [{ ids: [b], to: 'battlefield' }, { ids: [f, e], to: 'library', pos: 'bottom' }], { title: 'Cascade', open: true });
  assert.equal(lastLog(r), "Cascade (the Horde's library): revealed Forest, Bear, Elk. Bear → the battlefield; Forest, Elk → the bottom of the library.");
  assert.match(lastLog(dig(s, [{ ids: [f, b, e], to: 'graveyard' }], { open: true })), /^Library \(/);
});

test('log: a seat shows its name', () => {
  const s = seated(), [a] = seatOf(s, 'ann').zones.library;
  assert.match(lastLog(dig(s, [{ ids: [a], to: 'exile' }], { seat: 'ann', title: 'Cascade', open: true })), /^Cascade \(Ana's library\): revealed A\. A → exile\.$/);
});

test('log: with open false a hidden card is never named (library, a Survivor\'s hand), a public one is', () => {
  const s = seated(), [a, b, c] = seatOf(s, 'ann').zones.library;
  const m = lastLog(dig(s, [{ ids: [a, b], to: 'library', pos: 'bottom' }, { ids: [c], to: 'graveyard' }], { seat: 'ann', title: 'Scry' }));
  assert.equal(m, "Scry (Ana's library): 2 cards → the bottom of Ana's library; C → the graveyard.");
  const h = lastLog(dig(s, [{ ids: [a], to: 'hand' }, { ids: [b], to: 'library', pos: 'top' }], { seat: 'ann' }));
  assert.ok(!/[AB]\b(?! cards)/.test(h.replace(/^Library \(Ana's library\)/, '')) && !h.includes('revealed'), h);
  assert.equal(h, "Library (Ana's library): 1 card → Ana's hand; 1 card → the top of Ana's library.");
  const hs = horde(), [x, y] = lib(hs);
  const l = lastLog(dig(hs, [{ ids: [x, y], to: 'library', pos: 'top' }]));
  assert.equal(l, "Library (the Horde's library): 2 cards → the top of the library.");
  assert.ok(!/[AB]\b/.test(l.replace('Library', '')));
});

test('validation: good and bad piles; only a seat\'s own player may dig its library', () => {
  const good = { t: 'DIG', title: 'x', open: true, seat: 'local', piles: [{ ids: [1, 2], to: 'library', pos: 'top' }, { ids: [3], to: 'stack' }] };
  assert.ok(validAction(good));
  const p = { ids: [1], to: 'hand' };
  for (const bad of [
    { ...good, piles: [] }, { ...good, piles: 'x' }, { ...good, piles: Array(9).fill(p) },
    { ...good, piles: [{ ids: [], to: 'hand' }] }, { ...good, piles: [{ ids: ['1'], to: 'hand' }] },
    { ...good, piles: [{ ids: [1], to: 'library' }] }, { ...good, piles: [{ ids: [1], to: 'library', pos: 'middle' }] },
    { ...good, piles: [{ ids: [1], to: 'hand', pos: 'top' }] }, { ...good, piles: [{ ids: [1], to: 'reveal' }] },
    { ...good, piles: [{ ids: [1], to: '__proto__' }] }, { ...good, piles: [{ ...p, extra: 1 }] },
    { ...good, piles: [Object.create({ ids: [1], to: 'hand' })] }, { ...good, piles: [null] },
    { ...good, piles: [{ ids: Array(5001).fill(1), to: 'hand' }] },
    { ...good, piles: [{ ids: Array(3000).fill(1), to: 'hand' }, { ids: Array(3000).fill(2), to: 'hand' }] },
    { ...good, title: 'x'.repeat(61) }, { ...good, open: 'yes' }, { ...good, seat: '__proto__' },
    { t: 'DIG' },
  ]) assert.ok(!validAction(bad), JSON.stringify(bad));
  const s = horde();
  assert.match(refusal(s, good, 'other'), /another player's library/);
  assert.equal(refusal(s, good, 'local'), null);
  assert.equal(refusal(s, { ...good, seat: undefined }, 'other'), null);
  assert.equal(refusal(s, { t: 'DIG', piles: good.piles }, 'other'), null);
});

test('a search that finds nothing in a very large library is still accepted', () => {
  const ids = Array.from({ length: 900 }, (_, i) => i + 1);
  assert.ok(validAction({ t: 'DIG', open: true, piles: [{ ids, to: 'library', pos: 'bottom' }] }));
});
