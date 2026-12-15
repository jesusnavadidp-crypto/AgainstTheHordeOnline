// The reveal dialog's choices (ui/digrules.js): starting groups, moving cards, "keep revealing", and the DIG action it builds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canMore, digAction, isFresh, more, newDig, nudge, ordered, setDest, toggleCard } from '../horde/js/ui/digrules.js';
import { reduce, seatOf } from '../horde/js/game.js';
import { validAction } from '../horde/js/actions.js';
import { card, game, run, zoneOf } from './helpers.js';

const DB = {
  forest: { type: 'Basic Land — Forest', cmc: 0 }, bear: { type: 'Creature — Bear', cmc: 2 }, shock: { type: 'Instant', cmc: 1 },
  island: { type: 'Basic Land — Island', cmc: 0 }, ogre: { type: 'Creature — Ogre', cmc: 3 }, wrath: { type: 'Sorcery', cmc: 4 },
  plains: { type: 'Basic Land — Plains', cmc: 0 }, elf: { type: 'Creature — Elf', cmc: 1 },
};
// Horde library, top first: ids 1..8
const REFS = ['Forest', 'Bear', 'Shock', 'Island', 'Ogre', 'Wrath', 'Plains', 'Elf'];
const horde = () => game(REFS.map(n => card(n, ['Shock', 'Wrath'].includes(n) ? { spell: true } : {})));
// A Survivor 'ann' with the same library.
function seated() {
  const entries = REFS.map(n => ({ ref: n.toLowerCase(), name: n, type: 'card', section: 'main', ...(['Shock', 'Wrath'].includes(n) ? { spell: true } : {}) }));
  return run(game([card('Z')]), { t: 'SEAT', seat: 'ann', name: 'Ana' }, { t: 'SEAT_DECK', seat: 'ann', entries, order: entries.map((_, i) => i), hand: 0 });
}
const OPTS = ['top', 'bottom', 'random', 'hand', 'cast', 'graveyard', 'exile'];
const group = (label, to, options = OPTS) => ({ label, to, options });
const spec = (stop, start, found = group('Found', 'cast'), rest = group('The rest', 'random', OPTS.filter(o => o !== 'cast'))) =>
  ({ stop, open: true, start, hint: 'Pick.', found, rest });
const until = type => spec({ by: 'type', type }, 'hit');
const lib = (s, seat) => (seat ? seatOf(s, seat).zones.library : s.zones.library);
const shuf = l => [...l].reverse();               // a stand-in shuffle that is visible in the result

test('start "hit": the match is found, the cards before it are the rest, in library order', () => {
  const d = newDig(horde(), DB, null, 'Reveal until: creature', until('creature'));
  assert.deepEqual([d.ids, d.found, d.rest], [[1, 2], [2], [1]]);
  assert.deepEqual([d.foundTo, d.restTo, d.title, d.seat], ['cast', 'random', 'Reveal until: creature', null]);
});
test('start "hit" with no match: nothing found, the whole library is the rest', () => {
  const d = newDig(horde(), DB, null, 't', until('planeswalker'));
  assert.deepEqual([d.ids.length, d.found, d.rest.length], [8, [], 8]);
});
test('start "all" and "none"', () => {
  const s = horde();
  const all = newDig(s, DB, null, 'Scry 3', spec({ by: 'count', n: 3 }, 'all'));
  assert.deepEqual([all.ids, all.found, all.rest], [[1, 2, 3], [1, 2, 3], []]);
  const none = newDig(s, DB, null, 'Look', spec({ by: 'count', n: 3 }, 'none'));
  assert.deepEqual([none.found, none.rest], [[], [1, 2, 3]]);
});
test('an empty library gives no dialog', () => {
  const s = run(game([card('Z')]), { t: 'SEAT', seat: 'bob', name: 'Bob' });
  assert.equal(newDig(s, DB, 'bob', 't', until('land')), null);
});
test('a seat\'s dialog reads that seat\'s library', () => {
  const d = newDig(seated(), DB, 'ann', 't', until('creature'));
  assert.equal(d.seat, 'ann');
  assert.deepEqual(d.ids.map(id => d.found.includes(id)), [false, true]);
});

test('toggleCard moves a card to the end of the other group, either way, and ignores strangers', () => {
  const d = newDig(horde(), DB, null, 't', spec({ by: 'count', n: 3 }, 'all'));
  const a = toggleCard(d, 2);
  assert.deepEqual([a.found, a.rest], [[1, 3], [2]]);
  const b = toggleCard(a, 1);
  assert.deepEqual([b.found, b.rest], [[3], [2, 1]]);
  const c = toggleCard(b, 2);
  assert.deepEqual([c.found, c.rest], [[3, 2], [1]]);
  assert.equal(toggleCard(d, 99), d);
});

test('nudge swaps a card with its neighbour inside its group and stops at the ends', () => {
  const d = newDig(horde(), DB, null, 't', spec({ by: 'count', n: 4 }, 'all'));
  assert.deepEqual(nudge(d, 2, 1).found, [1, 3, 2, 4]);
  assert.deepEqual(nudge(d, 3, -1).found, [1, 3, 2, 4]);
  assert.equal(nudge(d, 1, -1), d);
  assert.equal(nudge(d, 4, 1), d);
  assert.equal(nudge(d, 99, 1), d);
  const e = toggleCard(toggleCard(d, 1), 4);                    // rest [1, 4]
  assert.deepEqual(nudge(e, 1, 1).rest, [4, 1]);
  assert.deepEqual(nudge(e, 1, 1).found, [2, 3]);
});

test('setDest takes only what the spec offers, for the named group', () => {
  const d = newDig(horde(), DB, null, 't', until('creature'));
  assert.equal(setDest(d, 'found', 'hand').foundTo, 'hand');
  assert.equal(setDest(d, 'rest', 'exile').restTo, 'exile');
  assert.equal(setDest(d, 'rest', 'cast'), d);                  // the rest can't be cast
  assert.equal(setDest(d, 'found', 'moon'), d);
  assert.equal(setDest(d, 'other', 'hand'), d);
  const one = newDig(horde(), DB, null, 't', spec({ by: 'count', n: 2 }, 'all', group('Keep', 'top', ['top']), group('Away', 'graveyard', ['graveyard'])));
  assert.equal(setDest(one, 'found', 'bottom'), one);
});

test('ordered: only the top and bottom of a library care about order', () => {
  assert.deepEqual(OPTS.filter(ordered), ['top', 'bottom']);
});

test('canMore: a search by type with cards left below; never for count or mana value', () => {
  const s = horde();
  assert.equal(canMore(s, DB, newDig(s, DB, null, 't', until('creature'))), true);
  assert.equal(canMore(s, DB, newDig(s, DB, null, 't', spec({ by: 'count', n: 2 }, 'all'))), false);
  assert.equal(canMore(s, DB, newDig(s, DB, null, 't', spec({ by: 'mv', max: 2 }, 'hit'))), false);
  assert.equal(canMore(s, DB, newDig(s, DB, null, 't', until('planeswalker'))), false);          // the whole library is out
  const last = newDig(s, DB, null, 't', until('creature'));
  assert.equal(canMore(s, DB, { ...last, ids: lib(s) }), false);                                    // nothing below
});
test('more reveals on to the next match: it joins found, the cards before it the rest; choices so far stay', () => {
  const s = horde();
  let d = setDest(newDig(s, DB, null, 't', until('creature')), 'found', 'hand');
  d = toggleCard(d, 1);                                                                             // found [2, 1], rest []
  const before = JSON.stringify(d);
  const m = more(s, DB, d);
  assert.deepEqual([m.ids, m.found, m.rest, m.foundTo], [[1, 2, 3, 4, 5], [2, 1, 5], [3, 4], 'hand']);
  assert.equal(JSON.stringify(d), before);
  const m2 = more(s, DB, m);
  assert.deepEqual([m2.ids, m2.found, m2.rest], [[1, 2, 3, 4, 5, 6, 7, 8], [2, 1, 5, 8], [3, 4, 6, 7]]);
  assert.equal(canMore(s, DB, m2), false);
});
test('more with no match left reveals the rest of the library as the rest', () => {
  const s = horde();
  const m = more(s, DB, newDig(s, DB, null, 't', until('land')));                                   // Forest, then Island
  assert.deepEqual([m.found, m.rest], [[1, 4], [2, 3]]);
  const m2 = more(s, DB, more(s, DB, m));
  assert.deepEqual([m2.found, m2.rest], [[1, 4, 7], [2, 3, 5, 6, 8]]);
  assert.equal(more(s, DB, m2), m2);
});

test('isFresh: true while the cards seen are the top of the library, false once it moved on', () => {
  const s = horde(), d = newDig(s, DB, null, 't', until('creature'));
  assert.equal(isFresh(s, d), true);
  assert.equal(isFresh(reduce(s, { t: 'MILL', n: 1 }), d), false);
  assert.equal(isFresh(run(s, { t: 'MOVE', ids: [2], to: 'hand' }), d), false);
  assert.equal(isFresh({ ...s, zones: { ...s.zones, library: [] } }, d), false);
  const sa = seated(), da = newDig(sa, DB, 'ann', 't', until('creature'));
  assert.equal(isFresh(sa, da), true);
  assert.equal(isFresh(reduce(sa, { t: 'SEAT_DRAW', seat: 'ann', n: 1 }), da), false);
});

test('digAction: shape, title, open flag and seat', () => {
  const s = horde();
  const a = digAction(s, DB, setDest(newDig(s, DB, null, 'Reveal until: creature', until('creature')), 'found', 'hand'), shuf);
  assert.deepEqual(a, { t: 'DIG', title: 'Reveal until: creature', open: true, piles: [{ ids: [2], to: 'hand' }, { ids: [1], to: 'library', pos: 'bottom' }] });
  const sa = seated(), b = digAction(sa, DB, newDig(sa, DB, 'ann', 'x'.repeat(80), until('creature')), shuf);
  assert.equal(b.seat, 'ann');
  assert.equal(b.title.length, 60);
  assert.equal(digAction(s, DB, newDig(s, DB, null, 't', { ...until('creature'), open: false }), shuf).open, false);
});
test('digAction: order inside a group is the group\'s order; the first id of a top pile is topmost', () => {
  const s = horde();
  let d = newDig(s, DB, null, 'Scry', spec({ by: 'count', n: 4 }, 'all', group('Keep', 'top', ['top', 'bottom']), group('Away', 'graveyard', ['graveyard'])));
  d = nudge(nudge(d, 1, 1), 1, 1);                              // found [2, 3, 1, 4]
  d = toggleCard(d, 4);
  assert.deepEqual(digAction(s, DB, d, shuf).piles, [{ ids: [2, 3, 1], to: 'library', pos: 'top' }, { ids: [4], to: 'graveyard' }]);
  const r = reduce(s, digAction(s, DB, d, shuf));
  assert.deepEqual(lib(r).slice(0, 4), [2, 3, 1, 5]);
  assert.equal(zoneOf(r, 4), 'graveyard');
});
test('digAction: random is the bottom with the ids shuffled by the function it was given', () => {
  const s = horde();
  const d = newDig(s, DB, null, 't', spec({ by: 'count', n: 3 }, 'none', group('F', 'hand'), group('R', 'random')));
  const seen = [];
  const a = digAction(s, DB, d, l => { seen.push(l); return [3, 1, 2]; });
  assert.deepEqual(seen, [[1, 2, 3]]);
  assert.deepEqual(a.piles, [{ ids: [3, 1, 2], to: 'library', pos: 'bottom' }]);
  assert.deepEqual(lib(reduce(s, a)).slice(-3), [3, 1, 2]);
  const e = digAction(s, DB, setDest(d, 'rest', 'exile'), () => assert.fail('no shuffle needed'));
  assert.deepEqual(e.piles, [{ ids: [1, 2, 3], to: 'exile' }]);
});
test('digAction: empty groups are left out', () => {
  const s = horde();
  const all = newDig(s, DB, null, 't', spec({ by: 'count', n: 2 }, 'all', group('F', 'hand'), group('R', 'bottom')));
  assert.deepEqual(digAction(s, DB, all, shuf).piles, [{ ids: [1, 2], to: 'hand' }]);
  const none = newDig(s, DB, null, 't', spec({ by: 'count', n: 2 }, 'none', group('F', 'hand'), group('R', 'bottom')));
  assert.deepEqual(digAction(s, DB, none, shuf).piles, [{ ids: [1, 2], to: 'library', pos: 'bottom' }]);
});
test('digAction: both groups to the top are one pile, found above the rest; same for the bottom', () => {
  const s = horde();
  let d = newDig(s, DB, null, 't', spec({ by: 'count', n: 4 }, 'all', group('F', 'top'), group('R', 'top')));
  d = toggleCard(toggleCard(d, 1), 3);                           // found [2, 4], rest [1, 3]
  assert.deepEqual(digAction(s, DB, d, shuf).piles, [{ ids: [2, 4, 1, 3], to: 'library', pos: 'top' }]);
  assert.deepEqual(lib(reduce(s, digAction(s, DB, d, shuf))).slice(0, 5), [2, 4, 1, 3, 5]);
  const b = setDest(setDest(d, 'found', 'bottom'), 'rest', 'bottom');
  assert.deepEqual(digAction(s, DB, b, shuf).piles, [{ ids: [2, 4, 1, 3], to: 'library', pos: 'bottom' }]);
  const mix = setDest(d, 'rest', 'bottom');
  assert.deepEqual(digAction(s, DB, mix, shuf).piles, [{ ids: [2, 4], to: 'library', pos: 'top' }, { ids: [1, 3], to: 'library', pos: 'bottom' }]);
});
test('digAction: "cast" for the Horde sends spells to the stack and the rest to the battlefield', () => {
  const s = horde();
  const d = newDig(s, DB, null, 'Cascade', spec({ by: 'count', n: 4 }, 'all'));                // Forest, Bear, Shock, Island
  const a = digAction(s, DB, d, shuf);
  assert.deepEqual(a.piles, [{ ids: [3], to: 'stack' }, { ids: [1, 2, 4], to: 'battlefield' }]);
  assert.ok(validAction(a));
  const r = reduce(s, a);
  assert.deepEqual([3, 1, 2, 4].map(id => zoneOf(r, id)), ['stack', 'battlefield', 'battlefield', 'battlefield']);
  assert.equal(lib(r).length, 4);
});
test('digAction: "cast" for a seat does the same: its spells go on the stack', () => {
  const s = seated(), ids = lib(s, 'ann').slice(0, 3);          // Forest, Bear, Shock
  const d = newDig(s, DB, 'ann', 'Discover', spec({ by: 'count', n: 3 }, 'all'));
  const a = digAction(s, DB, d, shuf);
  assert.deepEqual(a.piles, [{ ids: ids.slice(2), to: 'stack' }, { ids: ids.slice(0, 2), to: 'battlefield' }]);
  assert.ok(validAction(a));
  const r = reduce(s, a);
  assert.deepEqual(ids.map(id => seatOf(r, 'ann').zones.battlefield.includes(id)), [true, true, false]);
  assert.equal(lib(r, 'ann').length, 5);
});
test('digAction: a full cascade round trip through reduce', () => {
  const s = horde();
  const d = newDig(s, DB, null, 'Cascade', spec({ by: 'mv', max: 3 }, 'hit', group('Found', 'cast'), group('The rest', 'random', ['random', 'exile'])));
  assert.deepEqual([d.found, d.rest], [[2], [1]]);               // Forest is a land: not a hit; Bear (mv 2) is
  const a = digAction(s, DB, d, shuf);
  assert.ok(validAction(a));
  const r = reduce(s, a);
  assert.equal(zoneOf(r, 2), 'battlefield');
  assert.deepEqual(lib(r), [3, 4, 5, 6, 7, 8, 1]);
});
test('no function here changes the dialog it was given', () => {
  const s = horde();
  const d = newDig(s, DB, null, 't', until('creature'));
  const copy = JSON.stringify(d);
  toggleCard(d, 1); nudge(d, 1, 1); setDest(d, 'found', 'hand'); more(s, DB, d); digAction(s, DB, d, shuf); isFresh(s, d); canMore(s, DB, d);
  assert.equal(JSON.stringify(d), copy);
});
