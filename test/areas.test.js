// Drop areas: named piles of cards on a board (the Horde's or a Survivor's). Made by dropping cards on
// "New area", renamed by clicking the name, gone once empty. Cards keep their owner and can be played.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AREA_NAME_MAX, areasOf, cleanAreaName, defaultAreaName, upgrade } from '../horde/js/game.js';
import { ACTIONS, refusal, validAction } from '../horde/js/actions.js';
import { areaTargets, dropPlan, pileSource } from '../horde/js/ui/droprules.js';
import { clickAction, playChoices, toTurn } from '../horde/js/ui/clickrules.js';
import { face, isFaceDown } from '../horde/js/rules.js';
import { cardKeyWorks } from '../horde/js/ui/keyrules.js';
import { card, game, run, zoneOf } from './helpers.js';

const db = { zombie: { type: 'Creature — Zombie' }, bear: { type: 'Creature — Bear' }, shock: { type: 'Instant' } };
const ME = 's1';
// A Horde library of five Zombies and a Shock, and two Survivors: Ann (me) and Bob, who holds a Bear.
function table() {
  let s = game([...Array(5)].map(() => card('Zombie', { creature: true })).concat(card('Shock', { spell: true })));
  s = run(s, { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'SEAT', seat: 's2', name: 'Bob' });
  s.cards[100] = { id: 100, ref: 'bear', name: 'Bear', owner: 's1', creature: true, counters: 0, tapped: false };
  s.seats.s1.zones.hand.push(100);
  return s;
}
const top = (s, n) => s.zones.library.slice(0, n);
const where = (s, id) => `${s.cards[id]?.owner || 'horde'}:${zoneOf(s, id)}`;
// Run a drop plan's steps through the reducer (every step must be one a room accepts).
function apply(s, plan) {
  assert.ok(plan?.ok, JSON.stringify(plan));
  for (const st of plan.steps) {
    if (st.cast) { s = run(s, { t: 'MOVE', ids: st.cast, to: 'battlefield' }); continue; }      // played as castIds does (no spells here)
    assert.ok(validAction(st.a), JSON.stringify(st.a));
    s = run(s, st.a);
  }
  return s;
}

test('dropping cards on "New area" makes an area on that board holding them', () => {
  const s = table(), ids = top(s, 3);
  const plan = dropPlan(s, db, ids, { seat: ME, zone: 'newarea' }, ME);
  assert.equal(plan.label, 'New area');
  assert.deepEqual(plan.steps, [{ a: { t: 'AREA', ids, seat: ME } }]);
  const t = apply(s, plan);
  assert.deepEqual(areasOf(t, ME).map(a => [a.id, a.name, a.side]), [[1, 'Exile 1', ME]]);
  assert.deepEqual(t.seats.s1.zones['area:1'], ids);
  for (const id of ids) assert.equal(where(t, id), 's1:area:1');
  assert.equal(t.nextArea, 2);
  assert.match(t.log.at(-1).msg, /Exile 1 \(Ann's area\)/);
  // the Horde's own board: no seat in the action
  const h = apply(s, dropPlan(s, db, ids, { seat: null, zone: 'newarea' }, ME));
  assert.deepEqual(areasOf(h, null).map(a => a.name), ['Exile 1']);
  assert.deepEqual(h.zones['area:1'], ids);
});

test('default names: "Exile N" from an exile or a library top, else "Area N", the next free number on that board', () => {
  let s = table();
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: ME });
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: ME });
  assert.deepEqual(areasOf(s, ME).map(a => a.name), ['Exile 1', 'Exile 2']);
  s = run(s, { t: 'AREA', ids: [100], seat: ME });                            // from a hand
  assert.equal(areasOf(s, ME).at(-1).name, 'Area 1');
  s = run(s, { t: 'MOVE', ids: top(s, 1), to: 'exile' });
  s = run(s, { t: 'AREA', ids: [s.zones.exile[0]], seat: ME });             // from the Horde's exile
  assert.equal(areasOf(s, ME).at(-1).name, 'Exile 3');
  // numbers count per board: the Horde's first is Exile 1 again
  s = run(s, { t: 'AREA', ids: top(s, 1) });
  assert.deepEqual(areasOf(s, null).map(a => a.name), ['Exile 1']);
  // a freed number is used again
  const ex1 = s.seats.s1.zones['area:1'][0];
  s = run(s, { t: 'MOVE', ids: [ex1], to: 'graveyard' });
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: ME });
  assert.equal(areasOf(s, ME).at(-1).name, 'Exile 1');
  assert.equal(defaultAreaName(s, ME, 'battlefield'), 'Area 2');
});

test('dropping on an area adds to it, labelled "To <name>"; dropping it where it is does nothing', () => {
  let s = table();
  s = run(s, { t: 'AREA', ids: top(s, 2), seat: ME });
  const more = top(s, 2);
  const plan = dropPlan(s, db, more, { seat: ME, zone: 'area:1' }, ME);
  assert.equal(plan.label, 'To Exile 1');
  assert.deepEqual(plan.steps, [{ a: { t: 'AREA', ids: more, area: 1 } }]);
  s = apply(s, plan);
  assert.equal(s.seats.s1.zones['area:1'].length, 4);
  assert.equal(areasOf(s, ME).length, 1);
  assert.equal(dropPlan(s, db, more, { seat: ME, zone: 'area:1' }, ME), null);
  // an area's pile: its newest cards are on top
  assert.deepEqual(pileSource(s, 'S:s1:area:1', 2, ME).ids, [more[1], more[0]]);
});

test('renaming: trimmed, at most 24 characters, empty or unchanged keeps the old name, logged', () => {
  let s = table();
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: ME });
  s = run(s, { t: 'AREA_NAME', area: 1, name: '   Suspended   ' });
  assert.equal(s.areas[1].name, 'Suspended');
  assert.match(s.log.at(-1).msg, /Exile 1 renamed Suspended/);
  s = run(s, { t: 'AREA_NAME', area: 1, name: 'x'.repeat(40) });
  assert.equal(s.areas[1].name.length, AREA_NAME_MAX);
  const was = s.areas[1].name, logs = s.log.length;
  s = run(s, { t: 'AREA_NAME', area: 1, name: '   ' });
  assert.equal(s.areas[1].name, was);
  assert.equal(s.log.length, logs);
  assert.equal(cleanAreaName(' Two\n lines '), 'Two lines');
  assert.ok(validAction({ t: 'AREA_NAME', area: 1, name: 'Suspended' }));
});

test('an area that loses its last card disappears', () => {
  let s = table();
  s = run(s, { t: 'AREA', ids: top(s, 2), seat: ME });
  const [a, b] = s.seats.s1.zones['area:1'];
  s = run(s, { t: 'MOVE', ids: [a], to: 'battlefield' });
  assert.ok(s.areas[1]);
  s = run(s, { t: 'MOVE', ids: [b], to: 'graveyard' });
  assert.equal(s.areas[1], undefined);
  assert.ok(!('area:1' in s.seats.s1.zones));
  // moving every card into another area empties the first
  s = run(s, { t: 'AREA', ids: top(s, 1) });
  s = run(s, { t: 'AREA', ids: top(s, 1) });
  const [x, y] = areasOf(s, null);
  s = run(s, { t: 'AREA', ids: s.zones[x.key], area: y.id });
  assert.deepEqual(areasOf(s, null).map(a => a.name), [y.name]);
});

test('cards keep their owner: a Horde card leaving your area goes to the Horde\'s graveyard; tokens stay while in an area', () => {
  let s = table();
  const [z] = top(s, 1);
  s = run(s, { t: 'AREA', ids: [z], seat: ME });
  assert.equal(s.cards[z].owner, ME);
  assert.equal(s.cards[z].orig, null);                                      // the Horde owns it
  s = run(s, { t: 'MOVE', ids: [z], to: 'graveyard' });
  assert.equal(where(s, z), 'horde:graveyard');
  // your card in the Horde's area goes back to your graveyard
  s = run(s, { t: 'AREA', ids: [100] });
  assert.equal(where(s, 100), 'horde:area:' + areasOf(s, null)[0].id);
  s = run(s, { t: 'MOVE', ids: [100], to: 'graveyard' });
  assert.equal(where(s, 100), 's1:graveyard');
  // a token survives in an area, and ceases to exist once it leaves for a graveyard
  s = run(s, { t: 'CREATE', ref: 'zombie', name: 'Zombie', creature: true, n: 1 });
  const tok = s.zones.battlefield.at(-1);
  s = run(s, { t: 'AREA', ids: [tok], seat: ME });
  assert.ok(s.cards[tok]);
  s = run(s, { t: 'MOVE', ids: [tok], to: 'graveyard' });
  assert.equal(s.cards[tok], undefined);
});

test('permissions: only a Survivor fills or renames their own areas; anyone manages the Horde\'s', () => {
  let s = table();
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: 's2' });
  s = run(s, { t: 'AREA', ids: top(s, 1) });
  const bobs = areasOf(s, 's2')[0], horde = areasOf(s, null)[0];
  // drag and drop says why
  assert.match(dropPlan(s, db, top(s, 1), { seat: null, zone: bobs.key }, ME).why, /Only Bob/);
  assert.match(dropPlan(s, db, top(s, 1), { seat: 's2', zone: 'newarea' }, ME).why, /Only Bob/);
  assert.equal(dropPlan(s, db, top(s, 1), { seat: null, zone: horde.key }, ME).ok, true);
  assert.equal(dropPlan(s, db, top(s, 1), { seat: null, zone: 'newarea' }, ME).ok, true);
  // and a room refuses the action itself
  assert.match(refusal(s, { t: 'AREA', ids: top(s, 1), area: bobs.id }, ME), /another player/);
  assert.match(refusal(s, { t: 'AREA', ids: top(s, 1), seat: 's2' }, ME), /another player/);
  assert.match(refusal(s, { t: 'AREA_NAME', area: bobs.id, name: 'Mine' }, ME), /another player/);
  assert.match(refusal(s, { t: 'TAKE', ids: top(s, 1), seat: 's2', to: 'stolen' }, ME), /another player/);
  assert.equal(refusal(s, { t: 'AREA', ids: top(s, 1), area: bobs.id }, 's2'), null);
  assert.equal(refusal(s, { t: 'AREA_NAME', area: horde.id, name: 'Ours' }, ME), null);
  assert.equal(refusal(s, { t: 'AREA', ids: top(s, 1) }, ME), null);
  assert.equal(refusal(s, { t: 'AREA', ids: top(s, 1), seat: ME }, ME), null);
});

test('play from an area: a click or P asks how; dropped on a battlefield it plays, onto the area board\'s battlefield (spells of the Horde to the stack)', () => {
  let s = table();
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: ME });
  const [z] = s.seats.s1.zones['area:1'];
  assert.equal(clickAction('area:1', s.cards[z], 'survivors'), 'choose');
  assert.ok(cardKeyWorks('p', 'area:1', true) && cardKeyWorks('p', 'area:1', false));
  // dropped on your battlefield: played (it stays the Horde's card, under your control)
  s = apply(s, dropPlan(s, db, [z], { seat: ME, zone: 'battlefield' }, ME));
  assert.equal(where(s, z), 's1:battlefield');
  assert.equal(s.cards[z].orig, null);
  // a Horde area's card dropped on the Horde's battlefield is cast
  let h = table();
  h = run(h, { t: 'AREA', ids: top(h, 1) });
  const [hz] = h.zones['area:1'];
  assert.equal(dropPlan(h, db, [hz], { seat: null, zone: 'battlefield' }, ME).label, 'Cast it');
});

test('old saved games: a seat\'s "Exiled by you" cards become an area of that name; old actions still land there', () => {
  let s = table();
  const ids = top(s, 2);
  // a game saved before areas: cards in seats.s1.zones.stolen, no s.areas
  s.zones.library = s.zones.library.filter(id => !ids.includes(id));
  for (const id of ids) Object.assign(s.cards[id], { owner: 's1', orig: null });
  s.seats.s1.zones.stolen = [...ids];
  s.seats.s2.zones.stolen = [];
  delete s.areas; delete s.nextArea;
  const u = upgrade(s);
  assert.notEqual(u, s);
  assert.ok(s.seats.s1.zones.stolen, 'the saved state is left as it was');
  assert.deepEqual(areasOf(u, 's1').map(a => a.name), ['Exiled by you']);
  assert.deepEqual(u.seats.s1.zones['area:1'], ids);
  assert.ok(!('stolen' in u.seats.s1.zones) && !('stolen' in u.seats.s2.zones));
  assert.equal(upgrade(u), u, 'an up-to-date state is left alone');
  // the reducer brings it up to date too, on any action
  const r = run(s, { t: 'NOTE', msg: 'hi' });
  assert.deepEqual(r.seats.s1.zones['area:1'], ids);
  assert.equal(zoneOf(r, ids[0]), 'area:1');
  // an old client's "exile the top for me" goes into that area, or makes it
  const old = { t: 'TAKE', ids: top(s, 1), seat: 's1', to: 'stolen' };
  assert.ok(validAction(old));
  const r2 = run(s, old);
  assert.equal(r2.seats.s1.zones['area:1'].length, 3);
  const r3 = run(table(), { t: 'TAKE', ids: top(table(), 1), seat: 's1', to: 'stolen' });
  assert.deepEqual(areasOf(r3, 's1').map(a => a.name), ['Exiled by you']);
  // an old MOVE into 'stolen' does nothing (it used to fall into a graveyard)
  assert.equal(zoneOf(run(table(), { t: 'MOVE', ids: top(table(), 1), to: 'stolen' }), top(table(), 1)[0]), 'library');
});

test('a Survivor loading a new deck sends every borrowed card in their areas home, and the areas go', () => {
  let s = table();
  const ids = top(s, 3);
  s = run(s, { t: 'AREA', ids, seat: ME }, { t: 'SEAT_DECK', seat: ME, entries: [], hand: 0 });
  for (const id of ids) assert.equal(where(s, id), 'horde:graveyard');
  assert.deepEqual(areasOf(s, ME), []);
});

test('area actions: listed, accepted when well formed, refused when not', () => {
  for (const t of ['AREA', 'AREA_NAME']) assert.ok(ACTIONS.has(t), t);
  for (const a of [{ t: 'AREA', ids: [1, 2] }, { t: 'AREA', ids: [1], seat: 's1' }, { t: 'AREA', ids: [1], area: 3 },
    { t: 'AREA', ids: [1], seat: 's1', name: 'Suspended' }, { t: 'AREA_NAME', area: 2, name: '' }])
    assert.ok(validAction(a), JSON.stringify(a));
  for (const a of [{ t: 'AREA' }, { t: 'AREA', ids: [1], area: 0 }, { t: 'AREA', ids: [1], area: '1' }, { t: 'AREA', ids: [1], seat: '__proto__' },
    { t: 'AREA_NAME', name: 'x' }, { t: 'AREA_NAME', area: 1 }, { t: 'AREA_NAME', area: 1, name: 'x'.repeat(201) }, { t: 'AREA_NAME', area: 1, name: 5 }])
    assert.ok(!validAction(a), JSON.stringify(a));
  // an area id that isn't one does nothing
  const s = table();
  assert.deepEqual(run(s, { t: 'AREA', ids: top(s, 1), area: 9 }).zones.library, s.zones.library);
  assert.deepEqual(run(s, { t: 'AREA', ids: top(s, 1), area: 'constructor' }).zones.library, s.zones.library);
});

/* playing from an area: the chooser (owner's playtest, 2026-11-29) */
const dfcDb = { ...db, wolf: { type: 'Creature — Human Werewolf', name: 'Village Wolf // Howling Wolf', power: '2', toughness: '2', back: { name: 'Howling Wolf', type: 'Creature — Werewolf', power: '4', toughness: '4' } } };
// What playAs (cards.js) sends: a FLIP for the cards the wrong way up, then the play (castIds: a MOVE here).
function playAs(s, ids, flipped) {
  const turn = toTurn(ids.map(id => s.cards[id]), flipped);
  const acts = [...(turn.length ? [{ t: 'FLIP', ids: turn, dfc: !!dfcDb[s.cards[turn[0]].ref]?.back }] : []), { t: 'MOVE', ids, to: 'battlefield' }];
  for (const a of acts) assert.ok(validAction(a), JSON.stringify(a));
  return run(s, ...acts);
}

test('the chooser is offered for cards in an area only (hand, commander, battlefield keep their own click)', () => {
  const c = { id: 1, ref: 'zombie' };
  for (const zone of ['area:1', 'area:7']) assert.equal(clickAction(zone, c, 'main'), 'choose');
  assert.equal(clickAction('hand', c, 'main'), 'play');
  assert.equal(clickAction('command', { ...c, owner: 's1' }, 'survivors'), 'play');
  assert.equal(clickAction('battlefield', c, 'main'), 'tap');
  assert.equal(clickAction('exile', c, 'main'), 'menu');
});

test('the chooser: Play, then Play transformed for a double-faced card, else Play face down', () => {
  const one = playChoices(db.zombie, { id: 1, ref: 'zombie' });
  assert.deepEqual(one.map(x => [x.label, x.flipped]), [['Play', false], ['Play face down', true]]);
  assert.equal(one[0].kbd, 'P');                                              // P again plays it face up
  const two = playChoices(dfcDb.wolf, { id: 2, ref: 'wolf' });
  assert.deepEqual(two.map(x => [x.label, x.flipped, x.hint]), [['Play', false, undefined], ['Play transformed', true, 'Howling Wolf']]);
  assert.ok(!two.some(x => x.how === 'down'));                                // a double-faced card can't also go face down
  assert.deepEqual(playChoices(db.zombie, null), []);
});

test('play face down from an area: enters face down, a nameless 2/2, in one FLIP + play', () => {
  let s = table();
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: ME });
  const [z] = s.seats.s1.zones['area:1'];
  s = playAs(s, [z], true);
  assert.equal(where(s, z), 's1:battlefield');
  assert.ok(isFaceDown(db, s.cards[z]));
  assert.deepEqual([face(db, s.cards[z]).power, face(db, s.cards[z]).toughness], ['2', '2']);
  assert.ok(!face(db, s.cards[z]).name);
  assert.equal(s.areas[1], undefined);                                        // the emptied area went
  // "Play": face up, no FLIP
  let t = table();
  t = run(t, { t: 'AREA', ids: top(t, 2), seat: ME });
  const before = t.log.length, [a] = t.seats.s1.zones['area:1'];
  t = playAs(t, [a], false);
  assert.equal(t.cards[a].flipped, false);
  assert.equal(t.log.length, before + 1);
});

test('play transformed from an area enters on its back face; "Play" turns a card transformed in the area back', () => {
  let s = game([card('Village Wolf', { ref: 'wolf', creature: true })]);
  s = run(s, { t: 'SEAT', seat: ME, name: 'Ann' });
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: ME });
  const [w] = s.seats.s1.zones['area:1'];
  const back = playAs(s, [w], true);
  assert.equal(back.cards[w].flipped, true);
  assert.equal(face(dfcDb, back.cards[w]).name, 'Howling Wolf');
  // transformed while still in the area (its menu's Transform), then "Play": front face up
  const t = run(s, { t: 'FLIP', ids: [w], dfc: true });
  assert.deepEqual(toTurn([t.cards[w]], false), [w]);
  assert.equal(playAs(t, [w], false).cards[w].flipped, false);
});

/* "Exile the top N to ›" and "Move to area ›": areas grouped by board */
const heads = groups => groups.map(g => [g.head, g.lines.map(l => l.n == null ? l.label : `${l.label} (${l.n})`)]);

test('area targets in a room: your board and the Horde\'s only, each board\'s areas then "New area"', () => {
  let s = table();
  s = run(s, { t: 'AREA', ids: top(s, 2), seat: ME });
  s = run(s, { t: 'AREA', ids: top(s, 1) });
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: 's2' });
  const g = areaTargets(s, db, top(s, 2), ME, true);
  assert.deepEqual(heads(g), [['Your board', ['Exile 1 (2)', 'New area']], ['The Horde', ['Exile 1 (1)', 'New area']]]);
  assert.deepEqual(g.map(x => x.side), [ME, null]);
  // every line is a drop a room accepts from you
  for (const ln of g.flatMap(x => x.lines)) for (const st of ln.plan.steps) assert.equal(refusal(s, st.a, ME), null);
  // not sat down yet: your board still shows, sitting down first
  const fresh = run(game([card('Zombie')]), { t: 'SEAT', seat: 's2', name: 'Bob' });
  const f = areaTargets(fresh, db, top(fresh, 1), ME, true);
  assert.deepEqual(heads(f), [['Your board', ['New area']], ['The Horde', ['New area']]]);
  assert.equal(f[0].lines[0].plan.needSeat, ME);
});

test('area targets offline (hot seat): every seat\'s board too', () => {
  let s = table();
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: 's2' });
  const g = areaTargets(s, db, top(s, 3), ME, false);
  assert.deepEqual(heads(g), [['Your board', ['New area']], ['The Horde', ['New area']], ["Bob's board", ['Exile 1 (1)', 'New area']]]);
});

test('exile the top N into an existing area, or into a new one, on the board chosen', () => {
  let s = table();
  s = run(s, { t: 'AREA', ids: top(s, 1), seat: ME });
  const ids = top(s, 3);
  const pick = (st, side, zone) => areaTargets(st, db, ids, ME, true).find(g => g.side === side).lines.find(l => l.zone === zone).plan;
  // into your "Exile 1"
  const a = apply(s, pick(s, ME, 'area:1'));
  assert.equal(a.seats.s1.zones['area:1'].length, 4);
  for (const id of ids) assert.equal(zoneOf(a, id), 'area:1');
  // into a new area of the Horde's
  const h = apply(s, pick(s, null, 'newarea'));
  assert.deepEqual(areasOf(h, null).map(x => x.name), ['Exile 1']);
  assert.deepEqual(h.zones[areasOf(h, null)[0].key], ids);
  for (const id of ids) assert.equal(h.cards[id].owner, undefined);            // still the Horde's cards
});
