// "That ability triggers an additional time". Real card texts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAgain } from '../horde/js/again.js';
import { card, game, idsOf, run, skipSetup } from './helpers.js';
import { act, down, resolveAll } from './table.js';

const cre = (name, kind, p, t, text = '') => ({ name, type: `Creature — ${kind}`, text, power: String(p), toughness: String(t), cmc: 3, colors: [] });
const DB = {
  x: { name: 'X', type: 'Creature', text: '' }, forest: { name: 'Forest', type: 'Basic Land — Forest', text: '' }, bear: cre('Bear', 'Bear', 2, 2), shock: { name: 'Shock', type: 'Instant', text: 'Shock deals 2 damage to any target.' },
  delney: { ...cre('Delney, Streetwise Lookout', 'Human Scout', 2, 2, "Creatures you control with power 2 or less can't be blocked by creatures with power 3 or greater.\nIf a triggered ability of a creature you control with power 2 or less triggers, that ability triggers an additional time.") },
  homunculus: cre('Homunculus Horde', 'Homunculus', 2, 2, "Whenever you draw your second card each turn, create a token that's a copy of this creature."),
  warden: cre('Soul Warden', 'Human Cleric', 1, 1, 'Whenever another creature enters, you gain 1 life.'),
  titan: cre('Grave Titan', 'Giant', 6, 6, 'Deathtouch\nWhenever this creature enters or attacks, create two 2/2 black Zombie creature tokens.'),
  sac: cre('Doomed Traveler', 'Human Soldier', 1, 1, 'When this creature dies, you gain 1 life.'),
  cavern: cre('Tireless Provisioner', 'Elf Scout', 3, 2, 'Landfall — Whenever a land you control enters, you gain 1 life.'),
  pan: { name: 'Panharmonicon', type: 'Artifact', text: 'If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.' },
  chocobo: cre('Traveling Chocobo', 'Bird', 3, 2, 'If a land or Bird you control entering the battlefield causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.'),
  teysa: cre('Teysa Karlov', 'Human Advisor', 2, 4, 'If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.\nCreature tokens you control have vigilance and lifelink.'),
  isshin: cre('Isshin, Two Heavens as One', 'Human Samurai', 3, 4, 'If a creature attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.'),
  throne: { ...cre('Roaming Throne', 'Golem', 4, 4, 'Ward {2}\nAs this creature enters, choose a creature type.\nThis creature is the chosen type in addition to its other types.\nIf a triggered ability of another creature you control of the chosen type triggers, it triggers an additional time.'), type: 'Artifact Creature — Golem' },
  veyran: cre('Veyran, Voice of Duality', 'Efreet Wizard', 2, 2, 'Magecraft — Whenever you cast or copy an instant or sorcery spell, Veyran gets +1/+1 until end of turn.\nIf you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.'),
  sanctum: { name: 'Sanctum of All', type: 'Legendary Enchantment — Shrine', text: 'If a triggered ability of another Shrine you control triggers while you control six or more Shrines, that ability triggers an additional time.' },
};
const seat = (s, id, name) => run(s, { t: 'SEAT_DECK', seat: id, name, deckName: 'D', hand: 2, order: [...Array(12).keys()], entries: Array.from({ length: 12 }, () => ({ ref: 'forest', name: 'Forest', section: 'main' })) });
const put = (s, ref, owner = 's1', n = 1) => run(s, { t: 'CREATE', ref, name: DB[ref].name, n, creature: /Creature/.test(DB[ref].type), ...(owner && { owner }) });
const table = (...refs) => refs.reduce((s, r) => put(s, r), seat(seat(skipSetup(game(Array.from({ length: 8 }, () => card('X')))), 's1', 'Ann'), 's2', 'Bob'));
const enters = (s, ref, owner = 's1') => act(s, DB, { t: 'CREATE', ref, name: DB[ref].name, n: 1, creature: /Creature/.test(DB[ref].type), ...(owner && { owner }) });
const times = (s, name) => down(s).filter(n => n === name).length;
const draw = s => act(s, DB, { t: 'SEAT_DRAW', seat: 's1', n: 1 });

test('Delney: Homunculus Horde triggers twice on the second draw', () => {
  const second = (...refs) => { const s = run(table(...refs), { t: 'SEAT_DRAW', seat: 's1', n: 1 }); return draw(s); };
  assert.equal(times(second('homunculus'), 'Homunculus Horde'), 1);
  const s = second('homunculus', 'delney');
  assert.equal(times(s, 'Homunculus Horde'), 2);
  assert.equal(idsOf(resolveAll(s, DB).s, 'Homunculus Horde').length, 3, 'two copies, and itself');
  assert.equal(times(second('homunculus', 'delney', 'delney'), 'Homunculus Horde'), 3, 'one more for each');
});

test('Delney: only creatures of its side, with power 2 or less', () => {
  assert.equal(times(enters(table('delney', 'warden'), 'bear'), 'Soul Warden'), 2);
  assert.equal(times(enters(table('delney'), 'titan'), 'Grave Titan'), 1, 'power 6');
  assert.equal(times(enters(put(table('delney'), 'warden', 's2'), 'bear'), 'Soul Warden'), 1, 'another player\'s');
  assert.equal(times(enters(put(table('delney'), 'warden', null), 'bear', null), 'Soul Warden'), 1, 'the Horde\'s');
  const big = run(table('delney', 'warden'), { t: 'COUNTER', ids: idsOf(table('delney', 'warden'), 'Soul Warden'), d: 2 });
  assert.equal(times(enters(big, 'bear'), 'Soul Warden'), 1, 'grown to 3/3');
  const s = table('delney', 'sac');
  assert.equal(times(act(s, DB, { t: 'MOVE', ids: idsOf(s, 'Doomed Traveler'), to: 'graveyard' }), 'Doomed Traveler'), 2, 'as it was before it died');
});

test('by what set it off: entering, dying, attacking, casting', () => {
  assert.equal(times(enters(table('pan'), 'titan'), 'Grave Titan'), 2);
  assert.equal(times(enters(table('pan', 'cavern'), 'forest'), 'Tireless Provisioner'), 1, 'a land is no artifact or creature');
  assert.equal(times(enters(table('chocobo', 'cavern'), 'forest'), 'Tireless Provisioner'), 2);
  assert.equal(times(enters(table('chocobo', 'warden'), 'bear'), 'Soul Warden'), 1);
  const t = table('teysa', 'sac');
  assert.equal(times(act(t, DB, { t: 'MOVE', ids: idsOf(t, 'Doomed Traveler'), to: 'graveyard' }), 'Doomed Traveler'), 2);
  const both = act(t, DB, { t: 'MOVE', ids: [...idsOf(t, 'Doomed Traveler'), ...idsOf(t, 'Teysa Karlov')], to: 'graveyard' });
  assert.equal(times(both, 'Doomed Traveler'), 2, 'they died together');
  assert.deepEqual(readAgain(DB.isshin.text).map(r => r.whens), [['attacks']]);
  assert.deepEqual(readAgain(DB.veyran.text).map(r => r.types), [['instant', 'sorcery']]);
});

test('the chosen type, and a condition', () => {
  let s = table('throne', 'warden');
  s = run(s, { t: 'CHOOSE', ids: idsOf(s, 'Roaming Throne'), word: 'cleric' });
  assert.equal(times(enters(s, 'bear'), 'Soul Warden'), 2);
  assert.equal(times(enters(run(s, { t: 'CHOOSE', ids: idsOf(s, 'Roaming Throne'), word: 'elf' }), 'bear'), 'Soul Warden'), 1);
  assert.deepEqual(readAgain(DB.sanctum.text).map(r => r.cond), ['you control six or more shrines']);
});
