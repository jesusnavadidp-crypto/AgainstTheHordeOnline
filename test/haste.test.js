// Haste (the card's, its side's setting, the Horde's rule, other cards) and summoning sickness (rules.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attackTaps, kwsGiven, hordeAttackers, kwState, showsSick, summoningSick, survivorCanAttack } from '../horde/js/rules.js';
import { kwGrants } from '../horde/js/cardtext.js';
import { allCopies, stackKey } from '../horde/js/copies.js';
import { card, game, run, skipSetup, castTop } from './helpers.js';

const cr = (sub, text = '') => ({ type: `Creature — ${sub}`, power: '2', toughness: '2', text });
const db = {
  bear: cr('Bear'), goblin: cr('Goblin'), raider: cr('Goblin', 'First strike, haste'), wall: cr('Wall', 'Defender'),
  fervor: { type: 'Enchantment', text: 'Creatures you control have haste.' },
  chieftain: cr('Goblin', 'Haste\nOther Goblin creatures you control get +1/+1 and have haste.'),
  hysteria: { type: 'Enchantment', text: 'All creatures have haste.' },
  boots: { type: 'Artifact — Equipment', text: 'Equipped creature has hexproof and haste.\nEquip {1}' },
  driver: cr('Ogre', 'Whenever another creature you control enters, that creature gets +2/+0 and gains haste until end of turn.'),
  token: { ...cr('Zombie'), token: true },
};
// Ann's setup turn 1, with these in play, entered in this order.
function ann(...refs) {
  let s = run(game([card('Titan', { creature: true })]), { t: 'SEAT', seat: 's1', name: 'Ann' });
  for (const ref of refs) s = run(s, { t: 'CREATE', owner: 's1', ref, name: ref, n: 1, creature: /Creature/.test(db[ref].type) });
  const ids = s.seats.s1.zones.battlefield;
  return { s, ids, c: i => s.cards[ids[i]] };
}

test('a creature that just came in is sick, and no longer on its side\'s next turn', () => {
  const { s, ids, c } = ann('bear');
  assert.ok(summoningSick(s, db, c(0)) && showsSick(s, db, c(0)) && !survivorCanAttack(s, db, c(0)));
  const next = run(s, { t: 'END_SURVIVOR_TURN', setupLeft: 3 });
  assert.ok(!showsSick(next, db, next.cards[ids[0]]) && survivorCanAttack(next, db, next.cards[ids[0]]));
});

test('haste on the card, from the side\'s setting or switched by hand: not sick', () => {
  assert.ok(!summoningSick(ann('raider').s, db, ann('raider').c(0)));
  const { s, ids } = ann('bear', 'raider');
  const on = run(s, { t: 'SIDE_KW', seat: 's1', kw: 'haste', v: true });
  assert.ok(!showsSick(on, db, on.cards[ids[0]]) && survivorCanAttack(on, db, on.cards[ids[0]]));
  const off = run(s, { t: 'SIDE_KW', seat: 's1', kw: 'haste', v: false });
  assert.ok(showsSick(off, db, off.cards[ids[1]]), 'Inactive takes it from a card that has it printed');
  const hand = run(s, { t: 'KW', ids: [ids[0]], kw: 'haste', on: true });
  assert.ok(!showsSick(hand, db, hand.cards[ids[0]]));
});

test('haste from another card in play, its name with it', () => {
  const f = ann('bear', 'fervor');
  assert.deepEqual(kwState(f.s, db, f.c(0), 'haste'), { on: true, from: 'other', by: 'fervor' });
  assert.ok(survivorCanAttack(f.s, db, f.c(0)));
  const gone = run(f.s, { t: 'MOVE', ids: [f.ids[1]], to: 'graveyard' });
  assert.ok(showsSick(gone, db, gone.cards[f.ids[0]]), 'sick again without it');
  const g = ann('chieftain', 'goblin', 'bear');
  assert.deepEqual([0, 1, 2].map(i => summoningSick(g.s, db, g.c(i))), [false, false, true]);
  // The Horde's card doesn't help Ann; one for everybody does.
  const h = run(ann('bear').s, { t: 'CREATE', ref: 'fervor', name: 'fervor', n: 1, creature: false });
  const bear = h.seats.s1.zones.battlefield[0];
  assert.equal(kwsGiven(h, db, h.cards[bear]).get('haste'), undefined);
  const all = run(h, { t: 'CREATE', ref: 'hysteria', name: 'hysteria', n: 1, creature: false });
  assert.equal(kwsGiven(all, db, all.cards[bear]).get('haste'), 'hysteria');
});

test('Equipment gives it only to the creature wearing it', () => {
  const { s, ids } = ann('bear', 'goblin', 'boots');
  const on = run(s, { t: 'ATTACH', id: ids[2], host: ids[0] });
  assert.equal(kwsGiven(on, db, on.cards[ids[0]]).get('haste'), 'boots');
  assert.equal(kwsGiven(on, db, on.cards[ids[1]]).get('haste'), undefined);
});

test('"whenever a creature enters, it gains haste" reaches only the ones that enter after its card', () => {
  const { s, c } = ann('bear', 'driver', 'goblin');
  assert.deepEqual([0, 1, 2].map(i => summoningSick(s, db, c(i))), [true, true, false]);
});

test('haste from text: what it reads and what it leaves alone', () => {
  const n = t => kwGrants(t).filter(g => g.kw === 'haste').length;
  for (const t of ['Goblins you control have haste.', 'Creatures you control have trample and haste.', 'Creature tokens you control have haste.',
    'Enchanted creature gets +1/+0 and has haste.', 'Whenever a creature enters under your control, it gains haste until end of turn.',
    'Whenever a Dragon you control enters, it gains haste until end of turn.', 'All Sliver creatures have haste.'])
    assert.equal(n(t), 1, t);
  for (const t of ['', 'Flying, haste', '{R}: Creatures you control gain haste until end of turn.', 'Target creature gains haste until end of turn.',
    'As long as you control a Mountain, creatures you control have haste.', 'Creatures you control gain haste until end of turn.',
    'This creature has haste as long as you control another Goblin.', 'Creatures your opponents control lose haste.',
    'Whenever a creature you control enters, you may pay {1}. If you do, it gains haste until end of turn.'])
    assert.equal(n(t), 0, t);
  assert.ok(kwGrants('Attacking creatures you control have haste.')[0].attacking, 'only once it attacks: it lets nothing attack');
});

test('the Horde: its deck\'s rule, its setting and its cards; a sick creature stays out of the attack', () => {
  let s = skipSetup(game([card('titan', { ref: 'bear', creature: true }), card('wall', { ref: 'wall', creature: true })]));
  s = castTop(run(s, { t: 'START_HORDE_TURN' }), 2);
  const [bear, wall] = s.zones.battlefield;
  assert.deepEqual(kwState(s, db, s.cards[bear], 'haste'), { on: true, from: 'rule' });
  assert.deepEqual(hordeAttackers(s, db), [bear]);
  s.deck.haste = 'tokens';
  assert.ok(showsSick(s, db, s.cards[bear]) && !showsSick(s, db, s.cards[wall]), 'a defender isn\'t marked: it stays home anyway');
  assert.ok(!summoningSick(s, db, { ...s.cards[bear], token: true }));
  assert.deepEqual(hordeAttackers(s, db), []);
  const on = run(s, { t: 'SIDE_KW', kw: 'haste', v: true });
  assert.deepEqual(hordeAttackers(on, db), [bear]);
  const f = run(s, { t: 'CREATE', ref: 'fervor', name: 'fervor', n: 1, creature: false });
  assert.deepEqual(hordeAttackers(f, db), [bear]);
  s = run(s, { t: 'BEGIN_COMBAT', ids: [], tap: attackTaps(s, db, []) }, { t: 'END_COMBAT', damage: 0 });
  assert.ok(!showsSick(s, db, s.cards[bear]), 'not marked on the Survivors\' turn');
});

test('sick tokens stack apart from the ones that can attack', () => {
  let { s } = ann('token');
  s = run(s, { t: 'END_SURVIVOR_TURN', setupLeft: 3 }, { t: 'CREATE', owner: 's1', ref: 'token', name: 'token', n: 2, creature: true });
  for (const id of s.seats.s1.zones.battlefield) s.cards[id].token = true;
  const [old, a, b] = s.seats.s1.zones.battlefield;
  assert.notEqual(stackKey(db, s.cards[old], 's1', s), stackKey(db, s.cards[a], 's1', s));
  assert.deepEqual(allCopies(s, db, a), [a, b]);
});

test('"whenever another creature enters" doesn\'t reach a Horde creature that was already there', () => {
  let s = skipSetup(game([card('driver', { ref: 'driver', creature: true }), card('bear', { ref: 'bear', creature: true })]));
  s = run(s, { t: 'START_HORDE_TURN' }, { t: 'CREATE', ref: 'token', name: 'token', n: 1, creature: true });
  const [tok] = s.zones.battlefield;
  s = castTop(s, 1);
  assert.equal(kwsGiven(s, db, s.cards[tok]).get('haste'), undefined, 'the token came in before the Ogre');
  s = castTop(s, 1);
  assert.equal(kwsGiven(s, db, s.cards[s.zones.battlefield[2]]).get('haste'), 'driver', 'the bear came in after it');
});

test('a new game can start with the Horde\'s Haste active, whatever its deck\'s rule; Auto goes back to that rule', () => {
  let s = castTop(run(skipSetup(game([card('Bear', { creature: true })], { haste: true }, { haste: 'tokens' })), { t: 'START_HORDE_TURN' }), 1);
  const c = () => s.cards[s.zones.battlefield[0]], data = { bear: { type: 'Creature — Bear', text: '' } };
  assert.deepEqual(kwState(s, data, c(), 'haste'), { on: true, from: 'side' });
  s = run(s, { t: 'SIDE_KW', kw: 'haste', v: null });
  assert.equal(kwState(s, data, c(), 'haste').on, false);
  assert.equal(kwState(game([card('Bear')]), data, c(), 'haste').on, true, 'without the option: the deck\'s rule');
});
