// Real cards the engine once read wrong, skipped or never noticed (the card check of 2026-12-18; `npm run cards`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boosts, kwGrants } from '../horde/js/cardtext.js';
import { choices, entersTapped, kwOn, lore, power } from '../horde/js/rules.js';
import { readTriggers } from '../horde/js/triggers.js';
import { parseGroup, pickToken, planLine, planStep, readEffects, select } from '../horde/js/effects.js';
import { validAction } from '../horde/js/actions.js';
import { card, game, idOf, idsOf, run, skipSetup } from './helpers.js';
import { act, resolveAll } from './table.js';

const cre = (name, kind, p, t, text = '', extra = {}) => ({ name, type: `Creature — ${kind}`, power: String(p), toughness: String(t), text, colors: ['G'], ...extra });
const thing = (name, type, text = '') => ({ name, type, text, colors: [] });
const DB = {
  x: { name: 'X', type: 'Sorcery', text: '' },
  bear: cre('Bear', 'Bear', 2, 2), ogre: cre('Ogre', 'Ogre', 4, 4), zombie: cre('Zombie', 'Zombie', 2, 2, '', { colors: ['B'] }), fish: cre('Fish', 'Fish', 1, 1, '', { colors: ['U'] }),
  golem: { ...cre('Golem', 'Golem', 3, 3, ''), type: 'Artifact Creature — Golem', colors: [] },
  wall: cre('Wall', 'Wall', 0, 4, 'Defender'), rat: cre('Rat', 'Phyrexian Rat', 1, 1, 'Infect'), rock: thing('Rock', 'Artifact'), land: thing('Land', 'Basic Land — Forest'),
  nobilis: cre('Nobilis of War', 'Spirit', 3, 4, 'Flying\nAttacking creatures you control get +2/+0.'),
  hand: cre('Hand of the Praetors', 'Phyrexian Zombie', 3, 2, 'Infect\nOther creatures you control with infect get +1/+1.'),
  bearers: cre('Stalwart Shield-Bearers', 'Human Soldier', 0, 3, 'Defender\nOther creatures you control with defender get +0/+2.'),
  prava: cre('Prava', 'Human', 3, 3, 'During your turn, creature tokens you control get +1/+4.'),
  vorrac: cre('Copperhoof Vorrac', 'Boar Beast', 2, 2, 'Trample\nThis creature gets +1/+1 for each untapped permanent your opponents control.'),
  ascension: thing('Beastmaster Ascension', 'Enchantment', 'Whenever a creature you control attacks, you may put a quest counter on this enchantment.\nAs long as this enchantment has seven or more quest counters on it, creatures you control get +5/+5.'),
  swarm: cre('The Swarmweaver', 'Scarecrow', 2, 3, 'Delirium — As long as there are four or more card types among cards in your graveyard, Bears and Spiders you control get +1/+1 and have deathtouch.'),
  walls: thing('The Walls of Ba Sing Se', 'Legendary Artifact', 'Other permanents you control have indestructible.'),
  petro: thing('Muraganda Petroglyphs', 'Enchantment', 'Creatures with no abilities get +2/+2.'),
  mirror: thing('Mirror Box', 'Artifact', 'Each nontoken creature you control gets +1/+1 for each other creature you control with the same name as that creature.'),
  arms: thing('Coat of Arms', 'Artifact', 'Each creature gets +1/+1 for each other creature on the battlefield that shares at least one creature type with it.'),
  door: thing('Door of Destinies', 'Artifact', 'As this artifact enters, choose a creature type.\nWhenever you cast a spell of the chosen type, put a charge counter on this artifact.\nCreatures you control of the chosen type get +1/+1 for each charge counter on this artifact.'),
  soulless: cre('Soulless One', 'Zombie Avatar', '*', '*', "Soulless One's power and toughness are each equal to the number of Zombies on the battlefield plus the number of Zombie cards in all graveyards."),
  extinct: cre('Lord of Extinction', 'Elemental', '*', '*', "Lord of Extinction's power and toughness are each equal to the number of cards in all graveyards."),
  skullclamp: thing('Skullclamp', 'Artifact — Equipment', 'Equipped creature gets +1/-1.\nWhenever equipped creature dies, draw two cards.\nEquip {1}'),
  uprising: thing("Garruk's Uprising", 'Enchantment', 'Whenever a creature you control with power 4 or greater enters, draw a card.'),
  celebrant: cre('Cruel Celebrant', 'Vampire', 1, 2, 'Whenever this creature or another creature or planeswalker you control dies, each opponent loses 1 life and you gain 1 life.'),
  toxin: cre('Toxin Sliver', 'Sliver', 3, 3, "Whenever a Sliver deals combat damage to a creature, destroy that creature. It can't be regenerated."),
  nest: thing('Nest of Scarabs', 'Enchantment', 'Whenever you put one or more -1/-1 counters on a creature, you gain that much life.'),
  medic: cre('Frontline Medic', 'Human', 3, 3, 'Battalion — Whenever this creature and at least two other creatures attack, creatures you control gain indestructible until end of turn.'),
  blood: thing('Exquisite Blood', 'Enchantment', 'Whenever an opponent loses life, you gain that much life.'),
  brass: thing('City of Brass', 'Land', 'Whenever this land becomes tapped, it deals 1 damage to you.'),
  tapland: thing('Guildgate', 'Land', 'This land enters tapped.\nWhenever this land becomes tapped, it deals 1 damage to you.'),
  necro: thing('Waste Not', 'Enchantment', 'Whenever you discard a card, you gain 1 life.'),
  market: thing('Market', 'Enchantment', 'At the beginning of your first main phase, you gain 1 life.'),
  sheoldred: cre('Sheoldred', 'Praetor', 6, 6, "At the beginning of each opponent's upkeep, that player sacrifices a creature of their choice."),
  saga: thing('The Saga', 'Enchantment — Saga', '(As this Saga enters and after your draw step, add a lore counter. Sacrifice after II.)\nI — You gain 2 life.\nII — You gain 3 life.'),
};
const make = (ref, owner = 's1', n = 1) => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: /Creature/.test(DB[ref].type), ...(owner && { owner }) });
// Ann's board, on the Survivors' turn (the Horde has ten cards left).
const table = (...refs) => run(skipSetup(game(Array(10).fill(card('X')))), { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', hand: 0, entries: Array(9).fill({ ref: 'bear', name: 'Spare', section: 'main', creature: true }) },
  { t: 'START_HORDE_TURN' }, { t: 'BEGIN_COMBAT', ids: [] }, { t: 'END_COMBAT', damage: 0 }, ...refs.map(r => make(r)));
const pt = (s, name) => { const { p, t } = power(s, DB, s.cards[idOf(s, name)]); return `${p}/${t}`; };
const count = (s, name, d, kind) => run(s, { t: 'COUNTER', ids: idsOf(s, name), d, ...(kind && { kind }) });
const after = (s, a) => resolveAll(act(s, DB, a), DB);

test('"nonblue", "nonartifact": the cards that are it are left out', () => {
  const s = table('bear', 'fish', 'golem', 'zombie'), names = g => select(s, DB, { owner: 's1', srcs: [] }, parseGroup(g)).map(id => s.cards[id].name);
  assert.deepEqual(names('all nonblue creatures'), ['Bear', 'Golem', 'Zombie']);
  assert.deepEqual(names('each nonartifact creature'), ['Bear', 'Fish', 'Zombie']);
  assert.deepEqual(names('each nonartifact, nonblack creature'), ['Bear', 'Fish']);
  assert.deepEqual(names('each non-Zombie creature'), ['Bear', 'Fish', 'Golem']);
});

test('a number ends where the next thing to do begins', () => {
  const steps = (t, n) => readEffects(t, n);
  const good = steps("Draw cards equal to the sacrificed creature's power, then discard three cards.");
  assert.deepEqual([good.steps[0].n.x, good.steps[1].then.do, good.steps[1].n], ["the sacrificed creature's power", 'discard', 3]);
  const march = steps('You draw cards equal to the greatest toughness among creatures you control, then put any number of creature cards from your hand onto the battlefield.');
  assert.deepEqual([march.steps.length, march.steps[0].n.x, march.check], [1, 'the greatest toughness among creatures you control', true]);
  const x = steps('Draw X cards, where X is the number of Elves you control, then discard two cards.');
  assert.deepEqual([x.steps[0].n.x, x.steps[1].n], ['the number of elves you control', 2]);
});

test('"those creatures" are the ones the sentence before was about; "it" after a target is left to the player', () => {
  const call = readEffects('Draw a card for each creature you control with a +1/+1 counter on it. Those creatures gain indestructible until end of turn.');
  const s = count(table('bear', 'ogre'), 'Ogre', 1), item = { name: 'Inspiring Call', when: 'spell', owner: 's1', srcs: [9999] };
  assert.equal(call.check, false);
  assert.equal(planStep(s, DB, item, call.steps[0]).n, 1);
  assert.deepEqual(planStep(s, DB, item, call.steps[1]).actions.map(a => a.ids), [idsOf(s, 'Ogre')]);
  const veil = readEffects('Put a +1/+1 counter on target creature you control. It gains hexproof until end of turn.');
  assert.deepEqual([veil.steps.length, veil.check], [1, true]);
  assert.equal(readEffects('Put two +1/+1 counters on this creature. It gains trample until end of turn.').steps[1].on, 'self');
  assert.equal(readEffects('Put a +1/+1 counter on it and it gains trample until end of turn.').steps[1].on, 'of');
});

test('something for later in the turn isn\'t done now', () => {
  assert.deepEqual(readEffects('Until end of turn, whenever a Kraken attacks, draw a card.'), { steps: [], check: true });
});

test('a token with keywords is the card\'s token that has them', () => {
  const wurm = (id, text) => ({ id, name: 'Wurm', type: 'Token Artifact Creature — Wurm', power: '3', toughness: '3', colors: [], text });
  const db = { engine: { name: 'Wurmcoil Engine', type: 'Artifact Creature — Phyrexian Wurm', parts: ['life', 'death'] }, life: wurm('life', 'Lifelink'), death: wurm('death', 'Deathtouch (Any amount is lethal.)') };
  const { steps } = readEffects('create a 3/3 colorless Phyrexian Wurm artifact creature token with deathtouch and a 3/3 colorless Phyrexian Wurm artifact creature token with lifelink.');
  assert.deepEqual(steps.map(st => pickToken(table(), db, { ref: 'engine', srcs: [] }, st)), ['death', 'life']);
  const deck = { ...table(), deck: { tokenRefs: ['life'] } };
  assert.equal(pickToken(deck, db, { ref: 'engine', srcs: [] }, steps[0]), 'death', 'not the deck\'s other one');
});

test('"target commander" is a commander; "modified" is no creature type', () => {
  const step = readEffects('Target commander gains lifelink until end of turn.').steps[0];
  const s = run(table('bear'), { t: 'SEAT_DECK', seat: 's2', name: 'Bo', deckName: 'D', hand: 0, entries: [{ ref: 'ogre', name: 'Ogre', section: 'commander', creature: true }] });
  const boss = s.seats.s2.zones.command[0], t = run(s, { t: 'MOVE', ids: [boss], to: 'battlefield' });
  assert.deepEqual(planStep(t, DB, { owner: 's1', srcs: [1] }, step).pick.pool, [boss]);
  assert.equal(kwGrants('Modified creatures you control have trample.').length, 0);
});

test('power that counts several things, and every graveyard', () => {
  const s = table('soulless', 'zombie', 'extinct');
  assert.equal(pt(s, 'Soulless One'), '2/2');
  const lib = s.seats.s1.zones.library.slice(0, 2), dead = run(s, { t: 'MOVE', ids: lib, to: 'graveyard' }, { t: 'MILL', n: 3 });
  assert.equal(pt(dead, 'Lord of Extinction'), '5/5');
  assert.equal(pt({ ...dead, cards: { ...dead.cards, [lib[0]]: { ...dead.cards[lib[0]], ref: 'zombie' } } }, 'Soulless One'), '3/3');
});

test('bonuses for attackers, for a keyword, and during your turn', () => {
  let s = table('nobilis', 'bear');
  assert.equal(pt(s, 'Bear'), '2/2');
  s = { ...s, cards: { ...s.cards, [idOf(s, 'Bear')]: { ...s.cards[idOf(s, 'Bear')], attacking: true } } };
  assert.deepEqual([pt(s, 'Bear'), pt(s, 'Nobilis of War')], ['4/2', '3/4']);
  s = table('hand', 'rat', 'bear');
  assert.deepEqual([pt(s, 'Rat'), pt(s, 'Bear'), pt(s, 'Hand of the Praetors')], ['2/2', '2/2', '3/2']);
  assert.equal(pt(run(s, { t: 'KW', ids: idsOf(s, 'Bear'), kw: 'infect', on: true }), 'Bear'), '3/3', 'switched on');
  s = table('bearers', 'wall', 'bear');
  assert.deepEqual([pt(s, 'Wall'), pt(s, 'Bear'), pt(s, 'Stalwart Shield-Bearers')], ['0/6', '2/2', '0/3']);
  s = table('prava', 'bear');
  assert.equal(pt(s, 'Bear'), '3/6', 'a token');
  assert.equal(pt(run(s, { t: 'END_SURVIVOR_TURN' }), 'Bear'), '2/2', 'not on the Horde\'s turn');
});

test('bonuses that count, or wait for something', () => {
  let s = run(table('vorrac'), make('rock', null, 3));
  assert.equal(pt(s, 'Copperhoof Vorrac'), '5/5');
  assert.equal(pt(run(s, { t: 'TAP', ids: idsOf(s, 'Rock').slice(1), v: true }), 'Copperhoof Vorrac'), '3/3');
  s = count(table('ascension', 'bear'), 'Beastmaster Ascension', 6, 'generic');
  assert.equal(pt(s, 'Bear'), '2/2');
  assert.equal(pt(count(s, 'Beastmaster Ascension', 1, 'generic'), 'Bear'), '7/7');
  s = table('swarm', 'bear', 'ogre');
  assert.equal(pt(s, 'Bear'), '2/2');
  const lib = s.seats.s1.zones.library.slice(0, 4), refs = ['bear', 'rock', 'land', 'petro'];
  s = run(s, { t: 'MOVE', ids: lib, to: 'graveyard' });
  s = { ...s, cards: { ...s.cards, ...Object.fromEntries(lib.map((id, i) => [id, { ...s.cards[id], ref: refs[i] }])) } };
  const bear = s.cards[s.seats.s1.zones.battlefield[1]];
  assert.deepEqual([power(s, DB, bear).p, kwOn(s, DB, bear, 'deathtouch'), pt(s, 'Ogre')], [3, true, '4/4']);
});

test('other permanents are indestructible too, not only creatures', () => {
  const s = run(table('walls', 'rock', 'bear'), make('rock', null)), [mine, theirs] = idsOf(s, 'Rock');
  assert.deepEqual([mine, theirs, idOf(s, 'Bear'), idOf(s, DB.walls.name)].map(id => kwOn(s, DB, s.cards[id], 'indestructible')), [true, false, true, false]);
});

test('no abilities, the same name, a shared type', () => {
  let s = table('petro', 'bear', 'wall');
  assert.deepEqual([pt(s, 'Bear'), pt(s, 'Wall')], ['4/4', '0/4']);
  assert.equal(pt(run(s, { t: 'KW', ids: idsOf(s, 'Bear'), kw: 'flying', on: null }, { t: 'PUMP', ids: idsOf(s, 'Bear'), kw: ['flying'] }), 'Bear'), '2/2');
  s = table('mirror');
  s = run(s, { t: 'MOVE', ids: s.seats.s1.zones.library.slice(0, 3), to: 'battlefield' });
  assert.equal(power(s, DB, s.cards[s.seats.s1.zones.battlefield[1]]).p, 4);
  s = run(table('arms', 'zombie', 'soulless', 'bear'), make('zombie', null));
  assert.deepEqual([pt(s, 'Zombie'), pt(s, 'Bear')], ['4/4', '2/2']);
});

test('a chosen creature type: chosen as it enters, changed by hand, gone when it leaves', () => {
  const was = table('zombie', 'bear'), s = run(was, make('door'));
  const [pick] = choices(was, s, DB);
  assert.deepEqual(pick, { id: idOf(s, 'Door of Destinies'), word: 'bear' });
  assert.deepEqual(choices(s, s, DB), [], 'not again');
  const choose = word => ({ t: 'CHOOSE', ids: [pick.id], word });
  for (const w of ['bear', null]) assert.ok(validAction(choose(w)));
  for (const w of ['Bear!', '', 5]) assert.ok(!validAction(choose(w)));
  const two = count(run(s, choose('bear')), 'Door of Destinies', 2, 'generic');
  assert.deepEqual([pt(two, 'Bear'), pt(two, 'Zombie')], ['4/4', '2/2']);
  assert.equal(pt(run(two, choose('zombie')), 'Zombie'), '4/4');
  assert.equal(pt(run(two, choose(null)), 'Bear'), '2/2');
  assert.equal(boosts('Creatures you control of the chosen color get +1/+0.')[0].chosen, true);
  assert.equal(run(table(), { t: 'CHOOSE', ids: [9999], word: 'bear' }).cards[9999], undefined);
});

test('what an Equipment is on, power 4 or more, artifacts and planeswalkers too', () => {
  let s = table('skullclamp', 'ogre');
  s = run(s, { t: 'ATTACH', id: idOf(s, 'Skullclamp'), host: idOf(s, 'Ogre') });
  assert.deepEqual(after(s, { t: 'MOVE', ids: idsOf(s, 'Ogre'), to: 'graveyard' }).order, ['Skullclamp']);
  s = table('uprising');
  assert.deepEqual(after(s, make('bear')).order, []);
  assert.deepEqual(after(s, make('ogre')).order, ["Garruk's Uprising"]);
  const read = t => readTriggers(t, 'Creature — Vampire', 'Cruel Celebrant')[0].subj;
  assert.deepEqual(read(DB.celebrant.text).filter, [[['type', 'creature']], [['type', 'planeswalker']]]);
  s = table('celebrant', 'bear', 'rock');
  assert.equal(after(s, { t: 'MOVE', ids: idsOf(s, 'Rock'), to: 'graveyard' }).order.length, 0);
  assert.equal(after(s, { t: 'MOVE', ids: idsOf(s, 'Bear'), to: 'graveyard' }).order.length, 1);
});

test('combat damage to a creature: that creature', () => {
  const s = run(table('toxin'), make('ogre', null), { t: 'STEP', from: 'main1', step: 'combat' }), [sliver] = idsOf(s, 'Toxin Sliver'), [ogre] = idsOf(s, 'Ogre');
  const a = run(s, { t: 'DECLARE_ATTACK', ids: [sliver], tap: [sliver] }, { t: 'BLOCK', ids: [sliver], v: true, by: ogre }, { t: 'BLOCKERS' });
  const hit = act(a, DB, { t: 'SURVIVOR_ATTACK', ids: [sliver], damage: 0 });
  assert.deepEqual(hit.stack.map(x => [x.when, x.of]), [['wounds', [ogre]]]);
});

test('three attackers, -1/-1 counters, discards, life lost', () => {
  let s = run(table('medic', 'bear', 'ogre'), { t: 'STEP', from: 'main1', step: 'combat' });
  const ids = s.seats.s1.zones.battlefield;
  assert.equal(act(s, DB, { t: 'DECLARE_ATTACK', ids: ids.slice(0, 2), tap: [] }).stack.length, 0);
  assert.equal(act(s, DB, { t: 'DECLARE_ATTACK', ids, tap: [] }).stack.length, 1);
  s = run(table('nest'), make('ogre', null));
  assert.equal(after(s, { t: 'COUNTER', ids: idsOf(s, 'Ogre'), d: -2 }).s.life, s.life + 2);
  assert.equal(after(s, { t: 'COUNTER', ids: idsOf(s, 'Ogre'), d: 2 }).s.life, s.life);
  s = run(table('necro'), { t: 'SEAT_DRAW', seat: 's1', n: 2 });
  assert.equal(after(s, { t: 'MOVE', ids: s.seats.s1.zones.hand, to: 'graveyard' }).s.life, s.life + s.seats.s1.zones.hand.length);
  s = table('blood');
  assert.equal(after(s, { t: 'DAMAGE_HORDE', n: 3 }).s.life, s.life + 3);
  assert.equal(after(s, { t: 'LIFE', d: -3 }).s.life, s.life - 3, 'not your own');
});

test('becomes tapped, not enters tapped', () => {
  const s = table('brass');
  assert.equal(after(s, { t: 'TAP', ids: idsOf(s, 'City of Brass'), v: true }).s.life, s.life - 1);
  assert.equal(after(run(s, { t: 'TAP', ids: idsOf(s, 'City of Brass'), v: true }), { t: 'TAP', ids: idsOf(s, 'City of Brass'), v: true }).s.life, s.life, 'it was');
  assert.equal(entersTapped(s, run(s, make('tapland')), DB).size, 1);
});

test('the first main phase, and each opponent\'s upkeep', () => {
  const s = run(table('market', 'sheoldred'), make('bear', null), make('ogre', null), { t: 'END_SURVIVOR_TURN' });
  const up = act(s, DB, { t: 'START_HORDE_TURN' });
  assert.deepEqual(up.stack.map(x => [x.name, x.when]), [['Sheoldred', 'upkeep']]);
  assert.equal(planLine(up, DB, up.stack[0]).plans[0].pick.pool.length, 2, 'one of the Horde\'s');
  const mine = act(run(resolveSkip(up), { t: 'BEGIN_COMBAT', ids: [] }), DB, { t: 'END_COMBAT', damage: 0 });
  assert.deepEqual(mine.stack.map(x => [x.name, x.when]), [['Market', 'main']]);
});
const resolveSkip = s => run(s, { t: 'STACK_POP', ids: s.stack.map(x => x.id), how: 'skipped' });

test('a Saga: a lore counter as it enters and each turn, its chapters, and then it is sacrificed', () => {
  const was = table(), s = run(was, make('saga')), id = idOf(s, 'The Saga'), tell = { t: 'COUNTER', ids: [id], d: 1, kind: 'generic' };
  assert.deepEqual(lore(was, s, DB), [id]);
  assert.deepEqual(lore(s, s, DB), []);
  const one = after(s, tell).s;
  assert.equal(one.life, s.life + 2);
  const horde = run(one, { t: 'END_SURVIVOR_TURN' }, { t: 'START_HORDE_TURN' }, { t: 'BEGIN_COMBAT', ids: [] }), mine = run(horde, { t: 'END_COMBAT', damage: 0 });
  assert.deepEqual([lore(one, horde, DB), lore(horde, mine, DB)], [[], [id]]);
  const two = after(mine, tell).s;
  assert.equal(two.life, s.life + 5);
  assert.ok(!two.seats.s1.zones.battlefield.includes(id));
});

test('events under a first name, and several kinds of spell', () => {
  assert.deepEqual(readTriggers('When Loran enters, draw a card.', 'Legendary Creature — Human', 'Loran of the Third Path').map(t => t.when), ['enters']);
  assert.equal(readTriggers('Whenever you cast an Aura, Equipment, or Vehicle spell, draw a card.', 'Creature — Dwarf', 'Sram')[0].subj.filter.length, 3);
  assert.deepEqual(readTriggers('Magecraft — Whenever you cast or copy an instant or sorcery spell, draw a card.', 'Creature — Human', 'X').map(t => t.when), ['cast']);
});
