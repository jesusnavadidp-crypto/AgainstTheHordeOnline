// The click model (what a left click does per zone and phase) and "Apply to all" copies of a stacked card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LONG_PRESS_MS, clickAction, pileClickAction } from '../horde/js/ui/clickrules.js';
import { DOUBLE_CLICK_MS } from '../horde/js/ui/keyrules.js';
import { allCopies, stackKey } from '../horde/js/copies.js';
import { card, game, idsOf, run } from './helpers.js';

const horde = (extra = {}) => ({ id: 1, ref: 'zombie', ...extra });
const mine = (extra = {}) => ({ id: 2, ref: 'bear', owner: 's1', ...extra });

test('left click on the battlefield taps or untaps, Horde or Survivor, in any phase', () => {
  for (const phase of ['setup', 'survivors', 'main', 'resolve', 'combat'])
    for (const c of [horde(), horde({ tapped: true }), mine(), mine({ tapped: true, attacking: true })])
      assert.equal(clickAction('battlefield', c, phase), 'tap', `${phase} ${JSON.stringify(c)}`);
});

test('a Horde attacker during combat: left click chooses its blockers; just marked as blocked, the menu', () => {
  assert.equal(clickAction('battlefield', horde({ attacking: true }), 'combat'), 'block');
  assert.equal(clickAction('battlefield', horde({ attacking: true, blocked: true }), 'combat'), 'menu');
  assert.equal(clickAction('battlefield', horde({ attacking: true, blocked: true, blockedBy: 2 }), 'combat'), 'block');   // change them
  // not combat (a leftover flag), or not the Horde's: an ordinary tap
  assert.equal(clickAction('battlefield', horde({ attacking: true }), 'main'), 'tap');
  assert.equal(clickAction('battlefield', mine({ attacking: true }), 'combat'), 'tap');
  // once the Survivors have attacked, theirs: the Horde's blockers
  assert.equal(clickAction('battlefield', mine({ attacking: true }), 'survivors', { blocks: true }), 'block');
  assert.equal(clickAction('battlefield', mine(), 'survivors', { blocks: true }), 'tap');
});

test('in the combat step a click on your creature sends it to attack, or brings it back', () => {
  assert.equal(clickAction('battlefield', mine(), 'survivors', { attack: true }), 'attack');
  assert.equal(clickAction('hand', mine(), 'survivors', { attack: true }), 'play');
});

test('left click plays a hand card (yours or the Horde\'s) and your commander; a card in an area asks how', () => {
  assert.equal(clickAction('hand', mine(), 'survivors'), 'play');
  assert.equal(clickAction('hand', horde(), 'main'), 'play');
  assert.equal(clickAction('command', mine(), 'survivors'), 'play');
  assert.equal(clickAction('area:1', mine(), 'survivors'), 'choose');
  assert.equal(clickAction('area:2', horde(), 'main'), 'choose');                // a Horde card in an area
});

test('the reveal, the stack, graveyards, exile and libraries open the menu on a left click', () => {
  for (const zone of ['reveal', 'stack', 'graveyard', 'exile', 'library'])
    for (const c of [horde(), mine()]) assert.equal(clickAction(zone, c, 'main'), 'menu', zone);
  assert.equal(clickAction('battlefield', undefined, 'main'), null);
});

test('piles: every pile opens on a click; the Horde library doesn\'t mill (M does)', () => {
  for (const p of ['library', 'graveyard', 'exile', 'S:s1:library', 'S:s1:graveyard']) assert.equal(pileClickAction(p), 'open');
});

test('a long press is longer than the double-click window', () => {
  assert.ok(LONG_PRESS_MS > DOUBLE_CLICK_MS);
});

/* all copies */
const db = { forest: { type: 'Basic Land — Forest' }, bear: { type: 'Creature — Bear' }, zombie: { type: 'Token Creature — Zombie' } };

test('all copies: every Horde token in the same state, the clicked one first, wherever its pile is', () => {
  let s = game([card('Spell')]);
  s = run(s, { t: 'CREATE', ref: 'zombie', name: 'Zombie', creature: true, n: 21 });
  const z = idsOf(s, 'Zombie');
  assert.deepEqual(allCopies(s, db, z[7]), [z[7], ...z.filter(i => i !== z[7])]);
  // a tapped one, one with a counter, one with an ability set by hand: each its own stack
  s = run(s, { t: 'TAP', ids: [z[0], z[1]], v: true }, { t: 'COUNTER', ids: [z[2]], d: 1 }, { t: 'KW', ids: [z[3]], kw: 'vigilance', on: true });
  assert.equal(allCopies(s, db, z[10]).length, 17);
  assert.deepEqual(allCopies(s, db, z[1]), [z[1], z[0]]);
  assert.deepEqual(allCopies(s, db, z[2]), [z[2]]);
  assert.deepEqual(allCopies(s, db, z[3]), [z[3]]);
});

test('all copies: other tokens, non-tokens, cards off the battlefield and attached cards are left out', () => {
  let s = game([card('Bear', { creature: true }), card('Bear', { creature: true })]);
  s = run(s, { t: 'CREATE', ref: 'zombie', name: 'Zombie', creature: true, n: 3 }, { t: 'CREATE', ref: 'rat', name: 'Rat', creature: true, n: 2 });
  const z = idsOf(s, 'Zombie'), bears = idsOf(s, 'Bear');
  assert.deepEqual(allCopies(s, db, z[0]), z);
  assert.deepEqual(allCopies(s, db, bears[0]), [bears[0]]);           // not a token: never stacked
  // a host and what's attached to it are drawn together, never in a stack
  s = run(s, { t: 'CREATE', ref: 'aura', name: 'Aura', creature: false, n: 1 });
  s = run(s, { t: 'ATTACH', id: idsOf(s, 'Aura')[0], host: z[1] });
  assert.deepEqual(allCopies(s, db, z[0]), [z[0], z[2]]);
  assert.deepEqual(allCopies(s, db, z[1]), [z[1]]);
  s = run(s, { t: 'MOVE', ids: [bears[1]], to: 'hand' });
  assert.deepEqual(allCopies(s, db, bears[1]), [bears[1]]);
  assert.deepEqual(allCopies(s, db, 999), []);
});

test('all copies on a Survivor board: tokens and lands, per lane and per board', () => {
  let s = game([card('Spell')]);
  s = run(s, { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'SEAT', seat: 's2', name: 'Bob' },
    { t: 'CREATE', ref: 'zombie', name: 'Zombie', creature: true, n: 2, owner: 's1' },
    { t: 'CREATE', ref: 'zombie', name: 'Zombie', creature: true, n: 2, owner: 's2' },
    { t: 'CREATE', ref: 'zombie', name: 'Zombie', creature: true, n: 2 });
  const [a1, a2, b1, b2] = idsOf(s, 'Zombie');
  assert.deepEqual(allCopies(s, db, a1), [a1, a2]);
  assert.deepEqual(allCopies(s, db, b2), [b2, b1]);
  // lands: a non-token Forest stacks on a Survivor board; one moved to another lane stands apart
  for (const id of [100, 101, 102]) { s.cards[id] = { id, ref: 'forest', name: 'Forest', owner: 's1', counters: 0 }; s.seats.s1.zones.battlefield.push(id); }
  assert.deepEqual(allCopies(s, db, 100), [100, 101, 102]);
  s = run(s, { t: 'LANE', ids: [102], lane: 'oth' });
  assert.deepEqual(allCopies(s, db, 101), [101, 100]);
  assert.equal(stackKey(db, s.cards[100], null), null);                // a Horde land doesn't stack
  assert.equal(stackKey(db, { ref: 'bear', counters: 0 }, 's1'), null); // nor a Survivor's non-token creature
});

test('stack keys: the Horde key is the one view.js has always used', () => {
  assert.equal(stackKey(db, { ref: 'zombie', token: true, counters: 0, tapped: false, attacking: false, blocked: false }, null), 'zombie|0|0|0|0|0|');
});

test('stack keys: a land that is really something else (a copy) stays out of the stack of real ones', () => {
  const land = { ref: 'forest', counters: 0, tapped: false, attacking: false, blocked: false };
  assert.notEqual(stackKey(db, { ...land, copy: { ref: 'vesuva' } }, 's1'), stackKey(db, land, 's1'));
  assert.equal(stackKey(db, { ...land, copy: { ref: 'vesuva' } }, 's1'), stackKey(db, { ...land, copy: { ref: 'vesuva' } }, 's1'));
});
