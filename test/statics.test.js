// Static abilities that count something or hold only while something is so, with real card texts (cardtext.js, rules.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boosts, describeBoost, kwGrants, starValues } from '../horde/js/cardtext.js';
import { entersTapped, entersTappedWhen, kwOn, power, settleBoard } from '../horde/js/rules.js';
import { parseGroup, select } from '../horde/js/effects/groups.js';
import { holds } from '../horde/js/effects/conditions.js';
import { card, game, idOf, idsOf, run, skipSetup } from './helpers.js';
import { act, resolveAll } from './table.js';

const cre = (name, kind, p, t, text = '') => ({ name, type: `Creature — ${kind}`, power: String(p), toughness: String(t), text, colors: ['G'] });
const land = (name, text = '', kind = '') => ({ name, type: `Land${kind && ' — ' + kind}`, text });
const DB = {
  mob: cre('Squirrel Mob', 'Squirrel', 2, 2, 'This creature gets +1/+1 for each other Squirrel on the battlefield.'), squirrel: cre('Squirrel', 'Squirrel', 1, 1),
  baloth: cre('Thunderfoot Baloth', 'Beast', 5, 5, 'Trample\nLieutenant — As long as you control your commander, this creature gets +2/+2 and other creatures you control get +2/+2 and have trample.'),
  bugen: { ...cre('Bugenhagen, Wise Elder', 'Human Shaman', 1, 3, 'Reach\nAt the beginning of your upkeep, if you control a creature with power 7 or greater, draw a card.\n{T}: Add one mana of any color.'), type: 'Legendary Creature — Human Shaman' },
  wurm: cre('Wurm', 'Wurm', 7, 7), bear: cre('Bear', 'Bear', 2, 2), boss: cre('Boss', 'Elf', 5, 5),
  legion: cre('Sliver Legion', 'Sliver', 7, 7, 'All Sliver creatures get +1/+1 for each other Sliver on the battlefield.'),
  plate: { name: 'Plating', type: 'Artifact — Equipment', text: 'Equipped creature gets +1/+0 for each artifact you control.\nEquip {1}' },
  hulk: cre('Hulk', 'Ogre', 3, 3, 'As long as you control a creature with power 4 or greater, Hulk gets +2/+2 and has vigilance.'),
  crowd: cre('Crowd', 'Elf', '*', '*', "Crowd's power and toughness are each equal to the number of creatures you control."),
  goyf: cre('Lhurgoyf', 'Lhurgoyf', '*', '1+*', "Lhurgoyf's power is equal to the number of creature cards in your graveyard and its toughness is equal to that number plus 1."),
  treasure: { name: 'Treasure', type: 'Token Artifact — Treasure', text: '' },
  crag: land('Rootbound Crag', 'This land enters tapped unless you control a Mountain or a Forest.\n{T}: Add {R} or {G}.'),
  castle: land('Castle Garenbrig', 'This land enters tapped unless you control a Forest.\n{T}: Add {G}.'),
  glade: land('Deathcap Glade', 'This land enters tapped unless you control two or more other lands.'),
  marsh: land('Blooming Marsh', 'This land enters tapped unless you control two or fewer other lands.'),
  cinder: land('Cinder Glade', '({T}: Add {R} or {G}.)\nThis land enters tapped unless you control two or more basic lands.', 'Mountain Forest'),
  stadium: land('Undergrowth Stadium', 'This land enters tapped unless you have two or more opponents.'),
  odd: land('Odd Land', 'This land enters tapped unless you reveal an Elf card from your hand.'),
  forest: { name: 'Forest', type: 'Basic Land — Forest', text: '' }, swamp: { name: 'Swamp', type: 'Basic Land — Swamp', text: '' },
};
const make = (ref, owner = 's1', n = 1) => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: /Creature/.test(DB[ref].type), ...(owner && { owner }) });
const table = (...refs) => run(skipSetup(game([card('X'), card('Y')])), { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', hand: 0,
  entries: [{ ref: 'boss', name: 'Boss', section: 'commander', creature: true }, ...Array(5).fill({ ref: 'bear', name: 'Bear', section: 'main', creature: true })] }, ...refs.map(r => make(r)));
const pt = (s, name) => { const { p, t } = power(s, DB, s.cards[idOf(s, name)]); return `${p}/${t}`; };

test('Squirrel Mob counts the other Squirrels, on every side', () => {
  const s = run(table('mob', 'squirrel', 'squirrel', 'bear'), make('squirrel', null));
  assert.equal(pt(s, 'Squirrel Mob'), '5/5');
  assert.equal(pt(s, 'Squirrel'), '1/1');
  assert.equal(describeBoost(boosts(DB.mob.text)[0]), '+1/+1 to itself for each other squirrel on the battlefield');
  const fewer = run(s, { t: 'COUNTER', ids: idsOf(s, 'Squirrel Mob'), d: -3 });
  const after = run(fewer, { t: 'MOVE', ids: idsOf(s, 'Squirrel').slice(0, 2), to: 'graveyard' });
  assert.deepEqual(settleBoard(fewer, after, DB).die, idsOf(s, 'Squirrel Mob'), 'and dies when too few are left');
});

test('counted bonuses for a group, for what an Equipment is on, and as X', () => {
  assert.equal(pt(table('legion', 'legion'), 'Sliver Legion'), '9/9');
  let s = table('plate', 'treasure', 'bear');
  s = run(s, { t: 'ATTACH', id: idOf(s, 'Plating'), host: s.seats.s1.zones.battlefield[2] });
  assert.equal(power(s, DB, s.cards[s.seats.s1.zones.battlefield[2]]).p, 4);
  const [b] = boosts('Other creatures you control get +X/+X, where X is the number of Elves you control.');
  assert.deepEqual([b.p, b.t, b.other, b.count], [1, 1, true, 'the number of elves you control']);
});

test('Thunderfoot Baloth: only while you control your own commander', () => {
  let s = table('baloth', 'bear');
  const bear = s.seats.s1.zones.battlefield[1], has = st => [pt(st, 'Thunderfoot Baloth'), power(st, DB, st.cards[bear]).p, kwOn(st, DB, st.cards[bear], 'trample')];
  assert.deepEqual(has(s), ['5/5', 2, false]);
  s = run(s, { t: 'MOVE', ids: idsOf(s, 'Boss'), to: 'battlefield' });
  assert.deepEqual(has(s), ['7/7', 4, true]);
  assert.equal(pt(s, 'Boss'), '7/7');
  assert.deepEqual(has(run(s, { t: 'TAKE', ids: idsOf(s, 'Boss'), to: 'battlefield' })), ['5/5', 2, false], 'the Horde took it');
  assert.deepEqual(boosts(DB.baloth.text).map(describeBoost), ['+2/+2 to itself as long as you control your commander', '+2/+2 to other creatures you control as long as you control your commander']);
});

test('conditions that look at power end, also when two cards look at each other', () => {
  assert.equal(pt(table('hulk'), 'Hulk'), '3/3', 'its own bonus doesn\'t make it true');
  assert.equal(pt(table('hulk', 'hulk', 'hulk', 'hulk', 'hulk', 'hulk'), 'Hulk'), '3/3');
  const s = table('hulk', 'hulk', 'wurm');
  assert.equal(pt(s, 'Hulk'), '5/5');
  assert.ok(kwOn(s, DB, s.cards[idOf(s, 'Hulk')], 'vigilance') && !kwOn(s, DB, s.cards[idOf(s, 'Wurm')], 'vigilance'));
});

test('"as long as" at the end, and what isn\'t read', () => {
  const g = kwGrants('This creature has trample as long as it\'s attacking.');
  assert.deepEqual(g.map(x => [x.kw, x.self, x.cond]), [['trample', true, '~ is attacking']]);
  assert.equal(kwGrants('This creature has haste as long as you control another Goblin.').length, 1);
  assert.deepEqual(kwGrants('This creature gets +1/+1 for each Elf you control and has trample.').map(x => [x.kw, x.self]), [['trample', true]]);
  assert.equal(boosts('Skeletons you control and other Zombies you control get +1/+1.').length, 2);
  for (const t of ['This creature gets +2/+2 as long as an opponent is the monarch.', 'As long as enchanted creature is white, it gets +1/+1.']) assert.deepEqual(boosts(t), [], t);
});

test('power and toughness that are counted', () => {
  assert.equal(pt(table('crowd', 'bear', 'treasure'), 'Crowd'), '2/2');
  const s = table('goyf', 'bear', 'bear');
  assert.equal(pt(s, 'Lhurgoyf'), '0/1');
  const dead = run(s, { t: 'SET_OPT', k: 'tokensPersist', v: true }, { t: 'MOVE', ids: s.seats.s1.zones.battlefield.slice(1), to: 'graveyard' });
  assert.equal(pt(dead, 'Lhurgoyf'), '2/3');
  assert.deepEqual(starValues("Odd's power is equal to the number of words on it.", 'Odd'), {});
  assert.deepEqual(starValues("Tarmogoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1.", 'Tarmogoyf'),
    { p: 'the number of card types among cards in all graveyards', t: 'the number of card types among cards in all graveyards', plus: 1 });
});

test('Bugenhagen draws at the upkeep for a creature with power 7: printed, with counters, or with another card\'s bonus', () => {
  const upkeep = (s, setup) => {
    s = setup ? s : run(s, { t: 'START_HORDE_TURN' }, { t: 'BEGIN_COMBAT', ids: [] });
    const hand = s.seats.s1.zones.hand.length;
    s = act(s, DB, setup ? { t: 'END_SURVIVOR_TURN', setupLeft: s.setupLeft } : { t: 'END_COMBAT', damage: 0 });
    return resolveAll(s, DB).s.seats.s1.zones.hand.length - hand - 1;                   // without the turn's own draw
  };
  assert.equal(upkeep(table('bugen', 'bear')), 0);
  assert.equal(upkeep(table('bugen', 'wurm')), 1);
  const s = table('bugen', 'bear');
  assert.equal(upkeep(run(s, { t: 'COUNTER', ids: [s.seats.s1.zones.battlefield[1]], d: 5 })), 1);
  assert.equal(upkeep(table('bugen', 'mob', ...Array(5).fill('squirrel'))), 1, 'Squirrel Mob 7/7');
  const b = table('bugen', 'baloth');
  assert.equal(upkeep(b), 0);
  assert.equal(upkeep(run(b, { t: 'MOVE', ids: idsOf(b, 'Boss'), to: 'battlefield' })), 1, 'Thunderfoot Baloth 7/7');
  const setup = run(game([card('X')]), { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', hand: 0, entries: Array(5).fill({ ref: 'bear', name: 'Bear', section: 'main', creature: true }) }, make('bugen'), make('wurm'));
  assert.equal(upkeep(setup, true), 1, 'in a setup turn too');
});

test('"enters tapped unless…" is checked as it enters', () => {
  const tapped = (ref, ...there) => { const s = table(...there), t = run(s, make(ref)); return entersTapped(s, t, DB).has(DB[ref].name); };
  assert.ok(tapped('crag') && tapped('crag', 'swamp') && !tapped('crag', 'forest') && !tapped('crag', 'cinder'));
  assert.ok(tapped('castle', 'swamp') && !tapped('castle', 'forest'));
  assert.ok(tapped('glade', 'swamp', 'bear') && !tapped('glade', 'swamp', 'forest'));
  assert.ok(!tapped('marsh', 'swamp', 'forest') && tapped('marsh', 'swamp', 'forest', 'forest'));
  assert.ok(tapped('cinder', 'forest', 'castle') && !tapped('cinder', 'forest', 'swamp'));
  assert.ok(tapped('stadium'), 'the Horde is one opponent');
  const s = table(), t = run(s, make('odd'));
  assert.equal(entersTapped(s, t, DB).size, 0);
  assert.deepEqual(entersTappedWhen(s, t, DB), [{ id: idOf(t, 'Odd Land'), tapped: null }], 'it can\'t tell');
  assert.equal(entersTappedWhen(t, t, DB).length, 0, 'not again');
});

test('other conditions, and groups of things that aren\'t creatures', () => {
  let s = table('forest', 'swamp', 'treasure', 'bear', 'plate');
  const is = (w, st = s) => holds(st, DB, { owner: 's1', srcs: [] }, w), n = (g, owner = 's1') => select(s, DB, { owner, srcs: [] }, parseGroup(g)).length;
  assert.deepEqual([is('a player has 13 or less life'), is('a player has 13 or less life', run(s, { t: 'LIFE', d: -7 }))], [false, true]);
  assert.equal(is('you control a legendary creature'), false);
  assert.equal(is('you control a legendary creature', run(s, make('bugen'))), true);
  const setup = run(game([card('X')]), { t: 'SEAT', seat: 's1', name: 'Ann' });
  assert.deepEqual([is('it\'s your first, second, or third turn of the game', setup), is('it\'s your first, second, or third turn of the game', { ...setup, sTurn: 4 })], [true, false]);
  assert.deepEqual([n('each treasure you control'), n('each equipment you control'), n('each mountain or a forest you control'), n('all basic lands you control')], [1, 1, 1, 2]);
  assert.deepEqual([n('each token you control'), n('all creature tokens you control')], [5, 1]);
});
