// Reading an effect's text into steps, and turning a step into actions (horde/js/effects.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validAction } from '../horde/js/actions.js';
import { readEffects, planStep, pickToken, parseGroup, splitHands, stepsOf } from '../horde/js/effects.js';
import { game, run, skipSetup, card } from './helpers.js';

const db = {
  zombie: { name: 'Zombie', type: 'Token Creature — Zombie', text: '', power: '2', toughness: '2', colors: ['B'], token: true },
  zombie2: { name: 'Zombie', type: 'Token Creature — Zombie', text: '', power: '2', toughness: '2', colors: ['B'], token: true },
  clue: { name: 'Clue', type: 'Token Artifact — Clue', text: '', power: null, toughness: null, token: true },
  bear: { name: 'Bear', type: 'Creature — Bear', text: '', power: '2', toughness: '2', cost: '{1}{G}' },
  wall: { name: 'Wall', type: 'Creature — Wall', text: 'Defender', power: '0', toughness: '5', cost: '{2}{W}{W}' },
  god: { name: 'God', type: 'Creature — God', text: 'Indestructible', power: '4', toughness: '4', cost: '{3}{R}{R/G}' },
  ghoul: { name: 'Ghoul', type: 'Creature — Zombie', text: '', power: '1', toughness: '1', cost: '{B}' },
  relic: { name: 'Relic', type: 'Artifact', text: '', cost: '{3}' },
  forest: { name: 'Forest', type: 'Basic Land — Forest', text: '', cost: '' },
  host: { name: 'Host', type: 'Creature — Zombie', text: '', power: '3', toughness: '3', cost: '{2}{B}{B}', parts: ['zombie', 'clue'] },
};
const read = (text, name = '') => readEffects(text, name);
const only = (text, name) => { const r = read(text, name); assert.equal(r.steps.length, 1, text); return r.steps[0]; };
const item = (extra = {}) => ({ ref: 'host', name: 'Host', when: 'enters', i: 0, srcs: [1], ...extra });
// A Horde board with these cards (ref, count), the first of them id 1.
function board(...refs) {
  let s = skipSetup(game(Array.from({ length: 6 }, () => card('Spare'))));
  for (const [ref, n = 1] of refs) s = run(s, { t: 'CREATE', ref, name: db[ref].name, n, creature: /Creature/.test(db[ref].type) });
  return s;
}
const withSeat = (s, ...refs) => {
  s = run(s, { t: 'SEAT', seat: 'me', name: 'Me' });
  for (const [ref, n = 1] of refs) s = run(s, { t: 'CREATE', ref, name: db[ref].name, n, creature: true, owner: 'me' });
  return s;
};
const idsOn = s => s.zones.battlefield;
// Plan a step, check each action is one a room accepts, run them.
function apply(s, it, step, n) {
  const p = planStep(s, db, it, step, n);
  for (const a of p.actions) assert.ok(validAction(a), JSON.stringify(a));
  return { p, s: run(s, ...p.actions) };
}

test('tokens: numbers, sizes, colors, tapped and attacking, two kinds, names, quotes dropped', () => {
  assert.deepEqual(only('create two 2/2 black Zombie creature tokens.'), { do: 'token', n: 2, name: 'Zombie', p: 2, t: 2, colors: 'B' });
  assert.deepEqual(only('Create a Clue token. (It\'s an artifact with "{2}, Sacrifice this token: Draw a card.")'), { do: 'token', n: 1, name: 'Clue', p: null, t: null });
  assert.deepEqual(only('create twelve tapped 1/1 white Soldier creature tokens.').n, 12);
  const att = only('create two 1/1 red Human creature tokens that are tapped and attacking.');
  assert.deepEqual([att.tapped, att.attacking], [true, true]);
  assert.equal(only('create a tapped 3/3 green Beast creature token.').tapped, true);
  const both = read('create a Treasure token and a Food token.');
  assert.deepEqual(both.steps.map(x => x.name), ['Treasure', 'Food']);
  assert.equal(only('create a 3/3 blue Serpent creature token named Koma\'s Coil.').name, "Koma's Coil");
  assert.equal(read('create a 1/1 black Rat creature token with "This token can\'t block."').check, false);
  assert.equal(only('create a 2/1 black Spider creature token with reach and menace.').name, 'Spider');
  assert.deepEqual(only('create a token that\'s a copy of this creature.'), { do: 'copy', n: 1 });
  assert.equal(only('create a 0/1 colorless Eldrazi Spawn creature token. It has "Sacrifice this token: Add {C}."').name, 'Eldrazi Spawn');
  assert.deepEqual(read('create a 1/1 white Soldier creature token. It gains haste until end of turn.').check, false);
  assert.equal(read('create a token with a funny new rule.').steps.length, 0);
});

test('token counts: X, "for each", "a number of … equal to", "that many"', () => {
  assert.deepEqual(only('Create X 1/1 white Soldier creature tokens, where X is the number of creatures on the battlefield.').n, { x: 'the number of creatures on the battlefield' });
  assert.deepEqual(only('create a 1/1 white Human creature token for each creature you control.').n, { x: 'the number of creature you control' });
  assert.deepEqual(only('create three 1/1 tokens for each Zombie you control.'.replace('1/1 tokens', '1/1 black Zombie creature tokens')).n, { x: '3 times the number of zombie you control' });
  assert.deepEqual(only('create a number of 1/1 red Goblin creature tokens equal to Krenko\'s power.', 'Krenko, Tin Street Kingpin').n, { x: "~'s power" });
  assert.equal(only('create X 1/1 white Soldier creature tokens.').n, null);
  assert.deepEqual(read('each opponent loses 2 life. You create that many 1/1 black Rat creature tokens.').steps.map(x => x.n), [-2, 2]);
  assert.deepEqual(only('create that many 1/1 black Rat creature tokens.').n, { x: 'that many' });
});

test('life, damage to players, poison, draw, mill', () => {
  assert.deepEqual(only('each opponent loses 2 life.'), { do: 'life', who: 'opp', n: -2 });
  assert.deepEqual(only('you gain three life.'.replace('three life', '3 life')), { do: 'life', who: 'you', n: 3 });
  assert.deepEqual(read('you lose 1 life and create a Clue token.').steps.map(x => x.do), ['life', 'token']);
  assert.deepEqual(read('each opponent loses 1 life and you gain 1 life.').steps.map(x => [x.who, x.n]), [['opp', -1], ['you', 1]]);
  assert.deepEqual(only('defending player loses 3 life.').who, 'opp');
  assert.deepEqual(only('that player loses 1 life.').who, 'that');
  assert.deepEqual(only('each player loses 1 life.').who, 'each');
  assert.deepEqual(only('~ deals 2 damage to each opponent.'), { do: 'life', who: 'opp', n: -2 });
  assert.deepEqual(only('it deals 3 damage to target opponent.').who, 'opp');
  assert.deepEqual(read('this creature deals 3 damage to target player.', 'Foo'), { steps: [{ do: 'life', who: 'opp', n: -3, aim: 'any' }], check: false });
  assert.deepEqual(only('Host deals damage equal to its power to each opponent.', 'Host').n, { x: '-1 times its power' });
  assert.deepEqual(only('each opponent gets two poison counters.'), { do: 'poison', who: 'opp', n: 2 });
  assert.deepEqual(only('you draw two cards.'), { do: 'draw', who: 'you', n: 2 });
  assert.deepEqual(only('each player draws a card.'), { do: 'draw', who: 'each', n: 1 });
  assert.deepEqual(only('each opponent mills three cards.'), { do: 'mill', who: 'opp', n: 3 });
  assert.deepEqual(only('draw a card for each creature you control.').n, { x: 'the number of creature you control' });
  assert.deepEqual(read('each player shuffles their hand into their library, then draws seven cards.').steps, [{ do: 'draw', who: 'each', n: 7 }]);
});

test('damage to creatures, counters, bonuses', () => {
  assert.deepEqual(only('it deals 1 damage to each other creature.'), { do: 'damage', on: { other: true, who: 'all', filter: null }, n: 1 });
  assert.equal(only('this creature deals 2 damage to each creature you don\'t control.').on.who, 'opp');
  const both = read('~ deals 3 damage to each creature and each player.');
  assert.deepEqual(both.steps.map(x => x.do), ['damage', 'life']);
  assert.deepEqual(only('put a +1/+1 counter on this creature.'), { do: 'counters', on: 'self', n: 1, kind: '' });
  assert.deepEqual(only('put two -1/-1 counters on it.'), { do: 'counters', on: 'of', n: -2, kind: '' });
  assert.deepEqual(only('put a charge counter on this artifact.'), { do: 'counters', on: 'self', n: 1, kind: 'generic', word: 'charge' });
  assert.deepEqual(only('put a +1/+1 counter on each other Zombie you control.').on, { other: true, who: 'you', filter: [[['sub', 'zombie', 'zombie']]] });
  assert.deepEqual(read('each opponent loses 1 life. Put that many +1/+1 counters on this creature.').steps[1].n, 1);
  assert.deepEqual(only('put a +1/+1 counter on target creature you control.').then, { do: 'counters', on: undefined, n: 1, kind: '' });
  assert.deepEqual(only('creatures you control get +1/+1 and gain trample until end of turn.'), { do: 'pump', on: { other: false, who: 'you', filter: null }, p: 1, t: 1, kw: ['trample'] });
  assert.deepEqual(only('Until end of turn, creatures you control get +2/+0.').p, 2);
  assert.deepEqual(only('this creature gets +X/+X until end of turn, where X is the number of creatures you control.').p, { x: 'the number of creatures you control' });
  assert.deepEqual(only('creatures your opponents control get -2/-2 until end of turn.').on.who, 'opp');
  assert.deepEqual(only('other creatures you control gain double strike until end of turn.').kw, ['double strike']);
  assert.deepEqual(only('it gets +1/+1 until end of turn for each other Goblin you control.').p, { x: 'the number of other goblin you control' });
  assert.equal(only('attacking creatures get +2/+0 until end of turn.').on.attacking, true);
  assert.equal(read('this creature gets +1/+1.').steps.length, 0);
  assert.equal(read('creatures you control gain "hexproof" until end of turn.').steps.length, 0);
});

test('groups: destroy, exile, return to hand, tap; non-X, except for, nontoken', () => {
  assert.deepEqual(only('Destroy all nonland permanents your opponents control.').on, { other: false, who: 'opp', filter: null, types: 'nonland' });
  assert.deepEqual(only('Destroy all creatures you don\'t control.').on.who, 'opp');
  assert.deepEqual(only('destroy all non-Dinosaur creatures.').on.not, ['dinosaur']);
  assert.deepEqual(only('Destroy all nontoken creatures.').on.filter, [[['nontoken']]]);
  assert.deepEqual(only('Return all creatures to their owners\' hands except for Krakens, Leviathans, Octopuses, and Serpents.').on.not, ['kraken', 'leviathan', 'octopus', 'serpent']);
  assert.deepEqual(only('exile all Zombies.').do, 'exile');
  assert.deepEqual(only('tap all creatures your opponents control.').do, 'tap');
  assert.deepEqual(only('Return all artifacts to their owners\' hands.').on.types, 'artifact');
  assert.equal(only('Destroy all creatures. They can\'t be regenerated.').do, 'destroy');
  assert.deepEqual(only('destroy all creatures with power 4 or greater.').on.pt, { what: 'p', op: 'greater', n: 4 });
  assert.equal(only('destroy all creatures with flying.').on.kw, 'flying');
  assert.deepEqual(only('destroy all artifacts, creatures, and enchantments.').on.types, ['artifact', 'creature', 'enchantment']);
  assert.equal(read('destroy target artifact, enchantment, or creature with flying.').steps.length, 0);      // the limit is on one of them
  assert.equal(parseGroup('all creatures named Bob'), null);
  assert.deepEqual(only('sacrifice this creature.'), { do: 'destroy', on: 'self' });
  assert.deepEqual(only('sacrifice it.').on, 'of');
  assert.equal(read('Exile all creatures, then return them to the battlefield.').steps.length, 0);
  assert.equal(only('defending player sacrifices two permanents.').n, 2);
});

test('proliferate and the abilities.js keys', () => {
  assert.deepEqual(only('proliferate. (Choose any number of permanents and/or players, then give each another counter of each kind already there.)'), { do: 'proliferate' });
  assert.deepEqual(read('create a Treasure token, then proliferate.').steps.map(x => x.do), ['token', 'proliferate']);
  assert.deepEqual(only('scry 2.'), { do: 'ability', key: 'scry', n: 2 });
  assert.deepEqual(only('Surveil 1.'), { do: 'ability', key: 'surveil', n: 1 });
  assert.deepEqual(only('reveal the top four cards of your library.'), { do: 'ability', key: 'reveal', n: 4 });
  assert.deepEqual(only('investigate.'), { do: 'token', n: 1, name: 'Clue', p: null, t: null });
  assert.deepEqual(only('scry 2, then draw a card.'.replace(', then draw a card', '')).n, 2);
  assert.deepEqual(read('scry 2, then draw a card.').steps.map(x => x.do), ['ability', 'draw']);
});

test('conditions, choices, "may", targets and "instead" set check, and never guess', () => {
  const c = read('if you control a Zombie, create a 2/2 black Zombie creature token.');
  assert.deepEqual([c.steps.length, c.check], [1, true]);
  assert.deepEqual(read('create a 2/2 black Zombie creature token if you control a Zombie.').check, true);
  assert.deepEqual(read('you may draw a card.'), { steps: [{ do: 'draw', who: 'you', n: 1 }], check: true });
  assert.deepEqual(read('create a 1/1 white Soldier creature token. If this spell was cast from a graveyard, create ten of those tokens instead.').steps.length, 1);
  assert.equal(read('create a 1/1 white Soldier creature token. If this spell was cast from a graveyard, create ten of those tokens instead.').check, true);
  assert.deepEqual(read('choose one — • You gain 3 life. • Draw a card.'), { steps: [], check: true });
  assert.deepEqual(read('you lose 1 life unless you pay {2}.'), { steps: [], check: true });
  assert.deepEqual(read('For each creature your opponents control, create a 4/4 green Beast creature token.'), { steps: [], check: true });
  assert.deepEqual(read('draw a card.').check, false);
  assert.deepEqual(read(''), { steps: [], check: false });
  assert.deepEqual(read('you draw a card, then discard a card.').steps.map(x => x.do), ['draw', 'pick']);
  assert.deepEqual(read('any player may discard a card.'), { steps: [], check: true });
});

test('a token the Horde makes: planned, created, and tapped and attacking in combat', () => {
  let s = board(['host']);
  const step = only('create two 2/2 black Zombie creature tokens that are tapped and attacking.');
  const { p, s: t } = apply(s, item(), step);
  assert.deepEqual([p.n, p.edit, p.guess, p.missing, p.label], [2, true, false, false, 'Create 2 Zombie 2/2, tapped and attacking']);
  assert.deepEqual(p.actions, [{ t: 'CREATE', ref: 'zombie', name: 'Zombie', n: 2, creature: true, tapped: true, attacking: true }]);
  assert.equal(idsOn(t).length, 3);
  assert.ok(idsOn(t).slice(1).every(id => t.cards[id].tapped));
  s = item({ srcs: [1, 1, 1] });
  assert.equal(planStep(t, db, s, step).n, 6);                       // three times
  assert.equal(planStep(t, db, s, step, 4).n, 4);                     // the player's own number
  assert.equal(planStep(t, db, s, { ...step, n: 0 }).actions.length, 0);
});

test('a token for a seat is the seat\'s; a missing token says so; step.ref finds it', () => {
  const s = withSeat(board(['host']), ['host']);
  const it = item({ owner: 'me', srcs: [idsOn(s).at(-1) ?? 1] });
  const step = only('create a Clue token.');
  const { p, s: t } = apply(s, it, step);
  assert.equal(p.actions[0].owner, 'me');
  assert.equal(p.actions[0].creature, false);
  assert.equal(t.seats.me.zones.battlefield.length, 2);
  const odd = { do: 'token', n: 1, name: 'Dragon', p: 5, t: 5 };
  const m = planStep(s, db, it, odd);
  assert.deepEqual([m.missing, m.actions, m.n], [true, [], 1]);
  const found = planStep({ ...s }, { ...db, drake: { name: 'Dragon', type: 'Token Creature — Dragon', power: '5', toughness: '5' } }, it, { ...odd, ref: 'drake' });
  assert.deepEqual([found.missing, found.actions[0].ref], [false, 'drake']);
  assert.equal(planStep(s, db, it, { do: 'token', n: 1, name: 'Zombie', p: 2, t: 2, ref: 'nope' }).missing, true);
});

test('pickToken: by name, size and color among the card\'s tokens; a twin the deck or board has is preferred', () => {
  const s = board(['host']);
  const d = { ...db, host: { ...db.host, parts: ['zombieB', 'zombie2', 'clue'] }, zombieB: { ...db.zombie, colors: ['W'] } };
  assert.equal(pickToken(s, d, item(), { name: 'Zombie', p: 2, t: 2, colors: 'B' }), 'zombie2');
  assert.equal(pickToken(s, d, item(), { name: 'Zombie', p: 2, t: 2, colors: 'W' }), 'zombieB');
  assert.equal(pickToken(s, d, item(), { name: 'Zombie', p: 3, t: 3 }), null);
  assert.equal(pickToken(s, d, item(), { name: 'Clue', p: null, t: null }), 'clue');
  assert.equal(pickToken(s, { ...d, host: { ...d.host, parts: ['zombie2'] } }, item(), { name: 'Zombie', p: 2, t: 2 }), 'zombie2');
  const deck = { ...s, deck: { ...s.deck, tokenRefs: ['zombie'] } };
  assert.equal(pickToken(deck, { ...d, host: { ...d.host, parts: ['zombie2'] } }, item(), { name: 'Zombie', p: 2, t: 2 }), 'zombie');
  assert.equal(pickToken(deck, { ...d, host: { ...d.host, parts: [] } }, item(), { name: 'Zombie', p: 2, t: 2 }), 'zombie');   // the deck's own
  const onBoard = board(['host'], ['zombie']);
  assert.equal(pickToken(onBoard, { ...d, host: { ...d.host, parts: ['zombie2'] } }, item(), { name: 'Zombie', p: 2, t: 2 }), 'zombie');
  assert.equal(pickToken(s, d, item(), { name: '', p: null, t: null }), null);
});

test('life: the Horde and the Survivors, shared life, "each", the Horde with and without a life total', () => {
  let s = board(['host']);
  const life = step => planStep(s, db, item(), step);
  let r = apply(s, item(), { do: 'life', who: 'opp', n: -3 });
  assert.deepEqual([r.p.label, r.p.n, r.s.life], ['Survivors lose 3 life', -3, s.life - 3]);
  r = apply(s, item(), { do: 'life', who: 'you', n: 2 });
  assert.deepEqual([r.p.label, r.p.actions], ['Horde gains 2 life', []]);          // no life total: nothing to gain
  const lived = run(board(['host']), { t: 'HORDE_LIFE', d: 0 });
  assert.equal(lived.hordeLife, null);
  const withLife = { ...s, hordeLife: 10 };
  r = apply(withLife, item(), { do: 'life', who: 'you', n: 2 });
  assert.equal(r.s.hordeLife, 12);
  r = apply(withLife, item(), { do: 'life', who: 'you', n: -4 });
  assert.deepEqual([r.s.hordeLife, r.p.label], [6, 'Horde loses 4 life']);
  r = apply(withLife, item(), { do: 'life', who: 'each', n: -1 });
  assert.deepEqual([r.s.hordeLife, r.s.life, r.p.label], [9, s.life - 1, 'Both sides lose 1 life']);
  assert.equal(life({ do: 'life', who: 'opp', n: 0 }).actions.length, 0);
  // A seat's own life is the Survivors' life; its opponent is the Horde.
  const q = withSeat(s);
  const mine = item({ owner: 'me' });
  r = apply(q, mine, { do: 'life', who: 'you', n: -2 });
  assert.deepEqual([r.s.life, r.p.label], [q.life - 2, 'Me loses 2 life']);
  r = apply(q, mine, { do: 'life', who: 'opp', n: -2 });
  assert.equal(r.s.life, q.life);
  assert.deepEqual(r.p.actions, [{ t: 'DAMAGE_HORDE', n: 2 }]);
});

test('poison, draw and mill, for the Horde and for a seat', () => {
  const s = withSeat(board(['host']));
  let r = apply(s, item(), { do: 'poison', who: 'opp', n: 2 });
  assert.deepEqual([r.s.poison, r.p.label], [s.poison + 2, 'Survivors get 2 poison counters']);
  assert.deepEqual(planStep(s, db, item(), { do: 'poison', who: 'you', n: 2 }).actions, []);          // the Horde has no poison
  r = apply(s, item(), { do: 'draw', who: 'you', n: 2 });
  assert.deepEqual([r.s.zones.hand.length, r.p.label], [s.zones.hand.length + 2, 'Horde draws 2 cards']);
  r = apply(s, item(), { do: 'mill', who: 'you', n: 1 });
  assert.equal(r.s.zones.graveyard.length, s.zones.graveyard.length + 1);
  const full = run(s, { t: 'SEAT_DECK', seat: 'me', name: 'Me', entries: ['a', 'b', 'c', 'd', 'e'].map(n => ({ ref: n, name: n, section: 'main' })), order: [0, 1, 2, 3, 4], deckName: 'D', hand: 1 });
  const mine = item({ owner: 'me' });
  r = apply(full, mine, { do: 'draw', who: 'you', n: 2 });
  assert.deepEqual([r.s.seats.me.zones.hand.length, r.p.actions], [3, [{ t: 'SEAT_DRAW', seat: 'me', n: 2 }]]);
  r = apply(full, mine, { do: 'mill', who: 'you', n: 2 });
  assert.deepEqual([r.s.seats.me.zones.graveyard.length, r.s.seats.me.zones.library.length], [2, 2]);
  r = apply(full, mine, { do: 'draw', who: 'each', n: 1 });
  assert.deepEqual([r.s.seats.me.zones.hand.length, r.s.zones.hand.length], [2, 1]);
  r = apply(full, item(), { do: 'draw', who: 'opp', n: 1 });
  assert.equal(r.s.seats.me.zones.hand.length, 2);                      // the Horde's opponents are the seats
  assert.equal(planStep(full, db, mine, { do: 'poison', who: 'you', n: 1 }).actions[0].t, 'POISON');
});

test('counters: on the card, on the creature that caused it, on a group; times and n', () => {
  let s = board(['bear', 2], ['ghoul']);
  const [a, b, g] = idsOn(s);
  let r = apply(s, item({ srcs: [a], name: 'Bear' }), { do: 'counters', on: 'self', n: 1, kind: '' });
  assert.deepEqual([r.s.cards[a].counters, r.p.n, r.p.label], [1, 1, 'Put 1 +1/+1 counter on Bear']);
  r = apply(s, item({ srcs: [a, a, a] }), { do: 'counters', on: 'self', n: 1, kind: '' });
  assert.deepEqual([r.s.cards[a].counters, r.p.n], [3, 3]);
  r = apply(s, item({ srcs: [a, b] }), { do: 'counters', on: 'self', n: 1, kind: '' });
  assert.deepEqual([r.s.cards[a].counters, r.s.cards[b].counters], [1, 1]);
  r = apply(s, item({ srcs: [a], of: [g] }), { do: 'counters', on: 'of', n: 2, kind: '' });
  assert.deepEqual([r.s.cards[g].counters, r.s.cards[a].counters], [2, 0]);
  r = apply(s, item({ srcs: [a] }), { do: 'counters', on: 'of', n: -1, kind: '' });
  assert.deepEqual([r.s.cards[a].counters, r.p.label], [-1, 'Put 1 -1/-1 counter on Bear']);
  r = apply(s, item({ srcs: [a], name: 'Bear' }), { do: 'counters', on: 'self', n: 1, kind: 'generic', word: 'charge' });
  assert.deepEqual([r.s.cards[a].marks, r.s.cards[a].counters, r.p.actions[0].kind], [1, 0, 'generic']);
  const zombies = only('put a +1/+1 counter on each Zombie you control.').on;
  r = apply(s, item({ srcs: [a], times: 1 }), { do: 'counters', on: zombies, n: 1, kind: '' }, 3);
  assert.deepEqual([r.s.cards[g].counters, r.s.cards[a].counters, r.p.label], [3, 0, 'Put 3 +1/+1 counters on 1 creature']);
  r = apply(s, item({ srcs: [a, b] }), { do: 'counters', on: { other: false, who: 'you', filter: null }, n: 1, kind: '' });
  assert.deepEqual(idsOn(r.s).map(id => r.s.cards[id].counters), [2, 2, 2]);
  // the source is gone: nothing to do, no error
  const gone = planStep(s, db, item({ srcs: [999] }), { do: 'counters', on: 'self', n: 1, kind: '' });
  assert.deepEqual(gone.actions, []);
});

test('pump: until end of turn, counted bonuses, keywords, a group, ending with the turn', () => {
  const s = board(['bear', 2], ['ghoul']);
  const [a, , g] = idsOn(s);
  let r = apply(s, item({ srcs: [a] }), { do: 'pump', on: 'self', p: 2, t: 2, kw: ['trample'] });
  assert.deepEqual(r.s.cards[a].eot, { p: 2, t: 2, kw: ['trample'] });
  assert.match(r.p.label, /^Give \+2\/\+2 and trample to Host until end of turn$/);
  r = apply(s, item({ srcs: [a, a] }), { do: 'pump', on: 'self', p: 1, t: 0, kw: [] });
  assert.deepEqual(r.s.cards[a].eot, { p: 2, t: 0, kw: [] });
  const zombies = { other: false, who: 'you', filter: [[['sub', 'zombie', 'zombie']]] };
  r = apply(s, item(), { do: 'pump', on: zombies, p: 0, t: 0, kw: ['menace'] });
  assert.deepEqual([r.s.cards[g].eot?.kw, r.s.cards[a].eot], [['menace'], undefined]);
  r = apply(s, item(), { do: 'pump', on: { other: false, who: 'you', filter: null }, p: { x: 'the number of creatures you control' }, t: { x: 'the number of creatures you control' }, kw: [] });
  assert.deepEqual([r.p.n, r.p.edit, r.s.cards[a].eot], [3, true, { p: 3, t: 3, kw: [] }]);
  r = apply(s, item(), { do: 'pump', on: { other: false, who: 'you', filter: null }, p: { x: 'the number of creatures you control' }, t: 0, kw: [] }, 5);
  assert.deepEqual(r.s.cards[a].eot, { p: 5, t: 0, kw: [] });
  r = apply(s, item(), { do: 'pump', on: { other: false, who: 'opp', filter: null }, p: -2, t: -2, kw: [] });
  assert.equal(r.p.actions.length, 0);                               // the Survivors have no creatures
  const q = withSeat(s, ['bear']);
  r = apply(q, item(), { do: 'pump', on: { other: false, who: 'opp', filter: null }, p: -2, t: -2, kw: [] });
  assert.deepEqual(r.s.seats.me.zones.battlefield.map(id => r.s.cards[id].eot), [{ p: -2, t: -2, kw: [] }]);
  assert.equal(r.p.label, 'Give -2/-2 to 1 creature until end of turn');
  assert.ok(Object.values(run(r.s, { t: 'START_HORDE_TURN' }).cards).every(c => !c.eot));
});

test('destroy, exile, return to hand and tap: groups, skipping indestructible and face-down; not times', () => {
  let s = board(['bear', 2], ['god'], ['ghoul'], ['relic']);
  const [a, b, god, g, relic] = idsOn(s);
  s = run(s, { t: 'FLIP', ids: [b] });
  const all = { other: false, who: 'all', filter: null };
  let r = apply(s, item({ srcs: [1, 1, 1] }), { do: 'destroy', on: all });
  assert.deepEqual(r.p.actions, [{ t: 'MOVE', ids: [a, g], to: 'graveyard' }]);
  assert.deepEqual([r.p.n, r.p.label], [2, 'Destroy 2 creatures']);
  r = apply(s, item(), { do: 'exile', on: { ...all, types: 'permanent' } });
  assert.deepEqual(r.p.actions[0].ids, [a, god, g, relic]);
  assert.deepEqual(r.s.zones.battlefield, [b]);
  r = apply(s, item(), { do: 'exile', on: { ...all, types: 'nonland', not: ['god'] } });
  assert.deepEqual(r.p.actions[0].ids, [a, g, relic]);
  r = apply(s, item(), { do: 'bounce', on: { ...all, types: 'artifact' } });
  assert.deepEqual([r.s.zones.battlefield.includes(relic), r.p.actions[0].to, r.p.label], [false, 'hand', 'Return to hand 1 artifact']);
  r = apply(s, item(), { do: 'tap', on: { other: true, who: 'you', filter: [[['sub', 'zombie', 'zombie']]] }, });
  assert.deepEqual(r.p.actions, [{ t: 'TAP', ids: [g], v: true }]);
  assert.equal(r.s.cards[g].tapped, true);
  r = apply(s, item({ srcs: [g] }), { do: 'tap', on: { other: true, who: 'you', filter: [[['sub', 'zombie', 'zombie']]] } });
  assert.deepEqual(r.p.actions, []);                                // "other" leaves out the card itself
  r = apply(s, item({ srcs: [a] }), { do: 'destroy', on: 'self' });
  assert.deepEqual([r.s.zones.graveyard.includes(a) || !r.s.cards[a], r.p.label], [true, 'Sacrifice Host']);
  assert.deepEqual(planStep(s, db, item({ srcs: [god] }), { do: 'destroy', on: 'self' }).actions.length, 1);   // sacrifice isn't destroy
  const q = withSeat(s, ['bear']);
  r = apply(q, item(), { do: 'destroy', on: { ...all, who: 'opp' } });
  assert.equal(r.p.actions[0].ids.length, 1);
  r = apply(q, item({ owner: 'me' }), { do: 'destroy', on: { ...all, who: 'opp' } });
  assert.deepEqual(r.p.actions[0].ids, [a, god, g].filter(id => id !== god));
});

test('damage to creatures: those with that much toughness or less die, not indestructible or face-down', () => {
  let s = board(['bear'], ['wall'], ['god'], ['ghoul'], ['bear']);
  const [bear, wall, , ghoul, down] = idsOn(s);
  s = run(s, { t: 'FLIP', ids: [down] });
  const all = { other: false, who: 'all', filter: null };
  let r = apply(s, item(), { do: 'damage', on: all, n: 2 });
  assert.deepEqual(r.p.actions, [{ t: 'MOVE', ids: [bear, ghoul], to: 'graveyard' }]);
  assert.deepEqual([r.p.label, r.p.edit], ['Deal 2 damage to 3 creatures: 2 die', true]);
  r = apply(s, item(), { do: 'damage', on: all, n: 20 });
  assert.deepEqual(r.p.actions[0].ids, [bear, wall, ghoul]);
  r = apply(s, item({ srcs: [1, 1] }), { do: 'damage', on: all, n: 1 });
  assert.deepEqual(r.p.actions[0].ids, [bear, ghoul]);               // twice 1: 2 damage
  r = apply(s, item({ srcs: [bear] }), { do: 'damage', on: { ...all, other: true }, n: 1 });
  assert.deepEqual(r.p.actions[0].ids, [ghoul]);
});

test('proliferate: more of the counters that help the one who does it', () => {
  let s = withSeat(board(['bear', 2], ['ghoul']), ['bear', 2]);
  const [a, b] = idsOn(s), [x, y] = s.seats.me.zones.battlefield;
  s = run(s, { t: 'COUNTER', ids: [a], d: 2 }, { t: 'COUNTER', ids: [b], d: 1, kind: 'generic' }, { t: 'COUNTER', ids: [x], d: -1 }, { t: 'COUNTER', ids: [y], d: 1 }, { t: 'POISON', d: 2 });
  let r = apply(s, item(), { do: 'proliferate' });
  assert.deepEqual([r.s.cards[a].counters, r.s.cards[b].marks, r.s.cards[x].counters, r.s.cards[y].counters, r.s.poison], [3, 2, -2, 1, 3]);
  r = apply(s, item({ owner: 'me' }), { do: 'proliferate' });
  assert.deepEqual([r.s.cards[a].counters, r.s.cards[x].counters, r.s.cards[y].counters, r.s.poison], [2, -1, 2, 2]);
  r = apply(s, item({ srcs: [1, 1] }), { do: 'proliferate' });
  assert.deepEqual([r.s.cards[a].counters, r.s.poison, r.p.n], [4, 4, 2]);
  assert.deepEqual(planStep(board(['bear']), db, item(), { do: 'proliferate' }).actions, []);
});

test('abilities: the label and number, X guessed', () => {
  const s = board(['host']);
  let p = planStep(s, db, item(), { do: 'ability', key: 'scry', n: 2 });
  assert.deepEqual([p.label, p.n, p.edit, p.actions], ['Scry 2', 2, true, []]);
  p = planStep(s, db, item(), { do: 'ability', key: 'scry', n: null });
  assert.deepEqual([p.n, p.guess], [1, true]);
  assert.equal(planStep(s, db, item(), { do: 'ability', key: 'until', n: 'creature' }).label, 'Reveal until: creature');
});

test('counts: groups, half, greatest power, counters, poison, graveyard, devotion; unknown is a guess', () => {
  let s = board(['bear', 2], ['ghoul', 3], ['wall'], ['god']);
  const [a, , g1] = idsOn(s);
  s = run(s, { t: 'COUNTER', ids: [a], d: 3 }, { t: 'COUNTER', ids: [a], d: 2, kind: 'generic' }, { t: 'POISON', d: 4 });
  const n = x => planStep(s, db, item({ srcs: [a] }), { do: 'draw', who: 'you', n: { x } });
  assert.equal(n('the number of creatures you control').n, 7);
  assert.equal(n('the number of creature you control').n, 7);
  assert.equal(n('the number of Zombies you control').n, 3);
  assert.equal(n('the number of other creatures you control').n, 6);
  assert.equal(n('the number of creatures on the battlefield').n, 7);
  assert.equal(n('the number of creatures your opponents control').n, 0);
  assert.equal(n('half the number of Zombies you control, rounded down').n, 1);
  assert.equal(n('half the number of Zombies you control, rounded up').n, 2);
  assert.equal(n('the greatest power among creatures you control').n, 5);        // the bear, with three counters
  assert.equal(n('the number of +1/+1 counters on ~').n, 3);
  assert.equal(n('the number of counters on this creature').n, 3);
  assert.equal(n('the number of charge counters on ~').n, 2);
  assert.equal(n('the number of poison counters your opponents have').n, 4);
  assert.equal(n('3 times the number of Zombies you control').n, 9);
  assert.equal(n('-1 times the number of Zombies you control').n, 0);
  assert.equal(n('your devotion to black').n, 3);                                // three Ghouls
  assert.equal(n('your devotion to red').n, 2);                                  // {R} and the hybrid {R/G}
  assert.equal(n('your devotion to white').n, 2);
  assert.equal(n('~\'s power').n, 5);
  const d = n('the number of Elves in a dream');
  assert.deepEqual([d.n, d.guess], [1, true]);
  const none = planStep(s, db, item(), { do: 'draw', who: 'you', n: null });
  assert.deepEqual([none.n, none.guess], [1, true]);
  assert.equal(planStep(s, db, item({ srcs: [a, a] }), { do: 'draw', who: 'you', n: { x: 'the number of Zombies you control' } }).n, 6);
  assert.equal(planStep(s, db, item(), { do: 'draw', who: 'you', n: 1 }).guess, false);
  // a face-down creature counts as a creature, but not as anything it might be
  s = run(s, { t: 'FLIP', ids: [g1] });
  assert.equal(n('the number of creatures you control').n, 7);
  assert.equal(n('the number of Zombies you control').n, 2);
  // creature cards in a graveyard
  let t = game([card('Bear'), card('Bear'), card('Forest'), card('Ghoul')]);
  t = run(t, { t: 'MILL', n: 4 });
  const cnt = x => planStep(t, db, item({ srcs: [] }), { do: 'draw', who: 'you', n: { x } }).n;
  assert.equal(cnt('the number of creature cards in your graveyard'), 3);
  assert.equal(cnt('the number of Zombie cards in your graveyard'), 1);
  assert.equal(cnt('the number of cards in your graveyard'), 4);
});

test('a seat counts its own side: "you" is the seat, "your opponents" the Horde', () => {
  const s = withSeat(board(['bear', 3]), ['ghoul', 2]);
  const n = (x, who = 'me') => planStep(s, db, item({ owner: who }), { do: 'draw', who: 'you', n: { x } }).n;
  assert.equal(n('the number of creatures you control'), 2);
  assert.equal(n('the number of creatures your opponents control'), 3);
  assert.equal(n('the number of creatures on the battlefield'), 5);               
  assert.equal(n('your devotion to black'), 2);
});

test('copies of the card itself, for the Horde and a seat', () => {
  let s = board(['host']);
  const [h] = idsOn(s);
  let r = apply(s, item({ srcs: [h] }), { do: 'copy', n: 2 });
  assert.deepEqual([r.p.label, r.s.zones.battlefield.length], ['Create 2 copies of Host', 3]);
  assert.equal(r.p.actions[0].t, 'CLONE');
  s = withSeat(s, ['host']);
  const mine = s.seats.me.zones.battlefield[0];
  r = apply(s, item({ owner: 'me', srcs: [mine] }), { do: 'copy', n: 1 });
  assert.equal(r.s.seats.me.zones.battlefield.length, 2);
  assert.equal(planStep(s, db, item({ srcs: [h] }), { do: 'copy', n: 900 }).actions[0].n, 100);
});

test('actions stay inside what a room accepts: big counts are capped', () => {
  const s = board(['host']);
  for (const step of [{ do: 'token', n: 99999, name: 'Zombie', p: 2, t: 2 }, { do: 'draw', who: 'you', n: 99999 }, { do: 'mill', who: 'opp', n: 99999 },
    { do: 'life', who: 'opp', n: -99999 }, { do: 'pump', on: 'self', p: 500, t: -500, kw: [] }]) {
    for (const a of planStep(s, db, item(), step).actions) assert.ok(validAction(a), JSON.stringify(a));
  }
  assert.equal(planStep(s, db, item(), { do: 'token', n: 99999, name: 'Zombie', p: 2, t: 2 }).actions[0].n, 500);
});

test('real text, read and played end to end', () => {
  const s = withSeat(board(['host'], ['bear', 2]), ['bear']);
  const play = (text, it = item(), name = 'Host') => {
    const { steps, check } = readEffects(text, name);
    let t = s;
    for (const st of steps) t = apply(t, it, st).s;
    return { t, check };
  };
  let { t, check } = play('Each opponent loses 1 life and you gain 1 life. Create a 2/2 black Zombie creature token.');
  assert.deepEqual([t.life, check, t.zones.battlefield.length], [s.life - 1, false, s.zones.battlefield.length + 1]);
  ({ t } = play('Creatures you control get +1/+1 until end of turn.'));
  assert.deepEqual(idsOn(t).map(id => t.cards[id].eot?.p), [1, 1, 1]);
  ({ t } = play('Destroy all non-Bear creatures.'));
  assert.deepEqual(idsOn(t).map(id => t.cards[id].name), ['Bear', 'Bear']);
  ({ t } = play('Each opponent loses 2 life, then proliferate.'));
  assert.equal(t.life, s.life - 2);
});

test('"that player" on each upkeep is the one whose turn it is', () => {
  const st = only('that player loses 1 life.');
  let s = { ...withSeat(board(['host']), ['bear']), phase: 'survivors' };
  const who = (x, when, owner) => planStep(x, db, item({ when, ...(owner && { owner }) }), st).label;
  assert.equal(who(s, 'upkeep'), 'Survivors lose 1 life');
  assert.equal(who(s, 'upkeep', 'me'), 'Me loses 1 life');
  s = { ...s, phase: 'horde' };
  assert.equal(who(s, 'upkeep'), 'Horde loses 1 life');
  assert.equal(who(s, 'upkeep', 'me'), 'Horde loses 1 life');
  assert.equal(who(s, 'dies'), 'Survivors lose 1 life');
});

test('the poison the Survivors have is counted only when the text asks for theirs', () => {
  const st = only('create a 2/2 black Zombie creature token for each poison counter your opponents have.');
  const s = run(withSeat(board(['host'])), { t: 'POISON', d: 3 });
  assert.equal(planStep(s, db, item(), st).n, 3);
  assert.equal(planStep(s, db, item({ owner: 'me' }), st).guess, true);
});

test('a token that died still makes its copy', () => {
  const s = board(['zombie']), gone = run(s, { t: 'SBA', ids: [s.zones.battlefield[0]] });
  const r = apply(gone, item({ ref: 'zombie', name: 'Zombie', srcs: [s.zones.battlefield[0]] }), { do: 'copy', n: 2 });
  assert.equal(idsOn(r.s).length, 2);
});

/* ---------- steps whose cards a player chooses ---------- */
const plan = (s, it, text, picked, n) => { const p = planStep(s, db, it, only(text), n, picked); for (const a of p.actions) assert.ok(validAction(a), JSON.stringify(a)); return p; };

test('a target: nothing until it is chosen, then the step is done to it', () => {
  const s = withSeat(board(['host']), ['bear'], ['wall']), [bear, wall] = s.seats.me.zones.battlefield, [host] = idsOn(s);
  let p = plan(s, item(), 'destroy target creature an opponent controls.');
  assert.deepEqual([p.pick.pool, p.pick.need, p.actions, p.label], [[bear, wall], 1, [], 'Destroy 1 creature']);
  p = plan(s, item(), 'destroy target creature an opponent controls.', [wall]);
  assert.deepEqual(p.actions, [{ t: 'MOVE', ids: [wall], to: 'graveyard' }]);
  p = plan(s, item(), 'it deals 3 damage to target creature an opponent controls.', [wall]);
  assert.deepEqual([p.n, p.actions], [3, []]);                                                        // a 0/5 survives
  assert.equal(plan(s, item(), 'it deals 3 damage to target creature an opponent controls.', [wall], 5).actions.length, 1);
  assert.deepEqual(plan(s, item({ srcs: [1, 1] }), 'return target nonland permanent to its owner\'s hand.', [bear, wall]).actions, [{ t: 'MOVE', ids: [bear, wall], to: 'hand' }]);
  assert.deepEqual(plan(s, item(), 'put two +1/+1 counters on target creature you control.', []).actions, [{ t: 'COUNTER', ids: [host], d: 2 }]);   // the only one
  assert.deepEqual(plan(s, item(), 'target creature gets +2/+2 until end of turn.', [bear]).actions, [{ t: 'PUMP', ids: [bear], dp: 2, dt: 2 }]);
});

test('"up to" needs no choice; indestructible creatures are not offered for destroying', () => {
  const s = board(['god'], ['ghoul', 2]), [god, g1, g2] = idsOn(s);
  const p = plan(s, item({ srcs: [999] }), 'destroy up to one target creature.');
  assert.deepEqual([p.pick.pool, p.pick.upTo, p.pick.chosen], [[g1, g2], true, []]);
  assert.ok(plan(s, item({ srcs: [999] }), 'exile target creature.').pick.pool.includes(god));
});

test('fights: each deals its power to the other', () => {
  const s = withSeat(board(['host']), ['bear'], ['wall']), [bear, wall] = s.seats.me.zones.battlefield, t = 'it fights target creature an opponent controls.', me = item({ srcs: idsOn(s) });
  assert.deepEqual(plan(s, me, t, [bear]).actions, [{ t: 'MOVE', ids: [bear], to: 'graveyard' }]);
  assert.equal(plan(s, me, t, [wall]).actions[0].t, 'NOTE');
});

test('sacrifices: annihilator adds up, from all the Survivors\' permanents, and stops at what they have', () => {
  const s = withSeat(board(['host']), ['bear', 3], ['forest']), mine = s.seats.me.zones.battlefield;
  let p = plan(s, item(), 'defending player sacrifices two permanents of their choice', mine.slice(0, 1));
  assert.deepEqual([p.label, p.pick.need, p.actions], ['Survivors sacrifice 2 permanents', 2, []]);
  assert.deepEqual(plan(s, item(), 'defending player sacrifices two permanents of their choice', mine.slice(1, 3)).actions, [{ t: 'MOVE', ids: mine.slice(1, 3), to: 'graveyard', sac: true }]);
  p = plan(s, item({ srcs: [1, 1, 1] }), 'defending player sacrifices two permanents of their choice');
  assert.deepEqual([p.pick.need, p.actions[0].ids.length], [4, 4]);                                  // 6 asked, 4 there: all of them
  const two = run(s, { t: 'SEAT', seat: 'you', name: 'You' }, { t: 'CREATE', ref: 'bear', name: 'Bear', n: 2, creature: true, owner: 'you' });
  assert.equal(plan(two, item(), 'each opponent sacrifices a creature.').pick.need, 2);               // one each
  assert.equal(plan(two, item(), 'defending player sacrifices a creature.').pick.need, 1);
  assert.deepEqual(read('each player sacrifices a creature of their choice.').steps.map(x => x.who), ['you', 'opp']);
});

test('discards: a line for each Survivor with a hand, the rest stays on the Horde\'s line', () => {
  const t = { ...db, fiend: { name: 'Fiend', type: 'Creature — Zombie', text: 'When this creature enters, each opponent discards a card and loses 2 life.', power: '1', toughness: '1' },
    ghost: { name: 'Ghost', type: 'Creature — Zombie', text: 'When this creature enters, each opponent discards a card.', power: '1', toughness: '1' } };
  let s = withSeat(board(['host'])); s = run(s, { t: 'SEAT', seat: 'you', name: 'You' });
  const hand = k => { const ids = run(s, { t: 'CREATE', ref: 'bear', name: 'Bear', n: 2, creature: true, owner: k }); const c = ids.seats[k].zones.battlefield; return { ...ids, seats: { ...ids.seats, [k]: { ...ids.seats[k], zones: { ...ids.seats[k].zones, battlefield: [], hand: c } } } }; };
  s = hand('me'); s = hand('you');
  const it = ref => ({ ref, name: t[ref].name, when: 'enters', i: 0, srcs: [1] });
  const lines = splitHands(s, t, [it('fiend')]);
  assert.deepEqual(lines.map(x => x.part), ['', 'me', 'you']);
  assert.ok(validAction({ t: 'STACK_PUSH', items: lines }));
  assert.deepEqual(splitHands(s, t, [it('ghost')]).map(x => x.part), ['me', 'you']);
  const steps = readEffects('each opponent discards a card and loses 2 life.', 'Fiend').steps;
  assert.deepEqual(stepsOf(lines[0], steps).map(x => x.do), ['life']);
  const st = stepsOf(lines[1], steps);
  assert.deepEqual(st.map(x => x.do), ['pick']);
  const p = planStep(s, t, lines[1], st[0], undefined, [s.seats.me.zones.hand[1]]);
  assert.deepEqual([p.pick.pool, p.label, p.actions], [s.seats.me.zones.hand, 'Me discards 1 card', [{ t: 'MOVE', ids: [s.seats.me.zones.hand[1]], to: 'graveyard' }]]);
  assert.deepEqual(splitHands(withSeat(board(['host'])), t, [it('ghost')]).map(x => x.part), [undefined]);      // nobody has cards here: one plain line
});

test('"that many" is the damage dealt, added up once', () => {
  const s = board(['host']);
  assert.equal(planStep(s, db, item({ srcs: [1, 1], amt: 7 }), only('create that many 2/2 black Zombie creature tokens.')).n, 7);
  assert.equal(planStep(s, db, item(), only('create that many 2/2 black Zombie creature tokens.')).guess, true);
});

test('exile the top card of a library: the Survivor\'s who has one here', () => {
  const s = withSeat(board(['host'])), st = only('that player exiles the top card of their library');
  assert.deepEqual(planStep(s, db, item({ when: 'hits' }), st).actions, []);
  const p = planStep(s, db, item(), only('exile the top two cards of your library.'));
  assert.deepEqual([p.label, p.actions], ['Horde exiles the top 2 cards of its library', [{ t: 'MOVE', ids: s.zones.library.slice(0, 2), to: 'exile' }]]);
});
