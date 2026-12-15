// Standing +N/+N: lords and anthems read from card text, the Survivor's own modifier, and the BOOST setting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textBonus, power, ptBonus, bonusParts, givenBy, settleBoard } from '../horde/js/rules.js';
import { boosts, describeBoost, singular } from '../horde/js/cardtext.js';
import { combatHits } from '../horde/js/combat.js';
import { reduce } from '../horde/js/game.js';
import { validAction, SEAT_ACTIONS } from '../horde/js/actions.js';
import { stackKey } from '../horde/js/copies.js';
import { card, game, run, skipSetup } from './helpers.js';

const shape = text => boosts(text).map(b => `${b.p}/${b.t}${b.other ? ' other' : ''} ${b.who} ${b.filter ? b.filter.map(alt => alt.map(a => a[1] || a[0]).join('+')).join('|') : '*'}`);

test('the phrasings the Horde decks and common lords use are read', () => {
  const ok = {
    'Creatures you control get +1/+1.': ['1/1 you *'],
    'Other creatures you control get +1/+1.': ['1/1 other you *'],
    'Other Zombies you control get +1/+1.': ['1/1 other you Zombies'],
    'Zombies you control get +2/+1.': ['2/1 you Zombies'],
    'Zombies you control get +1/+0 and have menace.': ['1/0 you Zombies'],
    'Other Zombie creatures you control get +1/+1 and have deathtouch.': ['1/1 other you Zombie'],
    'Deathtouch\nOther Zombie creatures you control get +1/+1.\nWhenever another Zombie you control dies, target opponent loses 1 life.': ['1/1 other you Zombie'],
    "Each other creature you control that's a Wolf or a Werewolf gets +1/+1.": ['1/1 other you Wolf|Werewolf'],
    'All Sliver creatures get +1/+1.': ['1/1 all Sliver'],
    'Sliver creatures you control get +2/+2.': ['2/2 you Sliver'],
    'All Slivers get +1/+1.': ['1/1 all Slivers'],
    'Creatures your opponents control get -1/-1.': ['-1/-1 opp *'],
    'Creatures your opponents control get −1/−1.': ['-1/-1 opp *'],
    'Other creatures get -1/-1.': ['-1/-1 other all *'],
    'Creature tokens you control get +1/+1 and have vigilance.': ['1/1 you token'],
    'White creatures you control get +1/+1.': ['1/1 you W'],
    'White creatures get +1/+1.': ['1/1 all W'],
    'Other nontoken creatures you control get +1/+1.': ['1/1 other you nontoken'],
    'Artifact creatures you control get +1/+1.': ['1/1 you artifact'],
    'Other legendary creatures you control get +1/+1.': ['1/1 other you legendary'],
    'Other Humans and Zombies you control get +1/+1.': ['1/1 other you Humans|Zombies'],
    'Zombie and Human creatures you control get +1/+1.': ['1/1 you Zombie|Human'],
    'Skeletons you control and other Zombies you control get +1/+1 and have deathtouch.': ['1/1 you Skeletons', '1/1 other you Zombies'],   // Death Baron
    'Other Soldier creatures you control get +1/+1 and have vigilance.': ['1/1 other you Soldier'],                                       // Captain of the Watch
    'Other creatures you control get +1/+1. (This is reminder text.)': ['1/1 other you *'],
  };
  for (const [text, want] of Object.entries(ok)) assert.deepEqual(shape(text).map(x => x.toLowerCase()), want.map(x => x.toLowerCase()), text);
});

test('conditional, timed, counted, triggered and unclear text is left alone', () => {
  for (const text of [
    'Creatures you control get +1/+1 until end of turn.',
    'Other creatures you control get +1/+0 for each opponent you attacked this combat.',   // Adriana
    'All Sliver creatures get +1/+1 for each other Sliver on the battlefield.',            // Sliver Legion
    'As long as you control a Zombie, creatures you control get +1/+1.',
    'Creatures you control get +X/+X.',
    'Whenever Hamlet Captain attacks or blocks, other Humans you control get +1/+1 until end of turn.',
    'At the beginning of combat on your turn, creatures you control get +1/+1.',
    '{T}: Creatures you control get +1/+1.',
    'This creature gets +1/+1.',
    'Attacking creatures you control get +1/+0.',
    'Creatures you control with flying get +1/+1.',
    'Creatures you control of the chosen type get +1/+1.',
    'Other Zombies you control have "Zombies you control get +1/+1."',
    'Creatures you control have flying.',
    'Lands you control get +1/+1.',
    'Target creature gets +2/+2.',
    '', 'Flying, haste',
  ]) assert.deepEqual(boosts(text), [], text);
});

test('singular and plural subtypes', () => {
  for (const [pl, sg] of [['wolves', 'wolf'], ['elves', 'elf'], ['dwarves', 'dwarf'], ['zombies', 'zombie'], ['faeries', 'faerie'], ['allies', 'ally'], ['horrors', 'horror'],
    ['dinosaurs', 'dinosaur'], ['thrulls', 'thrull'], ['werewolves', 'werewolf'], ['sphinxes', 'sphinx'], ['slivers', 'sliver']]) assert.equal(singular(pl), sg, pl);
  assert.deepEqual(boosts('Other Elves you control get +1/+1.')[0].filter, [[['sub', 'elves', 'elf']]]);
  assert.equal(describeBoost(boosts('Other Zombies you control get +1/+1.')[0]), '+1/+1 to other Zombies you control');
});

// A table with the creatures' card data; the Horde plays on s, Survivor 's1' (Ann) and 's2' on the other boards.
const cr = (type, p, t, text = '', extra = {}) => ({ name: type, type: `Creature — ${type}`, power: String(p), toughness: String(t), text, ...extra });
const db = {
  baron: { name: 'Death Baron', type: 'Creature — Zombie Wizard', power: '2', toughness: '2', text: 'Skeletons you control and other Zombies you control get +1/+1 and have deathtouch.' },
  reaper: { name: 'Cemetery Reaper', type: 'Creature — Zombie', power: '2', toughness: '2', text: 'Other Zombie creatures you control get +1/+1.' },
  zombie: cr('Zombie', 2, 2), skeleton: cr('Skeleton', 1, 1), elf: cr('Elf Warrior', 1, 1), human: cr('Human', 1, 1),
  changeling: cr('Shapeshifter', 1, 1, 'Changeling'),
  anthem: { name: 'Glorious Anthem', type: 'Enchantment', text: 'Creatures you control get +1/+1.' },
  curse: { name: 'Curse', type: 'Enchantment', text: 'Creatures your opponents control get -1/-1.' },
  fog: { name: 'Fog', type: 'Enchantment', text: 'Other creatures get -1/-1.' },
  crusade: { name: 'Crusade', type: 'Enchantment', text: 'White creatures get +1/+1.' },
  white: cr('Human', 2, 2, '', { colors: ['W'] }), black: cr('Zombie', 2, 2, '', { colors: ['B'] }),
  lord: { name: 'Lord', type: 'Creature — Zombie', power: '1', toughness: '1', text: 'Other creatures you control get +1/+1.' },
  grim: { name: 'Grim', type: 'Creature — Zombie', power: '1', toughness: '1', text: 'Other creatures you control get -1/-1.' },
  ghoul: cr('Zombie', 1, 1), pup: cr('Wolf', 0, 1), blank: { name: 'Blank', type: 'Artifact', text: '' },
  hexer: { name: 'Hexer', type: 'Creature — Wizard', power: '1', toughness: '1', text: 'Creatures you control get +1/+1.',
    back: { name: 'Plain', type: 'Creature — Wizard', power: '1', toughness: '1', text: '' } },
  tok: { name: 'Zombie', type: 'Token Creature — Zombie', power: '2', toughness: '2', text: '', token: true },
};
// A game with these cards on the battlefields: horde: refs, s1: refs, s2: refs. Returns { s, h, a, b } (ids by board).
function table({ horde = [], s1 = [], s2 = [] }) {
  let s = game([]);
  s = run(s, { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'SEAT', seat: 's2', name: 'Bob' });
  const mk = (refs, owner) => refs.map(r => { s = run(s, { t: 'CREATE', ref: r, name: db[r].name, n: 1, creature: /Creature/.test(db[r].type), ...(owner ? { owner } : {}) }); return s.nextId - 1; });
  const h = mk(horde), a = mk(s1, 's1'), b = mk(s2, 's2');
  return { s, h, a, b };
}
const pt = (s, id) => { const { p, t } = power(s, db, s.cards[id]); return `${p}/${t}`; };

test('a lord helps the others of its type on its side, not itself or other sides', () => {
  const { s, a, b, h } = table({ s1: ['reaper', 'zombie', 'elf', 'zombie'], s2: ['zombie'], horde: ['zombie'] });
  assert.equal(pt(s, a[0]), '2/2');                       // not itself
  assert.equal(pt(s, a[1]), '3/3');
  assert.equal(pt(s, a[2]), '1/1');                       // an Elf
  assert.equal(pt(s, b[0]), '2/2');                       // another Survivor's Zombie
  assert.equal(pt(s, h[0]), '2/2');                       // the Horde's
  assert.deepEqual(textBonus(s, db, s.cards[a[1]]).from, ['Cemetery Reaper']);
});

test('two lords add up, and each gives to the other', () => {
  const { s, a } = table({ s1: ['reaper', 'reaper', 'zombie'] });
  assert.equal(pt(s, a[0]), '3/3');
  assert.equal(pt(s, a[2]), '4/4');
});

test("Death Baron: Skeletons get it even with 'you control', other Zombies, but not itself", () => {
  const { s, a } = table({ s1: ['baron', 'skeleton', 'zombie', 'baron'] });
  assert.equal(pt(s, a[1]), '3/3');                       // two barons
  assert.equal(pt(s, a[2]), '4/4');
  assert.equal(pt(s, a[0]), '3/3');                       // the other baron only
});

test("'all' reaches both sides; 'opp' reaches the other side only", () => {
  let { s, a, h } = table({ s1: ['zombie'], horde: ['zombie', 'fog'] });
  assert.equal(pt(s, a[0]), '1/1');
  assert.equal(pt(s, h[0]), '1/1');
  ({ s, a, h } = table({ s1: ['zombie', 'curse'], horde: ['zombie'] }));
  assert.equal(pt(s, a[0]), '2/2');                       // Ann's own Curse hits the Horde
  assert.equal(pt(s, h[0]), '1/1');
  ({ s, a, h } = table({ s1: ['zombie'], horde: ['zombie', 'curse'] }));
  assert.equal(pt(s, a[0]), '1/1');                       // the Horde's Curse hits the Survivors
  assert.equal(pt(s, h[0]), '2/2');
  ({ s, a, h } = table({ s1: ['zombie'], s2: ['curse'], horde: ['zombie'] }));
  assert.equal(pt(s, a[0]), '2/2');                       // a Survivor's opponent is the Horde only
});

test('colours and tokens come from the card data; unknown colours give nothing', () => {
  let { s, a } = table({ s1: ['white', 'black', 'crusade'] });
  assert.equal(pt(s, a[0]), '3/3');
  assert.equal(pt(s, a[1]), '2/2');
  ({ s, a } = table({ s1: ['zombie', 'crusade'] }));       // no colours in the data
  assert.equal(pt(s, a[0]), '2/2');
  const virtue = { ...db, ant: { name: 'Virtue', type: 'Enchantment', text: 'Creature tokens you control get +1/+1.' } };
  let t = run(game([]), { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'CREATE', ref: 'ant', name: 'Virtue', n: 1, owner: 's1' }, { t: 'CREATE', ref: 'zombie', name: 'Z', n: 2, owner: 's1', creature: true });
  const [, tk, card] = t.seats.s1.zones.battlefield;
  t.cards[card].token = false;                              // CREATE makes tokens: this one is a real card
  assert.equal(power(t, virtue, t.cards[tk]).p, 3);
  assert.equal(power(t, virtue, t.cards[card]).p, 2);
});

test('changelings are every type; face-down creatures have none; face-down lords give nothing', () => {
  let { s, a } = table({ s1: ['reaper', 'changeling', 'zombie'] });
  assert.equal(pt(s, a[1]), '2/2');
  s = run(s, { t: 'FLIP', ids: [a[2]] });                  // face down: a plain 2/2, no Zombie
  assert.equal(pt(s, a[2]), '2/2');
  s = run(s, { t: 'FLIP', ids: [a[0]] });                  // the lord face down
  assert.equal(pt(s, a[1]), '1/1');
});

test('a double-faced lord gives from the face that is up', () => {
  let { s, a } = table({ s1: ['hexer', 'zombie'] });
  assert.equal(pt(s, a[1]), '3/3');
  s = run(s, { t: 'FLIP', ids: [a[0]], dfc: true });
  assert.equal(pt(s, a[1]), '2/2');
});

test('only creatures on a battlefield get the bonus', () => {
  const { s, a } = table({ s1: ['anthem', 'zombie', 'blank'] });
  assert.equal(pt(s, a[1]), '3/3');
  assert.equal(textBonus(s, db, s.cards[a[2]]).p, 0);
  assert.equal(textBonus(s, db, { ...s.cards[a[1]], id: 999 }).p, 0);     // not on the table
  assert.deepEqual(textBonus({ anthem: 0 }, db, { ref: 'zombie', counters: 0 }), { p: 0, t: 0, from: [], parts: [] });
});

test('power adds counters, the Horde bonus or the modifier, and text together', () => {
  let { s, a, h } = table({ s1: ['anthem', 'zombie'], horde: ['zombie'] });
  s = run(s, { t: 'COUNTER', ids: [a[1]], d: 1 }, { t: 'ANTHEM', d: 2 }, { t: 'SEAT_MOD', seat: 's1', dp: 2, dt: -1 }, { t: 'COUNTER', ids: [h[0]], d: 1 });
  assert.equal(pt(s, a[1]), '6/3');                      // 2 + 1 counter + 1 anthem card + 2/-1 modifier
  assert.equal(pt(s, h[0]), '5/5');                      // the Horde bonus, not the modifier
  assert.deepEqual(ptBonus(s, db, s.cards[a[1]]), { p: 4, t: 1 });
  assert.deepEqual(bonusParts(s, db, s.cards[a[1]]).map(x => `${x.p}/${x.t} ${x.label}`), ['2/-1 your modifier', '1/1 from Glorious Anthem']);
  assert.deepEqual(bonusParts(s, db, s.cards[h[0]]).map(x => x.label), ['Horde bonus']);
});

test('SEAT_MOD adds deltas, goes past 99 and stops at 9999, drops at 0/0 and logs a run as one line', () => {
  let s = run(game([]), { t: 'SEAT', seat: 's1', name: 'Ann' });
  assert.equal(s.seats.s1.mod, undefined);
  s = run(s, { t: 'SEAT_MOD', seat: 's1', dp: 1 }, { t: 'SEAT_MOD', seat: 's1', dp: 1 }, { t: 'SEAT_MOD', seat: 's1', dt: 1 });
  assert.deepEqual(s.seats.s1.mod, { p: 2, t: 1 });
  assert.deepEqual(s.log.filter(l => /creature bonus/.test(l.msg)).map(l => l.msg), ["Ann's creature bonus +0/+0 → +2/+1."]);
  s = run(s, { t: 'SEAT_MOD', seat: 's1', dp: -2, dt: -1 });
  assert.equal(s.seats.s1.mod, undefined);
  s = run(s, { t: 'SEAT_MOD', seat: 's1', dp: 99 }, { t: 'SEAT_MOD', seat: 's1', dp: 50 });
  assert.deepEqual(s.seats.s1.mod, { p: 149, t: 0 });
  s = run(s, { t: 'SEAT_MOD', seat: 's1', dp: 9999, dt: -9999 }, { t: 'SEAT_MOD', seat: 's1', dt: -5 });
  assert.deepEqual(s.seats.s1.mod, { p: 9999, t: -9999 });
  assert.equal(run(s, { t: 'ANTHEM', d: 500 }).anthem, 500);
  assert.equal(run(s, { t: 'ANTHEM', d: 20000 }).anthem, 9999);
  assert.ok(validAction({ t: 'SEAT_MOD', seat: 's1', dp: -19998 }) && !validAction({ t: 'SEAT_MOD', seat: 's1', dp: 19999 }));
  assert.ok(validAction({ t: 'SURVIVOR_ATTACK', ids: [1], damage: 200 * 9999 }), 'a whole board at the maximum can attack');
  assert.equal(run(s, { t: 'SEAT_MOD', seat: 'nobody', dp: 1 }).seats.nobody, undefined);
  const before = JSON.stringify(s);
  run(s, { t: 'SEAT_MOD', seat: 's1', dp: -1 });
  assert.equal(JSON.stringify(s), before);                                 // the input state isn't changed
});

test('a new deck or a rematch starts at +0/+0', () => {
  let s = run(game([]), { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'SEAT_MOD', seat: 's1', dp: 3 });
  s = run(s, { t: 'SEAT_DECK', seat: 's1', entries: [], order: [], deckName: 'D' });
  assert.equal(s.seats.s1.mod, undefined);
});

test('old states without the new fields still work', () => {
  const { s, a } = table({ s1: ['zombie'] });
  delete s.seats.s1.mod; delete s.cards[a[0]].boost;
  assert.equal(pt(s, a[0]), '2/2');
  assert.deepEqual(settleBoard(s, s, db), { counters: [], die: [], unknown: [] });
});

test('BOOST: all, other, none, and back to the text; leaving the battlefield clears it', () => {
  let { s, a, h } = table({ s1: ['blank', 'zombie', 'reaper', 'elf'], horde: ['blank', 'zombie'] });
  assert.equal(pt(s, a[1]), '3/3');                        // the Reaper's text
  s = run(s, { t: 'BOOST', ids: [a[0]], mode: 'all' });    // the artifact now gives +1/+1 to all its side's creatures
  assert.equal(pt(s, a[1]), '4/4');
  assert.equal(pt(s, a[3]), '2/2');
  assert.equal(pt(s, h[1]), '2/2');                        // only its own side
  s = run(s, { t: 'BOOST', ids: [a[2]], mode: 'other' });  // the Reaper now gives to every other creature, not only Zombies
  assert.equal(pt(s, a[3]), '3/3');
  s = run(s, { t: 'BOOST', ids: [a[2]], mode: 'none' });
  assert.equal(pt(s, a[3]), '2/2');
  assert.equal(pt(s, a[1]), '3/3');
  s = run(s, { t: 'BOOST', ids: [a[2]], mode: null });
  assert.equal(s.cards[a[2]].boost, undefined);
  assert.equal(pt(s, a[1]), '4/4');
  s = run(s, { t: 'BOOST', ids: [h[0]], mode: 'all' });
  assert.equal(pt(s, h[1]), '3/3');
  assert.equal(givenBy(db, s.cards[a[0]])[0].other, false);
  s.cards[a[0]].token = false;                             // (CREATE makes tokens, which vanish in a hand)
  s = run(s, { t: 'MOVE', ids: [a[0]], to: 'hand' });
  assert.equal(s.cards[a[0]].boost, undefined);
  assert.ok(s.log.some(l => /gives its bonus to all/.test(l.msg)));
  // The numbers of a text with another size are kept: "all" of a -1/-1 card is -1/-1.
  ({ s, a } = table({ s1: ['grim', 'zombie'] }));
  s = run(s, { t: 'BOOST', ids: [a[0]], mode: 'other' });
  assert.equal(pt(s, a[1]), '1/1');
});

test('stacks keep cards with a bonus setting apart', () => {
  const t = { ref: 'x', tapped: false, counters: 0, attacking: false, blocked: false, token: true };
  assert.notEqual(stackKey(db, t), stackKey(db, { ...t, boost: 'all' }));
});

test('combat uses a lord’s bonus', () => {
  let s = game([{ ref: 'reaper', name: 'Cemetery Reaper', type: 'card', creature: true }, { ref: 'zombie', name: 'Zombie', type: 'card', creature: true }]);
  s = run(skipSetup(s), { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'START_HORDE_TURN' }, { t: 'REVEAL' }, { t: 'REVEAL' }, { t: 'CAST_REVEALED' });
  const [lord, z] = s.zones.battlefield.map(id => s.cards[id]).sort((x, y) => (x.name === 'Zombie') - (y.name === 'Zombie')).map(c => c.id);
  s = run(s, { t: 'BEGIN_COMBAT', ids: [z] });
  assert.equal(combatHits(s, db).damage, 3);               // 2 + 1 from the Reaper
  s = run(s, { t: 'BOOST', ids: [lord], mode: 'none' });
  assert.equal(combatHits(s, db).damage, 2);
});

test('settleBoard: a creature whose toughness is taken to 0 by a bonus change dies; a printed 0/0 that just entered does not', () => {
  let { s, a } = table({ s1: ['lord', 'pup'] });
  assert.equal(pt(s, a[1]), '1/2');
  const alive = s;
  // a lord with -1/-1 arrives next to a Wolf 0/1 that has no lord: it dies (its toughness went from 1 to 0)
  const solo = table({ s1: ['pup'] });
  const t = run(solo.s, { t: 'CREATE', ref: 'grim', name: 'Grim', n: 1, owner: 's1', creature: true });
  const r = settleBoard(solo.s, t, db);
  assert.deepEqual(r.die, [solo.a[0]]);                    // not the new lord itself: "other"
  // a modifier change
  s = run(alive, { t: 'SEAT_MOD', seat: 's1', dt: -2 });
  assert.deepEqual(settleBoard(alive, s, db).die.sort(), [a[0], a[1]].sort());
  // a creature that enters printed 0/0 isn't killed by this rule
  const zero = { ...db, nil: cr('Germ', 0, 0) };
  const e = run(alive, { t: 'CREATE', ref: 'nil', name: 'Germ', n: 1, owner: 's1', creature: true });
  assert.deepEqual(settleBoard(alive, e, zero).die, []);
});

test('settleBoard: a lord leaving takes toughness from what it kept alive, and the cascade settles', () => {
  // Pup 0/1 + lord +1/+1 = 1/2; the lord dies → Pup 0/1 (alive). Two lords chain: grim keeps nothing; a 0/0 kept alive by a lord dies with it.
  const zero = { ...db, nil: cr('Germ', 0, 0) };
  let { s, a } = table({ s1: ['lord'] });
  s = run(s, { t: 'CREATE', ref: 'nil', name: 'Germ', n: 1, owner: 's1', creature: true });
  const germ = s.nextId - 1;
  assert.equal(power(s, zero, s.cards[germ]).t, 1);       // alive thanks to the lord
  const after = run(s, { t: 'MOVE', ids: [a[0]], to: 'graveyard' });
  assert.deepEqual(settleBoard(s, after, zero).die, [germ]);
});

test('validAction: SEAT_MOD and BOOST', () => {
  for (const a of [{ t: 'SEAT_MOD', seat: 's1', dp: 1 }, { t: 'SEAT_MOD', seat: 'a-b', dp: -9999, dt: 9999 }, { t: 'BOOST', ids: [1, 2], mode: 'all' }, { t: 'BOOST', ids: [1], mode: null }, { t: 'BOOST', ids: [1], mode: 'other' }, { t: 'BOOST', ids: [1], mode: 'none' }])
    assert.ok(validAction(a), JSON.stringify(a));
  for (const a of [{ t: 'SEAT_MOD', dp: 1 }, { t: 'SEAT_MOD', seat: 's1', dp: 1.5 }, { t: 'SEAT_MOD', seat: 's1', dp: 20000 }, { t: 'SEAT_MOD', seat: 's1', dt: '1' }, { t: 'SEAT_MOD', seat: '__proto__', dp: 1 },
    { t: 'SEAT_MOD', seat: 's1', dp: NaN }, { t: 'BOOST', ids: [1], mode: 'both' }, { t: 'BOOST', mode: 'all' }, { t: 'BOOST', ids: 'x', mode: 'all' }, { t: 'MOVE', ids: [1], to: 'hand', dp: 1 }])
    assert.ok(!validAction(a), JSON.stringify(a));
  assert.ok(SEAT_ACTIONS.has('SEAT_MOD'));
});

test('the reducer ignores BOOST on nothing and keeps old cards intact', () => {
  const { s, a } = table({ s1: ['zombie'] });
  assert.equal(JSON.stringify(reduce(s, { t: 'BOOST', ids: [9999], mode: 'all' }).cards), JSON.stringify(s.cards));
  assert.equal(reduce(s, { t: 'BOOST', ids: [a[0]], mode: 'weird' }).cards[a[0]].boost, undefined);
});

/* ----- bonuses per counter: Joraga Warcaller and friends ----- */
const WARCALLER = 'Multikicker {1}{G}\nJoraga Warcaller enters with a +1/+1 counter on it for each time it was kicked.\nOther Elf creatures you control get +1/+1 for each +1/+1 counter on this creature.';
Object.assign(db, {
  warcaller: { name: 'Joraga Warcaller', type: 'Creature — Elf Warrior', power: '1', toughness: '1', text: WARCALLER },
  blight: { name: 'Blight', type: 'Enchantment', text: 'Creatures your opponents control get -1/-1 for each plague counter on this enchantment.' },
  clamavus: { name: 'Clamavus', type: 'Creature — Tyranid', power: '1', toughness: '1', text: 'Proclamator Hailer — Each creature you control gets +1/+1 for each +1/+1 counter on it.' },
  adaptive: { name: 'Evolving Adaptive', type: 'Creature — Phyrexian', power: '0', toughness: '1', text: 'This creature gets +1/+1 for each oil counter on it.' },
  door: { name: 'Door of Destinies', type: 'Artifact', text: 'Creatures you control of the chosen type get +1/+1 for each charge counter on this artifact.' },
});
const count = (s, id, d, kind) => run(s, { t: 'COUNTER', ids: [id], d, ...(kind ? { kind } : {}) });

test('Joraga Warcaller: the other Elves grow with its +1/+1 counters, and shrink back', () => {
  let { s, a } = table({ s1: ['warcaller', 'elf', 'zombie'] });
  const [joraga, elf, zombie] = a;
  assert.equal(pt(s, elf), '1/1', 'no counters yet');
  assert.deepEqual(bonusParts(s, db, s.cards[elf]), []);
  s = count(s, joraga, 3);
  assert.equal(pt(s, joraga), '4/4', 'itself: only its counters');
  assert.equal(pt(s, elf), '4/4');
  assert.equal(pt(s, zombie), '2/2');
  assert.equal(describeBoost(givenBy(db, s.cards[joraga])[0]), '+3/+3 to other Elf you control (3 counters)');
  assert.equal(pt(count(s, joraga, -2), elf), '2/2');
  assert.equal(pt(count(s, joraga, 2, 'generic'), elf), '4/4', 'other kinds of counter don\'t count');
  assert.equal(pt(count(s, joraga, -5), elf), '1/1', '-1/-1 counters don\'t count as negative +1/+1');
});

test('-1/-1 per counter kills what it takes to 0 toughness, as the counter goes on', () => {
  const { s, a, h } = table({ s1: ['blight'], horde: ['zombie', 'skeleton'] });
  const one = count(s, a[0], 1, 'generic');
  assert.equal(pt(one, h[0]), '1/1');
  assert.deepEqual(settleBoard(s, one, db).die, [h[1]]);
  assert.deepEqual(settleBoard(one, count(one, a[0], 1, 'generic'), db).die.includes(h[0]), true);
});

test('counters on each creature, and on the card itself', () => {
  let { s, a } = table({ s1: ['clamavus', 'elf', 'zombie', 'adaptive'] });
  s = count(s, a[1], 2);
  assert.equal(pt(s, a[1]), '5/5');
  assert.equal(pt(s, a[2]), '2/2');
  s = count(s, a[3], 2, 'generic');
  assert.equal(pt(s, a[3]), '2/3');
});

test('"of the chosen type" isn\'t read, but its own setting keeps the numbers per counter', () => {
  let { s, a } = table({ s1: ['door', 'elf'] });
  s = count(s, a[0], 2, 'generic');
  assert.equal(pt(s, a[1]), '1/1');
  s = run(s, { t: 'BOOST', ids: [a[0]], mode: 'all' });
  assert.equal(pt(s, a[1]), '3/3');
  assert.equal(pt(count(s, a[0], 1, 'generic'), a[1]), '4/4');
});

test('per-counter wordings: the card by name, any counter, X; and what stays unread', () => {
  const one = (t, n) => { const [b, ...more] = boosts(t, n); assert.ok(b && !more.length, t); return [b.p, b.t, b.per, b.on, !!b.other]; };
  assert.deepEqual(one('Other Bird creatures get +1/+1 for each feather counter on Kangee.', 'Kangee, Aerie Keeper'), [1, 1, 'mark', 'src', true]);
  assert.deepEqual(one('Other Humans you control get +1/+1 for each counter on Kyler.', 'Kyler, Sigardian Emissary'), [1, 1, 'any', 'src', true]);
  assert.deepEqual(one('All creatures get +1/+0 for each time counter on this artifact.'), [1, 0, 'mark', 'src', false]);
  assert.deepEqual(one('Other creatures you control get +X/+X, where X is the number of +1/+1 counters on this creature.'), [1, 1, 'plus', 'src', true]);
  for (const t of ['This creature gets +1/+1 for each other creature you control with a +1/+1 counter on it.',
    'Other Elves you control get +1/+1 for each +1/+1 counter on target creature.',
    '{5}{G}: Until end of turn, other Elves you control gain vigilance and get +1/+1 for each +1/+1 counter on this creature.',
    'Enchanted creature gets +1/+1 for each +1/+1 counter on this Aura.', 'Other creatures you control get +X/+X, where X is the number of Elves you control.'])
    assert.equal(boosts(t).length, 0, t);
});

test('Auras and Equipment: their bonus goes to the creature they are on, and combat counts it', () => {
  const b = t => boosts(t).map(x => [x.p, x.t, !!x.attached]);
  assert.deepEqual(b('Enchanted creature gets +2/+0 and has trample.'), [[2, 0, true]]);
  assert.deepEqual(b('Equipped creature gets +1/+1 and has vigilance, trample, and lifelink.'), [[1, 1, true]]);
  assert.deepEqual(b('Equipped creature has first strike and gets +2/+2.'), [[2, 2, true]]);
  assert.deepEqual(b('Enchanted creature gets -2/-2.'), [[-2, -2, true]]);
  for (const no of ['As long as equipped creature is a Human, it gets +1/+1.', 'Equipped creature gets +1/+0 for each artifact you control.', 'During your turn, equipped creature gets +2/+0.'])
    assert.deepEqual(b(no), [], no);
  assert.equal(describeBoost(boosts('Equipped creature gets +1/+1.')[0]), "+1/+1 to the creature it's attached to");
  const cre = (p, t) => ({ type: 'Creature — Elf', power: String(p), toughness: String(t), text: '' });
  const d = { elf: cre(2, 2), germ: cre(0, 0), rancor: { type: 'Enchantment — Aura', text: 'Enchanted creature gets +2/+0 and has trample.' },
    skull: { type: 'Artifact — Equipment', text: 'Equipped creature gets +4/+4 and has vigilance and lifelink.' }, weak: { type: 'Enchantment — Aura', text: 'Enchanted creature gets -2/-2.' } };
  const make = (ref, creature) => ({ t: 'CREATE', ref, name: ref, n: 1, creature });
  let s = run(skipSetup(game([card('X')])), { t: 'SEAT', seat: 's1', name: 'Ann' }, make('elf', true), make('elf', true), make('germ', true), make('rancor'), make('skull'), make('weak'),
    { t: 'CREATE', owner: 's1', ref: 'elf', name: 'elf', n: 1, creature: true });
  const [e1, e2, germ, rancor, skull, weak] = s.zones.battlefield, pt = (st, id) => { const { p, t } = power(st, d, st.cards[id]); return `${p}/${t}`; };
  const on = (st, id, host) => run(st, { t: 'ATTACH', id, host });
  s = on(s, rancor, e1);
  assert.deepEqual([pt(s, e1), pt(s, e2)], ['4/2', '2/2']);
  assert.deepEqual(bonusParts(s, d, s.cards[e1]).map(x => x.label), ['from rancor']);
  const fight = run(s, { t: 'START_HORDE_TURN' }, { t: 'PHASE', phase: 'main' }, { t: 'BEGIN_COMBAT', ids: [e1] }, { t: 'BLOCK', ids: [e1], v: true, by: s.seats.s1.zones.battlefield[0] });
  assert.equal(combatHits(fight, d).damage, 2, '4 trample over a 2/2');
  assert.equal(pt(on(s, rancor, e2), e1), '2/2', 'moved to another creature');
  // Toughness: it can kill, and losing it can too.
  const weaker = on(s, weak, e2);
  assert.deepEqual(settleBoard(s, weaker, d).die, [e2]);
  const g = on(s, skull, germ);
  assert.equal(pt(g, germ), '4/4');
  assert.deepEqual(settleBoard(g, on(g, skull, e1), d).die, [germ]);
});
