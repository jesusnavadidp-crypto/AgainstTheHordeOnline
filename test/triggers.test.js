// Triggered abilities: reading them from card text, and which ones an action sets off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newTriggers, readTriggers, triggerOf } from '../horde/js/triggers.js';
import { validAction } from '../horde/js/actions.js';
import { planStep, readEffects } from '../horde/js/effects.js';
import { reduce } from '../horde/js/game.js';
import { card, game, idOf, idsOf, run, skipSetup, tally, token } from './helpers.js';

const CRE = 'Creature — Zombie';
const read = (text, type = CRE, name = 'Grim, the Test') => readTriggers(text, type, name);
const brief = t => [t.when, t.effect];

test('a card\'s own events, under any of its names', () => {
  assert.deepEqual(read('When this creature enters, draw a card.').map(brief), [['enters', 'draw a card.']]);
  assert.deepEqual(read('When Grim enters, draw a card.').map(brief), [['enters', 'draw a card.']]);
  assert.deepEqual(read('Whenever Grim, the Test attacks, draw a card.').map(brief), [['attacks', 'draw a card.']]);
  assert.deepEqual(read('When this creature dies, draw a card.\nWhenever this creature is dealt damage, you gain 1 life.').map(t => t.when), ['dies', 'damaged']);
  assert.deepEqual(read('Whenever this creature deals combat damage to a player, draw a card.').map(t => t.when), ['hits']);
  assert.deepEqual(read('When you cast this spell, draw four cards.').map(t => [t.when, t.subj]), [['cast', null]]);
  assert.deepEqual(read('Whenever this creature enters or attacks, create two 2/2 black Zombie creature tokens.').map(t => t.when), ['enters', 'attacks']);
  assert.deepEqual(read('Enrage — Whenever this creature is dealt damage, proliferate. (Reminder.)')[0],
    { when: 'damaged', subj: null, effect: 'proliferate.', line: 'Enrage — Whenever this creature is dealt damage, proliferate.' });
});

test('the effect is the printed text: a token with the card\'s own name keeps it', () => {
  assert.equal(readTriggers('When this creature dies, create two 1/1 green Ooze creature tokens.', 'Token Creature — Ooze', 'Ooze')[0].effect, 'create two 1/1 green Ooze creature tokens.');
});

test('other cards\' events: who, what kind, once for many', () => {
  const s = t => { const { subj, once } = read(t)[0]; return { ...subj, ...(once && { once }) }; };
  assert.deepEqual(s('Whenever another creature you control enters, draw a card.'), { other: true, who: 'you', filter: null, creature: true });
  assert.deepEqual(s('Whenever this creature or another Zombie dies, each opponent loses 1 life.'), { other: true, who: 'all', filter: [[['sub', 'zombie', 'zombie']]], self: true });
  assert.deepEqual(s('Whenever another nontoken creature you control dies, draw a card.').filter, [[['nontoken']]]);
  assert.deepEqual(s('Whenever another colorless creature you control enters, draw a card.').filter, [[['color', '']]]);
  assert.equal(s('Whenever a creature an opponent controls dies, that player loses 2 life.').who, 'opp');
  assert.equal(s('Whenever a Kraken, Leviathan, Octopus, or Serpent you control deals combat damage to a player, draw a card.').filter.length, 4);
  assert.equal(s('Whenever one or more tokens you control enter, draw a card.').once, true);
  assert.equal(s('Whenever you attack, draw a card.').once, true);
  assert.equal(s('Whenever a creature you control with defender enters, draw a card.').kw, 'defender');
  assert.deepEqual(s('Whenever a land you control enters, draw a card.').filter, [[['type', 'land']]]);
  assert.deepEqual(s('Whenever an opponent casts an instant or sorcery spell, draw a card.').filter, [[['type', 'instant']], [['type', 'sorcery']]]);
  assert.equal(s('Whenever you cast a noncreature spell, draw a card.').not, 'creature');
});

test('steps of the turn', () => {
  const t = x => { const e = read(`At the beginning of ${x}, draw a card.`)[0]; return [e.when, e.turn]; };
  assert.deepEqual(['your upkeep', 'each upkeep', 'each player\'s upkeep', 'your end step', 'the end step', 'each combat', 'combat on your turn'].map(t),
    [['upkeep', 'you'], ['upkeep', 'each'], ['upkeep', 'each'], ['end', 'you'], ['end', 'each'], ['combat', 'each'], ['combat', 'you']]);
});

test('keyword abilities stand for their text; spells are one entry without their casting lines', () => {
  assert.deepEqual(read('Trample, annihilator 2').map(t => [t.when, t.line]), [['attacks', 'Annihilator 2: defending player sacrifices two permanents of their choice']]);
  assert.deepEqual(read('Flying\nIngest (Whenever…)').map(t => t.when), ['hits']);
  assert.deepEqual(read('Create a 4/4 green Beast creature token.\nFlashback {2}{G}', 'Sorcery').map(brief), [['spell', 'Create a 4/4 green Beast creature token.']]);
  assert.deepEqual(read('Stomp\nStomp deals 2 damage.', 'Creature — Giant // Instant — Adventure'), []);
  assert.equal(read('Whenever you cast a spell, choose one —\n• Draw a card.\n• You gain 2 life.')[0].effect, 'choose one —\n• Draw a card.\n• You gain 2 life.');
});

test('left out: what isn\'t understood or tracked, quoted abilities, mana and haste', () => {
  for (const t of ['Whenever this creature becomes the target of a spell, sacrifice it.', 'Whenever a creature of the chosen type dies, draw a card.',
    'Creatures you control have "Whenever this creature attacks, draw a card."', 'Whenever this creature attacks, add {R}.', 'Whenever another creature you control enters, it gains haste until end of turn.',
    'Firebending 2', 'Creatures you control have annihilator 1.', 'Draw a card.', '']) assert.deepEqual(read(t), [], t);
});

/* ---------- events ---------- */
const DB = {
  zombie: { name: 'Zombie', type: 'Token Creature — Zombie', text: '', power: '2', toughness: '2', colors: ['B'] },
  watcher: { name: 'Watcher', type: CRE, power: '2', toughness: '4', colors: ['B'],
    text: 'Whenever another creature you control enters, draw a card.\nWhenever another creature dies, each opponent loses 1 life.\nWhenever a creature you control attacks, draw a card.' },
  brood: { name: 'Brood', type: CRE, power: '3', toughness: '3', colors: [],
    text: 'When this creature enters, draw a card.\nWhen this creature dies, draw a card.\nWhenever this creature attacks, draw a card.\nWhenever this creature is dealt damage, draw a card.\nWhenever this creature deals combat damage to a player, draw a card.\nWhen you cast this spell, draw a card.' },
  clock: { name: 'Clock', type: 'Enchantment', text: 'At the beginning of your upkeep, draw a card.\nAt the beginning of each upkeep, draw a card.\nAt the beginning of your end step, draw a card.\nAt the beginning of each combat, draw a card.' },
  bolt: { name: 'Bolt', type: 'Sorcery', text: 'Draw a card.' }, forest: { name: 'Forest', type: 'Basic Land — Forest', text: 'Whenever this land enters, draw a card.' },
};
const CR = { creature: true };
// What action `a` sets off on `s`: ['name when ×n', …], and the state after it. Every item must be one the room server takes.
function fire(s, a) {
  const t = reduce(s, a), items = newTriggers(s, t, DB, a);
  if (items.length) assert.ok(validAction({ t: 'STACK_PUSH', items }), JSON.stringify(items));
  assert.deepEqual(JSON.parse(JSON.stringify(items)), items);
  return { t, items, said: tally(items).map(x => `${x.name} ${x.when}${x.i ? ' ' + x.i : ''} ×${x.srcs.length}`) };
}
// The Horde with these cards on its battlefield, and Survivor "me" with theirs, as END_SURVIVOR_TURN left it.
function table(horde, mine = []) {
  let s = game([...horde, token('zombie')]);
  s = run(s, { t: 'SEAT_DECK', seat: 'me', name: 'Me', entries: [...mine, card('bolt', { spell: true }), card('forest'), card('brood', CR)].map(e => ({ ...e, section: 'main' })), hand: 0 });
  s = run(s, { t: 'MOVE', ids: s.zones.library.slice(0, horde.length), to: 'battlefield' }, { t: 'MOVE', ids: s.seats.me.zones.library.slice(0, mine.length), to: 'battlefield' });
  return skipSetup(s);
}
const toCombat = (s, ids) => fire(run(s, { t: 'START_HORDE_TURN' }, { t: 'PHASE', phase: 'main' }), { t: 'BEGIN_COMBAT', ids });

test('entering: the card itself and those that watch, once per card, tokens included', () => {
  const s = table([card('watcher', CR)]);
  assert.deepEqual(fire(s, { t: 'CREATE', ref: 'zombie', name: 'Zombie', n: 3, creature: true }).said, ['watcher enters ×3']);
  const two = fire(table([card('brood', CR)]), { t: 'CREATE', ref: 'brood', name: 'Brood', n: 2, creature: true });
  assert.deepEqual(two.said, ['Brood enters ×2']);
  assert.deepEqual(fire(s, { t: 'CREATE', ref: 'zombie', name: 'Zombie', n: 3, creature: true }).items.map(x => x.of.length), [1, 1, 1], 'a trigger for each');
  // Not the other side's cards.
  assert.deepEqual(fire(table([card('watcher', CR)], [card('watcher', CR)]), { t: 'CREATE', ref: 'zombie', name: 'Zombie', n: 1, creature: true, owner: 'me' }).items.map(x => x.owner), ['me']);
});

test('dying: to the graveyard, or a token gone by dying; not by exile, the hand, or a change of control', () => {
  let s = table([card('watcher', CR), card('brood', CR)]);
  const b = idOf(s, 'brood');
  assert.deepEqual(fire(s, { t: 'MOVE', ids: [b], to: 'graveyard' }).said, ['brood dies 1 ×1', 'watcher dies 1 ×1']);
  for (const to of ['exile', 'hand']) assert.deepEqual(fire(s, { t: 'MOVE', ids: [b], to }).said, [], to);
  assert.deepEqual(fire(s, { t: 'TAKE', ids: [b], seat: 'me', to: 'battlefield' }).said, []);
  s = run(s, { t: 'CREATE', ref: 'zombie', name: 'Zombie', n: 2, creature: true });
  const z = idsOf(s, 'Zombie').filter(id => s.zones.battlefield.includes(id));
  assert.deepEqual(fire(s, { t: 'MOVE', ids: z, to: 'graveyard' }).said, ['watcher dies 1 ×2']);
  assert.deepEqual(fire(s, { t: 'SBA', ids: z }).said, ['watcher dies 1 ×2']);
  assert.deepEqual(fire(s, { t: 'MOVE', ids: z, to: 'exile' }).said, []);
  // Dying together, they see each other.
  assert.deepEqual(fire(s, { t: 'SBA', ids: [idOf(s, 'watcher'), ...z] }).said, ['watcher dies 1 ×2']);
});

test('the Horde attacks, hits and is blocked', () => {
  const s = table([card('brood', CR), card('watcher', CR)], [card('zombie', CR)]), [b, w] = s.zones.battlefield, z = s.seats.me.zones.battlefield[0];
  const { t, said } = toCombat(s, [b, w]);
  assert.deepEqual(said, ['brood attacks 2 ×1', 'watcher attacks 2 ×2']);
  assert.deepEqual(fire(t, { t: 'CREATE', ref: 'brood', name: 'Brood', n: 1, creature: true, tapped: true, attacking: true }).items.map(x => x.when), ['enters', 'enters']);
  assert.deepEqual(fire(t, { t: 'END_COMBAT', damage: 5 }).said, ['brood hits 4 ×1']);
  const bl = run(t, { t: 'BLOCK', ids: [b], v: true, by: z });
  assert.deepEqual(fire(bl, { t: 'END_COMBAT', damage: 2, kill: [z] }).said, ['watcher dies 1 ×1', 'brood damaged 3 ×1']);
});

test('the Survivors attack, cast and play lands', () => {
  let s = table([], [card('brood', CR)]);
  const b = s.seats.me.zones.battlefield[0];
  assert.deepEqual(fire(run(s, { t: 'PHASE', phase: 'survivors' }), { t: 'SURVIVOR_ATTACK', ids: [b], damage: 3 }).items.map(x => [x.when, x.owner]), [['attacks', 'me'], ['hits', 'me']]);
  s = run(s, { t: 'SEAT_DRAW', seat: 'me', n: 3 });
  const [bolt, forest, brood] = s.seats.me.zones.hand;
  const cast = fire(s, { t: 'MOVE', ids: [bolt], to: 'stack' });
  assert.deepEqual([cast.said, cast.t.stack.map(x => [x.kind, x.owner]), triggerOf(DB, cast.t.stack[0]).effect], [[], [['spell', 'me']], 'Draw a card.']);
  assert.deepEqual(fire(s, { t: 'MOVE', ids: [forest], to: 'battlefield' }).said, ['forest enters ×1']);
  assert.deepEqual(fire(s, { t: 'MOVE', ids: [brood], to: 'battlefield' }).said, ['brood cast 5 ×1', 'brood enters ×1']);
});

test('the Horde casts; its spell does its work once it resolves', () => {
  let s = run(skipSetup(game([card('brood', CR), card('bolt', { spell: true }), token('zombie')])), { t: 'START_HORDE_TURN' }, { t: 'REVEAL' }, { t: 'REVEAL' });
  const c = fire(s, { t: 'CAST_REVEALED' });
  assert.deepEqual(c.said, ['brood cast 5 ×1', 'brood enters ×1']);
  const [spell] = c.t.stack;
  assert.equal(triggerOf(DB, spell).effect, 'Draw a card.');
  assert.deepEqual(fire(c.t, { t: 'STACK_POP', ids: [spell.id] }).said, []);
});

test('upkeep, combat and end step, each side\'s own', () => {
  const s = table([card('clock')]), clock = s.zones.battlefield;
  assert.deepEqual(fire(s, { t: 'START_HORDE_TURN' }).said, ['clock upkeep ×1', 'clock upkeep 1 ×1']);
  const c = toCombat(s, []);
  assert.deepEqual(c.said, ['clock combat 3 ×1']);
  const e = fire(c.t, { t: 'END_COMBAT', damage: 0 });
  assert.deepEqual(e.said, ['clock end 2 ×1', 'clock upkeep 1 ×1']);                      // then the Survivors' upkeep, "each" only
  assert.deepEqual(fire(e.t, { t: 'STEP', step: 'combat', from: 'main1' }).said, ['clock combat 3 ×1']);
  assert.deepEqual(fire(e.t, { t: 'END_SURVIVOR_TURN' }).said, []);
  const mine = run(table([], [card('clock')]), { t: 'START_HORDE_TURN' }, { t: 'PHASE', phase: 'combat' }, { t: 'END_COMBAT', damage: 0 });
  assert.deepEqual(fire(mine, { t: 'END_SURVIVOR_TURN' }).said, ['clock end 2 ×1']);
  assert.ok(clock.length);
});

test('nothing for face-down cards, taps, counters, or an action that did nothing', () => {
  const s = table([card('watcher', CR)]), [w] = s.zones.battlefield;
  for (const a of [{ t: 'TAP', ids: [w], v: true }, { t: 'COUNTER', ids: [w], d: 1 }, { t: 'FLIP', ids: [w] }, { t: 'STACK_POP', ids: [1] }]) assert.deepEqual(fire(s, a).said, [], a.t);
  const down = run(s, { t: 'FLIP', ids: [w] });
  assert.deepEqual(fire(down, { t: 'CREATE', ref: 'zombie', name: 'Zombie', n: 1, creature: true }).said, []);
  assert.deepEqual(fire(down, { t: 'MOVE', ids: [w], to: 'graveyard' }).said, []);
});

test('an item leads back to its text; odd states and missing card data are quiet', () => {
  const s = table([card('watcher', CR)]), { items, t } = fire(s, { t: 'CREATE', ref: 'zombie', name: 'Zombie', n: 1, creature: true });
  assert.equal(triggerOf(DB, items[0]).line, 'Whenever another creature you control enters, draw a card.');
  assert.equal(triggerOf({}, items[0]), null);
  assert.deepEqual(newTriggers(s, t, {}, { t: 'CREATE' }), []);
  assert.deepEqual(newTriggers(null, t, DB, { t: 'CREATE' }), []);
  const old = structuredClone(s); delete old.seats; delete old.sTurn; delete old.zones.stack;
  assert.doesNotThrow(() => newTriggers(old, t, DB, { t: 'CREATE' }));
});

test('"that many": the damage dealt, or the cards that did it, adding up', () => {
  const db = { drone: { name: 'Drone', type: CRE, text: 'Whenever this creature deals combat damage to a player, create that many 0/1 colorless Eldrazi Spawn creature tokens.', power: '3', toughness: '3' },
    champ: { name: 'Champ', type: CRE, text: 'Whenever one or more tokens you control enter, put that many +1/+1 counters on this creature.', power: '1', toughness: '1' },
    z: { name: 'Z', type: 'Token Creature — Zombie', text: '', power: '1', toughness: '1' } };
  let s = skipSetup(game(Array.from({ length: 6 }, () => card('Spare'))));
  s = run(s, { t: 'CREATE', ref: 'drone', name: 'Drone', n: 2, creature: true }, { t: 'CREATE', ref: 'champ', name: 'Champ', n: 1, creature: true });
  const made = { t: 'CREATE', ref: 'z', name: 'Z', n: 4, creature: true };
  assert.deepEqual(newTriggers(s, reduce(s, made), db, made).map(x => [x.name, x.amt]), [['Champ', 4]]);
  s = run({ ...s, phase: 'main' }, { t: 'BEGIN_COMBAT', ids: s.zones.battlefield.slice(0, 2) });
  const end = { t: 'END_COMBAT', damage: 6 }, items = newTriggers(s, reduce(s, end), db, end);
  assert.deepEqual(items.map(x => [x.when, x.srcs.length, x.amt]), [['hits', 1, 3], ['hits', 1, 3]]);
  assert.ok(validAction({ t: 'STACK_PUSH', items }));
});

/* ----- tokens: "those tokens plus…", "twice that many", "whenever you create" ----- */
const TOK = {
  chatter: { name: 'Chatterfang, Squirrel General', type: 'Legendary Creature — Squirrel Warrior', parts: ['squirrel'],
    text: "Forestwalk (This creature can't be blocked as long as defending player controls a Forest.)\nIf one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.\n{B}, Sacrifice X Squirrels: Target creature gets +X/-X until end of turn." },
  lives: { name: 'Parallel Lives', type: 'Enchantment', text: 'If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.' },
  guard: { name: 'Guard', type: 'Creature — Human', text: 'Whenever another creature enters, you gain 1 life.' },
  faerie: { name: 'Faerie', type: 'Token Creature — Faerie', power: '1', toughness: '1', text: 'Flying' },
  squirrel: { name: 'Squirrel', type: 'Token Creature — Squirrel', power: '1', toughness: '1', colors: ['G'], text: '' },
};
const boardOf = (...refs) => refs.reduce((s, ref) => run(s, { t: 'CREATE', owner: 's1', ref, name: TOK[ref].name, n: 1, creature: ref !== 'lives' }), run(skipSetup(game([card('X')])), { t: 'SEAT', seat: 's1', name: 'Ann' }));
// Make `n` faeries, then apply every line about tokens as the To do tab does. Returns the state and the lines of the first action.
function makeTokens(s, n) {
  const a = { t: 'CREATE', owner: 's1', ref: 'faerie', name: 'Faerie', n, creature: true }, t = reduce(s, a), lines = newTriggers(s, t, TOK, a);
  let u = t;
  const later = [];
  for (const item of lines.filter(x => x.when === 'tokens')) for (const step of readEffects(triggerOf(TOK, item).effect, item.name).steps) for (const b of planStep(u, TOK, item, step).actions) {
    assert.ok(validAction(b), JSON.stringify(b));
    const v = reduce(u, b); later.push(...newTriggers(u, v, TOK, b)); u = v;
  }
  return { s: u, lines, later };
}

test('Chatterfang: a token made by another card brings that many Squirrels, once', () => {
  const r = makeTokens(boardOf('chatter'), 1);
  assert.deepEqual(r.lines.map(x => [x.name, x.when, x.amt]), [['Chatterfang, Squirrel General', 'tokens', 1]]);
  assert.ok(validAction({ t: 'STACK_PUSH', items: r.lines }));
  assert.equal(idsOf(r.s, 'Squirrel').length, 1);
  assert.deepEqual(r.later, [], 'its own Squirrels bring no more');
  assert.equal(idsOf(makeTokens(boardOf('chatter'), 5).s, 'Squirrel').length, 5);
});

test('tokens doubled, twice, and with Chatterfang: the counts Magic gives', () => {
  const count = (refs, n) => { const r = makeTokens(boardOf(...refs), n).s; return [idsOf(r, 'Faerie').length, idsOf(r, 'Squirrel').length]; };
  assert.deepEqual(count(['lives'], 3), [6, 0]);
  assert.deepEqual(count(['lives', 'lives'], 1), [4, 0]);
  assert.deepEqual(count(['chatter', 'lives'], 2), [4, 4]);
});

test('what an applied line makes sets off the other cards: enters, and the Horde\'s tokens are not yours', () => {
  const r = makeTokens(boardOf('chatter', 'guard'), 2);
  assert.deepEqual(tally(r.lines).filter(x => x.when === 'enters').map(x => x.srcs.length), [2]);
  assert.deepEqual(tally(r.later).map(x => [x.name, x.srcs.length]), [['Guard', 2]]);
  const s = boardOf('chatter'), a = { t: 'CREATE', ref: 'faerie', name: 'Faerie', n: 2, creature: true };
  assert.deepEqual(newTriggers(s, reduce(s, a), TOK, a), []);
  assert.deepEqual(read('Whenever you create one or more tokens, draw a card.').map(t => [t.when, t.once]), [['tokens', true]]);
});

test('"a creature you control with haste attacks" (Ognis): its own haste, given or switched on; not the others', () => {
  const D = {
    ognis: { name: "Ognis, the Dragon's Lash", type: 'Legendary Creature — Viashino Warrior', power: '3', toughness: '3', parts: ['treasure'],
      text: 'Haste\nWhenever a creature you control with haste attacks, create a tapped Treasure token.' },
    bear: { name: 'Bear', type: 'Creature — Bear', power: '2', toughness: '2', text: '' },
    boots: { name: 'Boots', type: 'Artifact — Equipment', text: 'Equipped creature has haste.' },
    treasure: { name: 'Treasure', type: 'Token Artifact — Treasure', text: '' },
  };
  const make = (ref, creature = true) => ({ t: 'CREATE', owner: 's1', ref, name: D[ref].name, n: 1, creature });
  const s = run(skipSetup(game([card('X')])), { t: 'SEAT', seat: 's1', name: 'Ann' }, make('ognis'), make('bear'), make('bear'), make('bear'), make('boots', false));
  const [ognis, b1, b2, b3, boots] = s.seats.s1.zones.battlefield;
  const u = run(s, { t: 'ATTACH', id: boots, host: b1 }, { t: 'KW', ids: [b2], kw: 'haste', on: true });
  const att = ids => { const a = { t: 'SURVIVOR_ATTACK', ids, tap: ids, damage: 1 }; return newTriggers(u, reduce(u, a), D, a); };
  assert.deepEqual(att([ognis]).map(x => [x.name, x.srcs.length]), [["Ognis, the Dragon's Lash", 1]]);
  assert.deepEqual(att([b3]), [], 'no haste');
  const three = att([ognis, b1, b2, b3]), [item] = three;
  assert.equal(three.length, 3, 'one for each');
  const { steps, check } = readEffects(triggerOf(D, item).effect, item.name), [a] = planStep(u, D, item, steps[0]).actions;
  assert.equal(check, false);
  assert.deepEqual([a.t, a.ref, a.n, a.tapped, a.owner], ['CREATE', 'treasure', 1, true, 's1']);
  for (const kw of ['menace', 'reach', 'lifelink', 'double strike', 'first strike', 'vigilance', 'indestructible'])
    assert.equal(read(`Whenever a creature you control with ${kw} attacks, draw a card.`)[0]?.subj.kw, kw);
});
