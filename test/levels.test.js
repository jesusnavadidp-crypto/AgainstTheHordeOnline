// Cards that level up: Classes, "Level up" creatures, Station; and crewing Vehicles. Real card texts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validAction } from '../horde/js/actions.js';
import { cantPay, payment, readActivated } from '../horde/js/activated.js';
import { crewOf, crews, levelMark } from '../horde/js/levels.js';
import { autoLane, face, kwOn, marksText, power, printed, survivorCanAttack } from '../horde/js/rules.js';
import { card, game, idOf, run, skipSetup } from './helpers.js';
import { act, resolveAll } from './table.js';

const cre = (name, p, t, text = '') => ({ name, type: 'Creature — Human', text, power: String(p), toughness: String(t) });
const DB = {
  x: { name: 'X', type: 'Creature', text: '' }, bear: cre('Bear', 2, 2), ogre: cre('Ogre', 5, 5), elf: cre('Elf', 1, 1),
  barbarian: { name: 'Barbarian Class', type: 'Enchantment — Class', text: '(Gain the next level as a sorcery to add its ability.)\nIf you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll.\n{1}{R}: Level 2\nWhenever you roll one or more dice, target creature you control gets +2/+0 and gains menace until end of turn.\n{2}{R}: Level 3\nCreatures you control have haste.' },
  wizard: { name: 'Wizard Class', type: 'Enchantment — Class', text: '(Gain the next level as a sorcery to add its ability.)\nYou have no maximum hand size.\n{2}{U}: Level 2\nWhen this Class becomes level 2, draw two cards.\n{4}{U}: Level 3\nWhenever you draw a card, put a +1/+1 counter on target creature you control.' },
  student: cre('Student of Warfare', 1, 1, 'Level up {W} ({W}: Put a level counter on this. Level up only as a sorcery.)\nLEVEL 2-6\n3/3\nFirst strike\nLEVEL 7+\n4/4\nDouble strike'),
  dragonlord: cre('Kargan Dragonlord', 2, 2, 'Level up {R} ({R}: Put a level counter on this. Level up only as a sorcery.)\nLEVEL 4-7\n4/4\nFlying\nLEVEL 8+\n8/8\nFlying, trample\n{R}: This creature gets +1/+0 until end of turn.'),
  craft: { name: 'Uthros Research Craft', type: 'Artifact — Spacecraft', power: '0', toughness: '8', text: "Station (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery. It's an artifact creature at 12+.)\n3+ | Whenever you cast an artifact spell, draw a card. Put a charge counter on this Spacecraft.\n12+ | Flying\nThis Spacecraft gets +1/+0 for each artifact you control." },
  altar: { name: 'Susur Secundi, Void Altar', type: 'Land — Planet', text: 'This land enters tapped.\n{T}: Add {B}.\nStation (Tap another creature you control: Put charge counters equal to its power on this Planet. Station only as a sorcery.)\n12+ | {1}{B}, {T}, Pay 2 life, Sacrifice a creature: Draw cards equal to the sacrificed creature\'s power. Activate only as a sorcery.' },
  copter: { name: "Smuggler's Copter", type: 'Artifact — Vehicle', power: '3', toughness: '3', text: 'Flying\nWhenever this Vehicle attacks or blocks, you may draw a card. If you do, discard a card.\nCrew 1 (Tap any number of creatures you control with total power 1 or more: This Vehicle becomes an artifact creature until end of turn.)' },
};
const seat = s => run(s, { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', hand: 2, order: [...Array(12).keys()], entries: Array.from({ length: 12 }, () => ({ ref: 'x', name: 'X', section: 'main', creature: true })) });
const table = (...refs) => refs.reduce((s, ref) => run(s, { t: 'CREATE', ref, name: DB[ref].name, n: 1, creature: /Creature/.test(DB[ref].type), owner: 's1' }), seat(skipSetup(game(Array.from({ length: 8 }, () => card('X'))))));
const on = (s, ref) => s.cards[idOf(s, DB[ref].name)];
const now = (s, ref) => face(DB, on(s, ref));
// Activates ability `i` as activate.js does, and resolves everything.
function use(s, ref, i = 0, text) {
  const c = on(s, ref), a = text ? null : readActivated(face(DB, c).text, face(DB, c).type, c.name)[i];
  assert.ok(text || a, `${ref} has ability ${i}`);
  s = act(s, DB, { t: 'STACK_PUSH', items: [{ ref, name: c.name, when: 'activated', i, owner: 's1', srcs: [c.id], ...(text ? { text } : levelMark(printed(DB, c), c)) }] });
  if (a) { assert.equal(cantPay(c, a.pay), null); for (const x of payment(c, a.pay)) s = act(s, DB, x); }
  return resolveAll(s, DB).s;
}

test('a Class has only the abilities of its level, and gains the next one', () => {
  let s = table('barbarian', 'bear');
  assert.equal(marksText(DB, on(s, 'barbarian')), 'Level 1');
  assert.deepEqual(readActivated(now(s, 'barbarian').text, 'Enchantment — Class', 'Barbarian Class').map(a => a.cost), ['{1}{R}']);
  assert.equal(kwOn(s, DB, on(s, 'bear'), 'haste'), false);
  s = use(s, 'barbarian');
  assert.equal(on(s, 'barbarian').level, 2);
  assert.match(now(s, 'barbarian').text, /Whenever you roll/);
  assert.equal(kwOn(s, DB, on(s, 'bear'), 'haste'), false);
  s = use(s, 'barbarian');
  assert.equal(marksText(DB, on(s, 'barbarian')), 'Level 3');
  assert.equal(kwOn(s, DB, on(s, 'bear'), 'haste'), true, 'creatures have haste at level 3');
  assert.deepEqual(readActivated(now(s, 'barbarian').text, 'Enchantment — Class', ''), [], 'no level after the last');
});

test('"When this Class becomes level 2" triggers, and its level ends when it leaves', () => {
  let s = table('wizard', 'bear');
  const hand = s.seats.s1.zones.hand.length;
  s = use(s, 'wizard');
  assert.equal(s.seats.s1.zones.hand.length, hand + 2);
  const id = on(s, 'wizard').id;
  s = run(s, { t: 'LEVEL', ids: [id], n: 1 });
  assert.equal(s.cards[id].level, undefined);
  assert.ok(validAction({ t: 'LEVEL', ids: [1], n: 3 }) && !validAction({ t: 'LEVEL', ids: [1], n: 0 }) && !validAction({ t: 'LEVEL', ids: [1] }));
});

test('a "Level up" creature takes the size and abilities of its level counters', () => {
  let s = table('student', 'dragonlord');
  const size = ref => { const { p, t } = power(s, DB, on(s, ref)); return `${p}/${t}`; };
  assert.equal(size('student'), '1/1');
  assert.equal(kwOn(s, DB, on(s, 'student'), 'first strike'), false);
  s = use(use(s, 'student'), 'student');
  assert.equal(size('student'), '3/3');
  assert.equal(kwOn(s, DB, on(s, 'student'), 'first strike'), true);
  s = run(s, { t: 'COUNTER', ids: [on(s, 'student').id], d: 5, kind: 'generic' });
  assert.equal(size('student'), '4/4');
  assert.deepEqual(['first strike', 'double strike'].map(k => kwOn(s, DB, on(s, 'student'), k)), [false, true]);
  s = run(s, { t: 'COUNTER', ids: [on(s, 'dragonlord').id], d: 8, kind: 'generic' });
  s = use(s, 'dragonlord', 1);
  assert.equal(size('dragonlord'), '9/8', 'its level 8 ability');
});

test('Station: charge counters, the abilities of each number, and a creature at the last', () => {
  let s = table('craft', 'ogre');
  assert.equal(marksText(DB, on(s, 'craft')), '◆ 0/3');
  s = use(s, 'craft', 0, 'Put 5 charge counters on ~.');
  assert.equal(on(s, 'craft').marks, 5);
  assert.match(now(s, 'craft').text, /artifact spell/);
  assert.equal(on(s, 'craft').creature, false);
  assert.equal(autoLane(DB, on(s, 'craft')), 'oth');
  s = use(s, 'craft', 0, 'Put 7 charge counters on ~.');
  assert.equal(on(s, 'craft').creature, true);
  assert.equal(autoLane(DB, on(s, 'craft')), 'cre');
  assert.equal(kwOn(s, DB, on(s, 'craft'), 'flying'), true);
  assert.deepEqual([power(s, DB, on(s, 'craft')).p, power(s, DB, on(s, 'craft')).t], [1, 8], '+1/+0 for itself, an artifact');
  s = act(s, DB, { t: 'COUNTER', ids: [on(s, 'craft').id], d: -3, kind: 'generic' });
  assert.equal(on(s, 'craft').creature, false, 'not with fewer');
  const t = table('altar');
  assert.equal(readActivated(now(t, 'altar').text, 'Land — Planet', '').length, 1, 'only its mana before 12');
  assert.equal(readActivated(face(DB, { ...on(t, 'altar'), marks: 12 }).text, 'Land — Planet', '').length, 2);
});

test('a crewed Vehicle is a creature until end of turn', () => {
  let s = table('copter', 'bear');
  const crew = 'This Vehicle becomes an artifact creature until end of turn.', can = () => survivorCanAttack(s, DB, on(s, 'copter'));
  assert.equal(crewOf(DB.copter), 1);
  assert.equal(can(), false);
  s = run(s, { t: 'END_SURVIVOR_TURN' }, { t: 'START_HORDE_TURN' });
  s = use(s, 'copter', 0, crew);
  assert.equal(on(s, 'copter').creature, true);
  assert.match(now(s, 'copter').type, /^Artifact Creature — Vehicle$/);
  const own = act(table('copter', 'bear'), DB, { t: 'ANIMATE', ids: [on(table('copter', 'bear'), 'copter').id], v: true, eot: true });
  assert.equal(on(own, 'copter').creature, true);
  assert.equal(on(run(own, { t: 'END_SURVIVOR_TURN' }, { t: 'START_HORDE_TURN' }), 'copter').creature, false, 'it ends with the turn');
  const entries = run(s, { t: 'CLONE', id: on(s, 'copter').id, n: 1, owner: 's1' });
  assert.equal(entries.cards[entries.nextId - 1].creature, false, 'a copy of it isn\'t crewed');
  const id = on(s, 'copter').id, gone = run(s, { t: 'MOVE', ids: [id], to: 'exile' });
  assert.ok(!gone.cards[id] || !gone.cards[id].creature);
});

test('who crews: one creature that can alone, or the smaller ones together', () => {
  const list = [{ id: 1, name: 'Elf', p: 1 }, { id: 2, name: 'Bear', p: 2 }, { id: 3, name: 'Bear', p: 2 }, { id: 4, name: 'Ogre', p: 5 }, { id: 5, name: 'Wall', p: 0 }];
  assert.deepEqual(crews(list, 3).map(x => x.ids), [[4], [3, 2]]);
  assert.deepEqual(crews(list, 1).map(x => x.names[0]), ['Elf', 'Bear', 'Ogre']);
  assert.deepEqual(crews(list.slice(0, 2), 4), []);
});

test('a Vehicle that is a creature "as long as" it has counters, or there are enough of them', () => {
  const db = { ...DB,
    balloon: { name: 'War Balloon', type: 'Artifact — Vehicle', power: '4', toughness: '3', text: "Flying\n{1}: Put a fire counter on this Vehicle.\nAs long as this Vehicle has three or more fire counters on it, it's an artifact creature.\nCrew 3" },
    airship: { name: 'Phoenix Fleet Airship', type: 'Artifact — Vehicle', power: '4', toughness: '4', text: 'Flying\nAs long as you control eight or more permanents named Phoenix Fleet Airship, this Vehicle is an artifact creature.\nCrew 1' } };
  const make = (s, ref, n) => act(s, db, { t: 'CREATE', ref, name: db[ref].name, n, creature: false });
  let s = make(table(), 'balloon', 1);
  const id = idOf(s, 'War Balloon'), put = d => { s = act(s, db, { t: 'COUNTER', ids: [id], d, kind: 'generic' }); return s.cards[id].creature; };
  assert.deepEqual([put(2), put(1), put(-1)], [false, true, false]);
  s = make(s, 'airship', 7);
  assert.equal(s.cards[idOf(s, 'Phoenix Fleet Airship')].creature, false);
  s = make(s, 'airship', 1);
  assert.equal(Object.values(s.cards).filter(c => c.ref === 'airship' && c.creature).length, 8);
});
