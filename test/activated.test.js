// Activated abilities: reading them (activated.js), paying for them and what they do on the stack. Real card texts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cantPay, costText, payment, readActivated, worthOffering } from '../horde/js/activated.js';
import { planLine, automatic } from '../horde/js/effects.js';
import { topOf } from '../horde/js/stack.js';
import { card, game, idOf, idsOf, run, skipSetup, zoneOf } from './helpers.js';
import { act, down, resolveTop } from './table.js';

const cre = (name, text, more = {}) => ({ name, type: 'Creature — Elf', power: '1', toughness: '1', text, ...more });
const DB = {
  zop: cre('Zopandrel, Hunger Dominus', 'Reach\nAt the beginning of each combat, double the power and toughness of each creature you control until end of turn.\n{G/P}{G/P}, Sacrifice two other creatures: Put an indestructible counter on Zopandrel. ({G/P} can be paid with either {G} or 2 life.)'),
  ballista: cre('Walking Ballista', 'This creature enters with X +1/+1 counters on it.\n{4}: Put a +1/+1 counter on this creature.\nRemove a +1/+1 counter from this creature: It deals 1 damage to any target.'),
  clue: { name: 'Clue', type: 'Token Artifact — Clue', text: '{2}, Sacrifice this token: Draw a card.' },
  walker: { name: 'Walker', type: 'Legendary Planeswalker — Test', loyalty: '3', text: '+1: Draw a card.\n−2: Destroy target creature.\n0: You gain 1 life.' },
  elf: cre('Elf', '{T}: Add {G}.'), bear: cre('Bear', ''),
  artist: cre('Juri', 'Whenever you sacrifice a permanent, you gain 1 life.'),
};
const read = k => readActivated(DB[k].text, DB[k].type, DB[k].name);
const make = (ref, n = 1) => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: /Creature/.test(DB[ref].type), owner: 's1' });
const table = (...board) => run(skipSetup(game([card('X'), card('Y')])), { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', hand: 0, order: [0, 1],
  entries: ['bear', 'bear'].map(ref => ({ ref, name: 'Bear', section: 'main', creature: true })) }, ...board.map(x => make(x)));
// As ui/activate.js does it: on the stack first, then paid for.
function activate(s, name, i) {
  const id = idOf(s, name), c = s.cards[id], a = readActivated(DB[c.ref].text, DB[c.ref].type, name)[i];
  const item = { ref: c.ref, name, when: 'activated', i, owner: 's1', srcs: [id] };
  return [{ t: 'STACK_PUSH', items: [item] }, ...payment(c, a.pay)].reduce((st, x) => act(st, DB, x), s);
}

test('costs and effects are read apart; what a player chooses to pay becomes the first step', () => {
  const [z] = read('zop');
  assert.deepEqual([z.cost, z.pay.mana, z.pay.choose], ['{G/P}{G/P}, Sacrifice two other creatures', '{G/P}{G/P}', ['Sacrifice two other creatures']]);
  assert.equal(z.resolves, 'Sacrifice two other creatures. Put an indestructible counter on Zopandrel.');
  assert.deepEqual(read('ballista').map(a => a.pay.counters), [undefined, { n: 1, kind: 'plus' }]);
  assert.deepEqual(read('walker').map(a => [a.cost, a.pay.counters?.n, a.sorcery]), [['+1', -1, true], ['-2', 2, true], ['0', undefined, true]]);
  const one = (text, type = 'Creature — X') => readActivated(text, type, 'Card')[0];
  assert.equal(one('{1}: Draw a card. Activate only as a sorcery.').effect, 'Draw a card.');
  assert.equal(one('Boast — {1}{W}: Draw a card. (Activate only if this creature attacked.)').cost, '{1}{W}');
  assert.equal(one('{T}, Pay 2 life: Draw a card.').pay.life, 2);
  assert.deepEqual(one('Tap an untapped creature you control: Draw a card.').pay.other, ['Tap an untapped creature you control']);
  assert.match(one('{2}: Choose one —\n• Draw a card.\n• You gain 3 life.').resolves, /• You gain 3 life/);
  assert.equal(costText('{2}{G}, {T}, Sacrifice this token'), '2G, tap, sacrifice this token');
  assert.equal(costText('{G/P}{G/P}, {X}{2}'), 'G/P G/P, X2');
});

test('not activated abilities: triggers, quoted text, spells, and those used from a hand or a graveyard', () => {
  for (const [text, type] of [['Whenever you pay {2}: draw', 'Creature'], ['Creatures you control have "{T}: Add {G}."', 'Creature'], ['{1}: Draw a card.', 'Instant'],
    ['{2}, Discard this card: Draw a card.', 'Creature'], ['{2}, Exile this card from your graveyard: Draw a card.', 'Creature'], ['Equip {2}', 'Artifact']])
    assert.deepEqual([...readActivated(text, type, 'Card')], [], text);
});

test('mana abilities use no stack; a plain "tap: add" isn\'t offered', () => {
  assert.equal(worthOffering(read('elf')[0]), false);
  const t = readActivated('{T}, Sacrifice this token: Add one mana of any color.', 'Artifact — Treasure', 'Treasure')[0];
  assert.deepEqual([worthOffering(t), t.mana, t.resolves], [true, true, '']);
  assert.equal(readActivated('Sacrifice a creature: Add {C}{C}.', 'Artifact', 'Altar')[0].resolves, 'Sacrifice a creature.', 'but its sacrifice is chosen there');
});

test('what can\'t be paid says so', () => {
  assert.match(cantPay({ name: 'Elf', tapped: true }, { tap: true }), /already tapped/);
  assert.match(cantPay({ name: 'B', counters: 0 }, { counters: { n: 1, kind: 'plus' } }), /enough counters/);
  assert.match(cantPay({ name: 'W' }, { counters: { n: 2, kind: 'loyalty' } }, 1), /enough loyalty/);
  assert.equal(cantPay({ name: 'W' }, { counters: { n: -1, kind: 'loyalty' } }, 0), null);
});

test('a Clue is sacrificed, what that sets off resolves first, then its card is drawn', () => {
  let s = activate(table('clue', 'artist'), 'Clue', 0);
  assert.equal(idsOf(s, 'Clue').length, 0);
  assert.deepEqual(down(s), ['Juri', 'Clue']);
  s = resolveTop(resolveTop(s, DB), DB);
  assert.deepEqual([s.life, s.seats.s1.zones.hand.length], [21, 1]);
});

test('Zopandrel: the two creatures are chosen on the stack, then the counter is put on', () => {
  let s = activate(table('zop', 'bear', 'bear', 'bear'), 'Zopandrel, Hunger Dominus', 0);
  const bears = idsOf(s, 'Bear').filter(id => zoneOf(s, id) === 'battlefield'), line = planLine(s, DB, topOf(s));
  assert.equal(automatic(line, topOf(s)), false, 'a choice');
  assert.equal(line.plans[0].pick.need, 2);
  s = resolveTop(s, DB, { choice: { picks: { 0: bears.slice(0, 2) } } });
  assert.deepEqual([s.cards[bears[0]], s.cards[bears[1]], s.cards[bears[2]].name], [undefined, undefined, 'Bear']);
  assert.equal(s.cards[idOf(s, 'Zopandrel, Hunger Dominus')].marks, 1);
});

test('a planeswalker\'s loyalty changes, and the switch for triggered abilities doesn\'t stop it', () => {
  let s = run(table('walker'), { t: 'SET_OPT', k: 'triggers', v: false, seat: 's1' });
  s = activate(s, 'Walker', 0);
  assert.equal(s.cards[idOf(s, 'Walker')].loy, 1);
  assert.ok(automatic(planLine(s, DB, topOf(s)), topOf(s)));
  assert.equal(resolveTop(s, DB).seats.s1.zones.hand.length, 1);
});
