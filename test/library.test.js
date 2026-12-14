// Finding cards in a library: STOPS, matches and scan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STOPS, libraryOf, matches, scan } from '../horde/js/library.js';
import { isSpellCard } from '../horde/js/rules.js';

const D = {
  forest: { type: 'Basic Land — Forest', cmc: 0 },
  bear: { type: 'Creature — Bear', cmc: 2 },
  shock: { type: 'Instant', cmc: 1 },
  wrath: { type: 'Sorcery', cmc: 4 },
  bolt: { type: 'Artifact', cmc: 3 },
  glory: { type: 'Enchantment', cmc: 2 },
  jace: { type: 'Planeswalker — Jace', cmc: 4 },
  vehicle: { type: 'Artifact Creature — Golem', cmc: 5 },
  goblin: { type: 'Token Creature — Goblin', cmc: 0, token: true },
  // The back of a double-faced card is not in a library: `type` is the front alone.
  delver: { type: 'Creature — Human Wizard', cmc: 1, back: { name: 'Insectile Aberration', type: 'Creature — Human Insect' } },
  agadeem: { type: 'Sorcery', cmc: 4, back: { name: "Agadeem, the Undercrypt", type: 'Land' } },
  bonecrusher: { type: 'Creature — Giant // Instant — Adventure', cmc: 3 },
  fireice: { type: 'Instant // Instant', cmc: 4 },
  turnburn: { type: 'Instant // Sorcery', cmc: 2 },
  dryad: { type: 'Land Creature — Forest Dryad', cmc: 0 },
};
let nextId = 1;
const mk = (ref, extra = {}) => ({ id: nextId++, ref, name: ref, ...extra });
/** A state whose Horde library is `refs`, top first, and a seat "local" with `seatRefs`. */
function state(refs, seatRefs = []) {
  const cards = {}, add = r => { const c = typeof r === 'string' ? mk(r) : mk(r.ref, r); cards[c.id] = c; return c.id; };
  const lib = refs.map(add), slib = seatRefs.map(add);
  return { cards, zones: { library: lib }, seats: { local: { zones: { library: slib } } } };
}
const names = (s, ids) => ids.map(id => s.cards[id].ref);
const m = (ref, stop, extra) => matches(D, { ref, ...extra }, stop);
const T = type => ({ by: 'type', type });

test('STOPS lists the types in menu order, each with a label', () => {
  assert.deepEqual(STOPS.map(x => x.key), ['land', 'nonland', 'creature', 'artifact', 'enchantment', 'planeswalker', 'instant', 'sorcery', 'spell', 'permanent']);
  assert.equal(STOPS.find(x => x.key === 'spell').label, 'Instant or sorcery');
  assert.ok(STOPS.every(x => x.label));
});

test('type stops match the type line before the dash', () => {
  assert.ok(m('forest', T('land')));
  assert.ok(!m('forest', T('nonland')));
  assert.ok(m('bear', T('creature')) && m('bear', T('nonland')) && m('bear', T('permanent')));
  assert.ok(!m('bear', T('land')) && !m('bear', T('instant')));
  assert.ok(m('shock', T('instant')) && m('shock', T('spell')) && !m('shock', T('permanent')) && m('shock', T('nonland')));
  assert.ok(m('wrath', T('sorcery')) && m('wrath', T('spell')) && !m('wrath', T('permanent')));
  assert.ok(m('bolt', T('artifact')) && m('glory', T('enchantment')) && m('jace', T('planeswalker')));
  assert.ok(m('vehicle', T('artifact')) && m('vehicle', T('creature')));
  assert.ok(m('dryad', T('land')) && m('dryad', T('creature')) && !m('dryad', T('nonland')));
});

test('a subtype is never mistaken for a type', () => {
  // "Forest Dryad", "Aura": the part after the dash is ignored.
  assert.ok(!matches({ x: { type: 'Creature — Land Mimic', cmc: 1 } }, { ref: 'x' }, T('land')));
  assert.ok(!matches({ x: { type: 'Creature — Instant Messenger', cmc: 1 } }, { ref: 'x' }, T('instant')));
});

test('count never matches', () => {
  assert.ok(!m('bear', { by: 'count', n: 3 }));
  assert.ok(!m('bear', undefined));
});

test('mv: a nonland card with mana value max or less', () => {
  const mv = max => ({ by: 'mv', max });
  assert.ok(m('bear', mv(2)) && m('bear', mv(5)) && !m('bear', mv(1)));
  assert.ok(m('shock', mv(1)) && m('wrath', mv(4)) && !m('wrath', mv(3)));
  assert.ok(!m('forest', mv(3)), 'a land is not a nonland card');
  assert.ok(!m('dryad', mv(3)));
});

test('tokens never match mv, but they match creature', () => {
  assert.ok(!m('goblin', { by: 'mv', max: 5 }, { token: true }));
  assert.ok(m('goblin', T('creature'), { token: true }));
  assert.ok(m('goblin', T('nonland'), { token: true }));
  assert.ok(m('goblin', T('permanent'), { token: true }));
});

test('a double-faced card is only its front face', () => {
  assert.ok(m('agadeem', T('sorcery')) && !m('agadeem', T('land')) && m('agadeem', T('nonland')));
  assert.ok(m('agadeem', { by: 'mv', max: 4 }));
  assert.ok(m('delver', T('creature')));
});

test('an adventure card is only its creature half in a library', () => {
  assert.ok(m('bonecrusher', T('creature')) && m('bonecrusher', T('permanent')));
  assert.ok(!m('bonecrusher', T('instant')) && !m('bonecrusher', T('spell')));
});

test('a split card counts as both halves', () => {
  assert.ok(m('turnburn', T('instant')) && m('turnburn', T('sorcery')) && m('turnburn', T('spell')));
  assert.ok(!m('turnburn', T('permanent')) && !m('turnburn', T('creature')));
  assert.ok(m('fireice', T('instant')) && !m('fireice', T('sorcery')));
});

test('without card data the flags stand in, and mv is not a match', () => {
  const none = {};
  assert.ok(matches(none, { ref: 'q', creature: true }, T('creature')));
  assert.ok(!matches(none, { ref: 'q' }, T('creature')));
  assert.ok(matches(none, { ref: 'q', spell: true }, T('spell')));
  assert.ok(!matches(none, { ref: 'q' }, T('spell')));
  assert.ok(matches(none, { ref: 'q', spell: true }, T('instant')));
  assert.ok(matches(none, { ref: 'q' }, T('permanent')) && !matches(none, { ref: 'q', spell: true }, T('permanent')));
  assert.ok(matches(none, { ref: 'q' }, T('nonland')));
  assert.ok(!matches(none, { ref: 'q' }, T('land')) && !matches(none, { ref: 'q' }, T('artifact')));
  assert.ok(!matches(none, { ref: 'q', creature: true }, { by: 'mv', max: 9 }));
});

test('libraryOf: a seat, the Horde, or nothing', () => {
  const s = state(['forest', 'bear'], ['shock']);
  assert.deepEqual(names(s, libraryOf(s, null)), ['forest', 'bear']);
  assert.deepEqual(names(s, libraryOf(s, 'local')), ['shock']);
  assert.deepEqual(libraryOf(s, 'nobody'), []);
  assert.deepEqual(libraryOf({ cards: {}, zones: {} }, null), []);
});

test('scan stops at the first match and includes it', () => {
  const s = state(['bear', 'shock', 'forest', 'bear', 'forest']);
  const r = scan(s, D, null, T('land'));
  assert.deepEqual(names(s, r.ids), ['bear', 'shock', 'forest']);
  assert.equal(r.hit, r.ids[2]);
});

test('scan with a match on top returns just that card', () => {
  const s = state(['forest', 'bear']);
  const r = scan(s, D, null, T('land'));
  assert.deepEqual(r.ids, [r.hit]);
});

test('scan with no match returns the rest of the library and no hit', () => {
  const s = state(['bear', 'shock', 'wrath']);
  const r = scan(s, D, null, T('land'));
  assert.deepEqual(names(s, r.ids), ['bear', 'shock', 'wrath']);
  assert.equal(r.hit, null);
});

test('scan from an index resumes below the cards already seen', () => {
  const s = state(['forest', 'bear', 'forest', 'shock']);
  const first = scan(s, D, null, T('land'));
  const next = scan(s, D, null, T('land'), first.ids.length);
  assert.deepEqual(names(s, next.ids), ['bear', 'forest']);
  assert.equal(next.hit, next.ids[1]);
  const last = scan(s, D, null, T('land'), 3);
  assert.deepEqual(names(s, last.ids), ['shock']);
  assert.equal(last.hit, null);
  assert.deepEqual(scan(s, D, null, T('land'), 4), { ids: [], hit: null });
});

test('scan by count takes the next n cards and never hits', () => {
  const s = state(['forest', 'bear', 'shock', 'wrath']);
  const r = scan(s, D, null, { by: 'count', n: 2 });
  assert.deepEqual(names(s, r.ids), ['forest', 'bear']);
  assert.equal(r.hit, null);
  assert.deepEqual(names(s, scan(s, D, null, { by: 'count', n: 2 }, 2).ids), ['shock', 'wrath']);
});

test('scan by count beyond the end of the library stops at its end', () => {
  const s = state(['forest', 'bear']);
  assert.deepEqual(names(s, scan(s, D, null, { by: 'count', n: 5 }).ids), ['forest', 'bear']);
  assert.deepEqual(scan(s, D, null, { by: 'count', n: 3 }, 9), { ids: [], hit: null });
  assert.deepEqual(scan(state([]), D, null, { by: 'count', n: 3 }), { ids: [], hit: null });
});

test('scan by mv skips lands and tokens', () => {
  const s = state(['forest', { ref: 'goblin', token: true }, 'vehicle', 'wrath', 'bear']);
  const r = scan(s, D, null, { by: 'mv', max: 4 });
  assert.deepEqual(names(s, r.ids), ['forest', 'goblin', 'vehicle', 'wrath']);
  assert.equal(r.hit, r.ids[3]);
});

test('scan reads a seat\'s library apart from the Horde\'s', () => {
  const s = state(['forest', 'bear'], ['shock', 'bear', 'wrath']);
  const r = scan(s, D, 'local', T('creature'));
  assert.deepEqual(names(s, r.ids), ['shock', 'bear']);
  assert.deepEqual(names(s, scan(s, D, null, T('creature')).ids), ['forest', 'bear']);
  assert.deepEqual(scan(s, D, 'nobody', T('land')), { ids: [], hit: null });
});

test('scan with missing card data uses the flags', () => {
  const s = state([{ ref: 'u1' }, { ref: 'u2', creature: true }, 'forest']);
  const r = scan(s, {}, null, T('creature'));
  assert.deepEqual(names(s, r.ids), ['u1', 'u2']);
  assert.equal(r.hit, r.ids[1]);
});

test('isSpellCard: instants and sorceries on the face shown, tolerating missing data', () => {
  const db = { a: { type: 'Instant' }, dfc: { type: 'Sorcery', back: { type: 'Land', name: 'B' }, name: 'X // B' }, p: { type: 'Creature', back: { type: 'Instant', name: 'B' }, name: 'P // B' } };
  assert.equal(isSpellCard(db, { ref: 'a', spell: true }), true);
  assert.equal(isSpellCard(db, { ref: 'zzz', spell: true }), true);
  assert.equal(isSpellCard(db, { ref: 'zzz' }), false);
  assert.equal(isSpellCard(db, { ref: 'a', spell: true, flipped: true }), false, 'face down is a permanent');
  assert.equal(isSpellCard(db, { ref: 'dfc' }), true);
  assert.equal(isSpellCard(db, { ref: 'dfc', flipped: true }), false, 'the back is a land');
  assert.equal(isSpellCard(db, { ref: 'p', flipped: true }), true);
  assert.equal(isSpellCard(db, undefined), false);
});
