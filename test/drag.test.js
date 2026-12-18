// Drag and drop (ui/droprules.js): what dropping cards on each place does, which drops are refused,
// and how many cards a press on a pile picks up. The plans are run through the reducer to check where cards land.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAG_PX, dropPlan, nextCount, pileSource } from '../horde/js/ui/droprules.js';
import { validAction } from '../horde/js/actions.js';
import { card, game, idOf, run, zoneOf } from './helpers.js';

const db = {
  bear: { type: 'Creature — Bear' }, forest: { type: 'Basic Land — Forest' }, zombie: { type: 'Creature — Zombie' },
  shock: { type: 'Instant' }, sword: { type: 'Artifact — Equipment' }, wall: { type: 'Creature — Wall' },
};
const ME = 's1';
// A Horde library (top first) and two Survivors: Ann (me) and Bob. Ann holds a Bear, a Forest and a Sword.
function table() {
  let s = game([card('Zombie', { creature: true }), card('Wall', { creature: true }), card('Shock', { spell: true }), card('Zombie', { creature: true })]);
  s = run(s, { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'SEAT', seat: 's2', name: 'Bob' });
  for (const [id, ref, name, owner, zone] of [[100, 'bear', 'Bear', 's1', 'hand'], [101, 'forest', 'Forest', 's1', 'library'], [102, 'sword', 'Sword', 's1', 'hand'],
    [103, 'bear', 'Bear', 's2', 'battlefield'], [104, 'bear', 'Bear', 's1', 'graveyard']]) {
    s.cards[id] = { id, ref, name, owner, creature: ref === 'bear', counters: 0, tapped: false };
    s.seats[owner].zones[zone].push(id);
  }
  return s;
}
const H = zone => ({ seat: null, zone });              // a Horde zone
const S = (zone, seat = ME, extra = {}) => ({ seat, zone, ...extra });
// Run a plan's steps through the reducer, playing `cast` steps as castIds does.
function apply(s, plan) {
  assert.ok(plan?.ok, JSON.stringify(plan));
  for (const st of plan.steps) {
    if (st.cast) {
      const spells = st.cast.filter(id => s.cards[id].spell), perms = st.cast.filter(id => !spells.includes(id));
      if (spells.length) s = run(s, { t: 'MOVE', ids: spells, to: 'stack' });
      if (perms.length) s = run(s, { t: 'MOVE', ids: perms, to: 'battlefield' });
    } else {
      assert.ok(validAction(st.a), `a room accepts ${JSON.stringify(st.a)}`);
      s = run(s, st.a);
    }
  }
  return s;
}
const where = (s, id) => `${s.cards[id]?.owner || 'horde'}:${zoneOf(s, id)}`;

test('piles: a press picks up the top N (the number selector), top card first; library cards stay hidden', () => {
  const s = run(table(), { t: 'MILL', n: 2 });
  const lib = s.zones.library, gy = s.zones.graveyard;
  assert.deepEqual(pileSource(s, 'library', 1, ME), { ids: [lib[0]], zone: 'library', seat: null, max: 2, hidden: true });
  assert.deepEqual(pileSource(s, 'library', 5, ME).ids, lib);                       // never more than the pile holds
  assert.deepEqual(pileSource(s, 'graveyard', 2, ME).ids, [gy[1], gy[0]]);           // the graveyard's top is its last card
  assert.equal(pileSource(s, 'graveyard', 0, ME).ids.length, 1);                     // an empty or odd number counts as 1
  assert.equal(pileSource(s, 'exile', 1, ME), null);                                 // empty
  assert.deepEqual(pileSource(s, 'S:s1:library', 3, ME).ids, [101]);                 // your own library
  assert.equal(pileSource(s, 'S:s1:library', 1, 's2'), null);                        // someone else's library is private
  assert.equal(pileSource(s, 'S:s2:hand', 1, ME), null);                             // so is their hand
  assert.equal(pileSource(s, 'S:s1:graveyard', 1, 's2').hidden, false);              // graveyards are public
});

test('the count while dragging: wheel or +/− steps it, a digit sets it, always 1…max', () => {
  assert.equal(nextCount(1, 5, { d: 1 }), 2);
  assert.equal(nextCount(5, 5, { d: 1 }), 5);
  assert.equal(nextCount(1, 5, { d: -1 }), 1);
  assert.equal(nextCount(1, 5, { digit: 3 }), 3);
  assert.equal(nextCount(1, 5, { digit: 9 }), 5);
  assert.equal(nextCount(4, 5, { digit: 0 }), 1);
  assert.ok(DRAG_PX <= 5);
});

test('the top card of the Horde library: into the Horde hand, exile, graveyard (a mill), the battlefield, the bottom', () => {
  const s = table(), top = s.zones.library[0], two = pileSource(s, 'library', 2, ME).ids;
  assert.equal(where(apply(s, dropPlan(s, db, [top], H('hand'), ME)), top), 'horde:hand');
  assert.equal(where(apply(s, dropPlan(s, db, [top], H('exile'), ME)), top), 'horde:exile');
  const mill = dropPlan(s, db, two, H('graveyard'), ME);
  assert.deepEqual(mill.steps, [{ a: { t: 'MILL', n: 2 } }]);
  assert.equal(mill.label, 'Mill 2');
  assert.equal(where(apply(s, dropPlan(s, db, [top], H('battlefield'), ME)), top), 'horde:battlefield');
  const bottom = apply(s, dropPlan(s, db, [top], { ...H('library'), pos: 'bottom' }, ME));
  assert.equal(bottom.zones.library.at(-1), top);
  assert.equal(dropPlan(s, db, [top], H('library'), ME), null);                       // back on top: nothing to do
});

test('a Horde spell dropped on the battlefield is cast (to the stack), as P does', () => {
  const s = table(), shock = idOf(s, 'Shock');
  const plan = dropPlan(s, db, [shock], H('battlefield'), ME);
  assert.deepEqual(plan.steps, [{ cast: [shock] }]);
  assert.equal(where(apply(s, plan), shock), 'horde:stack');
});

test('a Horde card into your hand goes to a new area of yours (you may play it), with a note', () => {
  const s = table(), top = s.zones.library[0];
  const plan = dropPlan(s, db, [top], S('hand'), ME);
  assert.deepEqual(plan.steps, [{ a: { t: 'AREA', ids: [top], seat: ME } }]);
  assert.match(plan.note, /new area/);
  const t = apply(s, plan);
  assert.equal(where(t, top), 's1:area:1');
  assert.equal(t.areas[1].name, 'Exile 1');
  // dropped on "New area" itself: the same, without the note
  assert.equal(where(apply(s, dropPlan(s, db, [top], S('newarea'), ME)), top), 's1:area:1');
});

test('onto your board: a Horde card comes under your control, in its own lane wherever it was dropped', () => {
  const s = table(), top = s.zones.library[0];
  const plan = dropPlan(s, db, [top], S('battlefield', ME, { lane: 'oth' }), ME);
  assert.equal(plan.label, 'Onto your battlefield');
  const t = apply(s, plan);
  assert.equal(where(t, top), 's1:battlefield');
  assert.ok(!t.cards[top].lane);                                                       // automatic: a Zombie is a creature
  assert.equal(plan.lane, 'cre');
  assert.equal(t.cards[top].orig, null);                                              // the Horde still owns it
  // then dragged to the Horde's battlefield: given back
  const back = dropPlan(t, db, [top], H('battlefield'), ME);
  assert.equal(back.label, 'Give to the Horde');
  assert.equal(where(apply(t, back), top), 'horde:battlefield');
});

test('playing from off the battlefield always lands in the automatic lane, whatever lane was dropped on', () => {
  const s = table();
  for (const from of [100, 102]) {                                                   // a Bear and a Sword from the hand
    const auto = from === 100 ? 'cre' : 'oth';
    for (const lane of ['cre', 'land', 'oth', null]) {
      const p = dropPlan(s, db, [from], S('battlefield', ME, { lane }), ME);
      assert.deepEqual(p.steps, [{ cast: [from] }], `${from} on ${lane}`);
      assert.equal(p.lane, auto);
    }
  }
  // a card from the graveyard or the library too
  assert.deepEqual(dropPlan(s, db, [104], S('battlefield', ME, { lane: 'land' }), ME).steps, [{ cast: [104] }]);
  assert.deepEqual(dropPlan(s, db, [101], S('battlefield', ME, { lane: 'cre' }), ME).steps, [{ cast: [101] }]);
  // gaining control of a battlefield permanent keeps the lane it was dropped on, and no lane is promised before
  const t = run(s, { t: 'MOVE', ids: [103], to: 'battlefield' });
  const take = dropPlan(t, db, [103], S('battlefield', ME, { lane: 'oth' }), ME);
  assert.equal(take.label, 'Gain control');
  assert.equal(take.steps[1].a.lane, 'oth');
  assert.equal(take.lane, undefined);
});

test('your cards: play from hand into a lane, move between lanes, library to hand, graveyard to exile', () => {
  let s = table();
  const lane = dropPlan(s, db, [100], S('battlefield', ME, { lane: 'cre' }), ME);
  assert.deepEqual(lane.steps, [{ cast: [100] }]);                                    // its own lane: no LANE step
  s = apply(s, lane);
  assert.equal(where(s, 100), 's1:battlefield');
  const oth = dropPlan(s, db, [100], S('battlefield', ME, { lane: 'oth' }), ME);
  assert.deepEqual(oth.steps, [{ a: { t: 'LANE', ids: [100], lane: 'oth' } }]);
  assert.equal(dropPlan(s, db, [100], S('battlefield', ME, { lane: 'cre' }), ME), null);
  assert.equal(where(apply(s, dropPlan(s, db, [101], S('hand'), ME)), 101), 's1:hand');
  assert.equal(where(apply(s, dropPlan(s, db, [104], S('exile'), ME)), 104), 's1:exile');
  assert.equal(dropPlan(s, db, [104], S('graveyard'), ME), null);                    // already there
});

test('another player\'s hand, library and command zone are theirs only; their board and piles are public', () => {
  const s = table();
  for (const zone of ['hand', 'library', 'command']) {
    const p = dropPlan(s, db, [100], S(zone, 's2'), ME);
    assert.equal(p.ok, false, zone);
    assert.match(p.why, /Only Bob can/);
  }
  // your Bear onto Bob's board: from your hand it enters under his control; from your board, he gains control
  assert.equal(dropPlan(s, db, [100], S('battlefield', 's2'), ME).label, "Onto Bob's battlefield");
  const t = apply(s, dropPlan(s, db, [100], S('battlefield'), ME));
  const give = dropPlan(t, db, [100], S('battlefield', 's2'), ME);
  assert.equal(give.label, 'Give to Bob');
  assert.equal(where(apply(t, give), 100), 's2:battlefield');
  // Bob's Bear onto your board: you gain control; into his graveyard: it goes there
  assert.equal(dropPlan(s, db, [103], S('battlefield'), ME).label, 'Gain control');
  assert.equal(where(apply(s, dropPlan(s, db, [103], S('graveyard', 's2'), ME)), 103), 's2:graveyard');
});

test('cards go to their owner\'s graveyard or exile; hidden zones refuse other owners\' cards', () => {
  const s = table(), top = s.zones.library[0];
  // your card on the Horde's graveyard: your graveyard, with a note
  const gy = dropPlan(s, db, [100], H('graveyard'), ME);
  assert.match(gy.note, /owner's graveyard/);
  assert.equal(where(apply(s, gy), 100), 's1:graveyard');
  // a Horde card on your exile: the Horde's exile
  assert.equal(where(apply(s, dropPlan(s, db, [top], S('exile'), ME)), top), 'horde:exile');
  // refused: your card into the Horde's hand or library, a Horde card into your library, Bob's card into your hand
  assert.match(dropPlan(s, db, [100], H('hand'), ME).why, /your hand/);
  assert.match(dropPlan(s, db, [100], H('library'), ME).why, /your library/);
  assert.match(dropPlan(s, db, [top], S('library'), ME).why, /Horde card/);
  assert.match(dropPlan(s, db, [103], S('hand'), ME).why, /Bob's card/);
  // your own card into a new area of yours: fine (areas take anyone's cards)
  assert.equal(dropPlan(s, db, [100], S('newarea'), ME).ok, true);
  // a card someone took goes home: your Bear that Bob controls, dropped on your hand
  const t = apply(s, dropPlan(s, db, [100], S('battlefield', 's2'), ME));
  assert.equal(where(apply(t, dropPlan(t, db, [100], S('hand'), ME)), 100), 's1:hand');
});

test('onto a card: an Equipment attaches (played first from hand), a permanent moves beside it', () => {
  let s = table();
  s = apply(s, dropPlan(s, db, [100], S('battlefield'), ME));
  const att = dropPlan(s, db, [102], { ...S('battlefield'), card: 100 }, ME);
  assert.equal(att.label, 'Attach to Bear');
  assert.deepEqual(att.steps.map(st => st.cast ? 'cast' : st.a.t), ['cast', 'ATTACH']);
  s = apply(s, att);
  assert.equal(s.cards[102].attachedTo, 100);
  // the Horde's cards on the battlefield: a drop on another one reorders
  s = run(s, { t: 'REVEAL' }, { t: 'REVEAL' }, { t: 'CAST_REVEALED' });
  const [z, w] = s.zones.battlefield;
  const ord = dropPlan(s, db, [z], { ...H('battlefield'), card: w, after: true }, ME);
  assert.deepEqual(ord.steps, [{ a: { t: 'ORDER', ids: [z], target: w, after: true } }]);
  assert.deepEqual(apply(s, ord).zones.battlefield, [w, z]);
  // a Horde creature dropped on your Bear: no reorder across sides, it changes control instead
  assert.equal(dropPlan(s, db, [z], { ...S('battlefield'), card: 100 }, ME).label, 'Gain control');
});

test('several cards drop together (a pile or a stack), and a revealed card can\'t be dragged', () => {
  let s = table();
  const ids = pileSource(s, 'library', 3, ME).ids;
  const t = apply(s, dropPlan(s, db, ids, H('exile'), ME));
  assert.deepEqual(t.zones.exile.sort(), [...ids].sort());
  s = run(s, { t: 'REVEAL' });
  assert.equal(dropPlan(s, db, [s.zones.reveal[0]], H('graveyard'), ME).ok, false);
  assert.equal(dropPlan(s, db, [], H('graveyard'), ME), null);
});

test('dropping on your own board before you have a seat sits you down first', () => {
  const s = game([card('Zombie', { creature: true })]);
  const plan = dropPlan(s, db, [s.zones.library[0]], S('battlefield', 'local'), 'local');
  assert.equal(plan.needSeat, 'local');
  const t = apply(run(s, { t: 'SEAT', seat: 'local', name: 'You' }), plan);
  assert.equal(where(t, s.zones.library[0]), 'local:battlefield');
});

test('a card dropped on another in your hand goes next to it', () => {
  const s = table(), hand = s.seats.s1.zones.hand, [a, b] = hand;
  assert.deepEqual(apply(s, dropPlan(s, db, [a], S('hand', ME, { card: b, after: true }), ME)).seats.s1.zones.hand, [b, a]);
  assert.deepEqual(apply(s, dropPlan(s, db, [b], S('hand', ME, { card: a, after: false }), ME)).seats.s1.zones.hand, [b, a]);
  assert.equal(dropPlan(s, db, [a], S('hand', ME, { card: a }), ME), null, 'on itself: nothing');
  assert.equal(dropPlan(s, db, [a], S('hand'), ME), null);
});
