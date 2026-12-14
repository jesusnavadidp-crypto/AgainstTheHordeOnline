// The pile viewer's search (horde/js/ui/viewersearch.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesSearch, stillOnTop } from '../horde/js/ui/viewersearch.js';

const db = {
  bear: { name: 'Grizzly Bears', type: 'Creature — Bear', text: 'Trample' },
  jose: { name: 'Jötun Grunt', type: 'Creature — Giant Soldier', text: "Cumulative upkeep—Exile two cards from a single graveyard." },
  urza: { name: "Urza's Tower", type: 'Land — Urza’s Tower', text: '{T}: Add {C}.' },
  dfc: { name: 'Delver of Secrets // Insectile Aberration', type: 'Creature — Human Wizard', text: 'Transform at upkeep',
    back: { name: 'Insectile Aberration', type: 'Creature — Human Insect', text: 'Flying' } },
};
const c = (ref, extra = {}) => ({ ref, name: ref, ...extra });
const m = (card, q) => matchesSearch(db, card, q);

test('blank query matches everything', () => {
  assert.ok(m(c('bear'), ''));
  assert.ok(m(c('bear'), '   '));
  assert.ok(m(c('nothing'), undefined));
});

test('name, type and text', () => {
  assert.ok(m(c('bear'), 'grizz'));
  assert.ok(m(c('bear'), 'creature'));
  assert.ok(m(c('bear'), 'trample'));
  assert.ok(!m(c('bear'), 'flying'));
});

test('every word must match, in any order', () => {
  assert.ok(m(c('bear'), 'bears  trample'));
  assert.ok(m(c('bear'), 'trample grizzly'));
  assert.ok(!m(c('bear'), 'bears flying'));
});

test('ignores case, accents and curly apostrophes', () => {
  assert.ok(m(c('jose'), 'JOTUN'));
  assert.ok(m(c('jose'), 'jötun'));
  assert.ok(m(c('urza'), "urza's"));
  assert.ok(m(c('urza'), 'urza’s tower'));
  assert.ok(m(c('bear'), 'Grizzly'));
});

test('a double-faced card matches on both faces', () => {
  assert.ok(m(c('dfc'), 'insect'));
  assert.ok(m(c('dfc'), 'flying'));
  assert.ok(m(c('dfc'), 'delver'));
  assert.ok(m(c('dfc', { flipped: true }), 'delver'));
});

test('a face-down card matches only its label, not its hidden type or text', () => {
  const down = c('bear', { flipped: true });
  assert.ok(!m(down, 'trample'));
  assert.ok(!m(down, 'creature'));
  assert.ok(!m(down, 'grizzly'));
  assert.ok(m({ ...down, name: 'Mystery' }, 'mystery'));
});

test('a card missing from the db matches on its own name', () => {
  assert.ok(m(c('ghost', { name: 'Ghost Token' }), 'ghost'));
  assert.ok(!m(c('ghost', { name: 'Ghost Token' }), 'flying'));
});

test('look at the top N: a card put on the bottom, or moved away, is no longer shown; the rest are, in library order', () => {
  const top = [1, 2, 3], rest = [4, 5, 6];
  assert.deepEqual(stillOnTop(top, rest, [1, 2, 3, 4, 5, 6]), [1, 2, 3]);
  assert.deepEqual(stillOnTop(top, rest, [2, 3, 4, 5, 6, 1]), [2, 3]);
  assert.deepEqual(stillOnTop(top, rest, [3, 4, 5, 6, 1, 2]), [3]);
  assert.deepEqual(stillOnTop(top, rest, [2, 3, 4, 5, 6]), [2, 3]);                  // to the graveyard
  assert.deepEqual(stillOnTop(top, rest, [2, 1, 3, 4, 5, 6]), [2, 1, 3]);           // reordered on top
  assert.deepEqual(stillOnTop(top, rest, [9, 1, 2, 3, 4, 5, 6]), [1, 2, 3]);        // another card on top of them
  assert.deepEqual(stillOnTop(top, rest, [5, 6]), []);
  assert.deepEqual(stillOnTop([1, 2], [], [2, 1]), [2, 1]);                         // the whole library
});

test('look at the top N: a shuffle ends it, so it never tells where the cards went', () => {
  assert.equal(stillOnTop([1, 2], [3, 4, 5], [4, 1, 3, 2, 5]), null);
});
