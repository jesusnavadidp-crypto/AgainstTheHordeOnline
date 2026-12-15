// Keyword abilities: reading them from text, what other cards give, the switches, and what combat does with them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kwGrants, ownKeywords } from '../horde/js/cardtext.js';
import { kwOn, kwState } from '../horde/js/rules.js';
import { combatHits, combatStrikes, survivorLifelink } from '../horde/js/combat.js';
import { validAction } from '../horde/js/actions.js';
import { newTriggers } from '../horde/js/triggers.js';
import { KW_TOGGLES, kwForSide } from '../horde/js/game.js';
import { blockText } from '../horde/js/ui/blockrules.js';
import { card, castTop, game, run, skipSetup } from './helpers.js';

const cr = (p, t, text = '', type = 'Creature — Zombie') => ({ type, power: String(p), toughness: String(t), text });
const db = {
  bear: cr(2, 2), giant: cr(5, 5), wall: cr(0, 4), wurm: cr(5, 5, 'Trample'), fs: cr(3, 1, 'First strike'), ds: cr(3, 3, 'Double strike, trample'),
  link: cr(3, 3, 'Lifelink'), dlink: cr(2, 2, 'Double strike, lifelink'), deadly: cr(4, 4, 'Deathtouch, trample'), stone: cr(1, 1, 'Indestructible'),
  toxic: cr(4, 4, 'Trample, toxic 1'), bird: cr(1, 1, 'Flying'),
  lord: cr(2, 2, 'Other Zombies you control have first strike and lifelink.'), rancor: { type: 'Enchantment — Aura', text: 'Enchant creature\nEnchanted creature gets +2/+0 and has trample.' },
  falcon: cr(2, 2, 'Each creature you control with a +1/+1 counter on it has trample.'), radha: cr(3, 3, 'During your turn, this creature has first strike.'),
  vito: cr(1, 3, 'Whenever you gain life, target opponent loses that much life.'),
};
// The Horde attacks with `attackers`; Ann has `mine`. blocks: { attackerIndex: [blocker indexes] }.
function fight(attackers, mine = [], blocks = {}, opts = {}) {
  let s = run(skipSetup(game(attackers.map(r => card(r, { ref: r, creature: !/rancor/.test(r) })), opts)), { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'START_HORDE_TURN' });
  s = castTop(s, attackers.length);
  const a = [...s.zones.battlefield];
  s = run(s, ...mine.map(ref => ({ t: 'CREATE', owner: 's1', ref, name: ref, n: 1, creature: true })), { t: 'BEGIN_COMBAT', ids: a.filter(i => s.cards[i].creature) });
  const b = [...s.seats.s1.zones.battlefield];
  for (const [i, js] of Object.entries(blocks)) s = run(s, { t: 'BLOCK', ids: [a[i]], v: true, by: b[js[0]], ...(js.length > 1 && { also: js.slice(1).map(j => b[j]) }) });
  return { s, a, b };
}
const end = (s, h = combatHits(s, db)) => ({ t: 'END_COMBAT', ...h });

test('a card\'s own keywords: its keyword lines, not sentences that name some', () => {
  const own = t => [...ownKeywords(t)];
  assert.deepEqual(own('Flying, first strike, trample (It can deal excess…)'), ['flying', 'first strike', 'trample']);
  assert.deepEqual(own('First strike; protection from black creatures'), ['first strike', 'protection from black creatures']);
  assert.deepEqual(own('Flying, ward {2}\nWhenever this creature attacks, draw a card.'), ['flying', 'ward {2}']);
  for (const t of ['Creatures you control have flying, first strike, and trample.', 'Creatures you control gain flying, first strike, vigilance until end of turn.',
    'Flying creatures can\'t block.', '{2}: This creature gains flying, trample until end of turn.', 'LEVEL 1-4\n4/4\nFirst strike'])
    for (const kw of KW_TOGGLES) assert.ok(!ownKeywords(t).has(kw), `${t} → ${kw}`);
});

test('keywords other cards give', () => {
  const g = t => kwGrants(t).map(({ kw, ...x }) => [kw, ...Object.keys(x).filter(k => x[k] && !['who', 'filter'].includes(k)), ...(x.who ? [x.who] : [])].join(' '));
  assert.deepEqual(g('Enchanted creature gets +2/+0 and has trample.'), ['trample attached']);
  assert.deepEqual(g('Equipped creature gets +1/+1 and has trample and lifelink.'), ['trample attached', 'lifelink attached']);
  assert.deepEqual(g('Equipped creature has vigilance, trample, and haste.'), ['vigilance attached', 'trample attached', 'haste attached']);
  assert.deepEqual(g('Enchanted creature gets +2/+2, has flying, and can\'t attack you.'), ['flying attached']);
  assert.deepEqual(g('Sliver creatures you control have double strike.'), ['double strike you']);
  assert.deepEqual(g('Attacking creatures you control have deathtouch.'), ['deathtouch attacking you']);
  for (const no of ['As long as enchanted creature is white, it gets +1/+1 and has lifelink.', 'Creatures your opponents control lose flying and can\'t have or gain flying.',
    'This creature has trample as long as it\'s attacking.', '{1}: Creatures you control have flying.', 'Creatures you control gain trample until end of turn.'])
    assert.deepEqual(g(no), [], no);
});

test('given in play: lords, Auras, counters, only on its controller\'s turn', () => {
  let { s, a, b } = fight(['bear', 'rancor', 'lord'], ['falcon', 'bear', 'radha']);
  const on = (id, kw) => kwOn(s, db, s.cards[id], kw);
  assert.ok(on(a[0], 'first strike') && on(a[0], 'lifelink') && !on(a[2], 'first strike') && !on(b[1], 'first strike'));
  assert.equal(kwState(s, db, s.cards[a[0]], 'first strike').by, 'lord');
  assert.ok(!on(a[0], 'trample'));
  s = run(s, { t: 'ATTACH', id: a[1], host: a[0] }, { t: 'COUNTER', ids: [b[1]], d: 1 });
  assert.ok(on(a[0], 'trample') && on(b[1], 'trample') && !on(b[0], 'trample'));
  assert.ok(!on(b[2], 'first strike'), 'the Horde\'s turn');
  s = run(s, { t: 'END_COMBAT', damage: 0 });
  assert.ok(on(b[2], 'first strike'));
  s = run(s, { t: 'KW', ids: [b[2]], kw: 'first strike', on: false });
  assert.ok(!on(b[2], 'first strike'), 'switched off by hand');
});

test('the switches reach combat: per card, per side, and off', () => {
  const { s, a } = fight(['giant', 'wurm'], ['bear', 'bear'], { 0: [0], 1: [1] });
  assert.equal(combatHits(s, db).damage, 3);
  assert.equal(combatHits(run(s, { t: 'KW', ids: [a[0]], kw: 'trample', on: true }), db).damage, 6);
  assert.equal(combatHits(run(s, { t: 'KW', ids: [a[1]], kw: 'trample', on: false }), db).damage, 0);
  assert.equal(combatHits(run(s, { t: 'SIDE_KW', kw: 'trample', v: true }, { t: 'SIDE_KW', kw: 'double strike', v: true }), db).damage, 16);
  for (const kw of KW_TOGGLES) assert.ok(validAction({ t: 'SIDE_KW', kw, v: true }) && validAction({ t: 'KW', ids: [1], kw, on: true }), kw);
});

test('trample step by step: first strike, double strike, deathtouch, toxic', () => {
  const dmg = (...x) => { const { damage, poison } = combatHits(fight(...x).s, db); return [damage, poison]; };
  assert.deepEqual(dmg(['wurm'], ['fs'], { 0: [0] }), [4, 0]);
  assert.deepEqual(dmg(['wurm'], ['fs', 'fs'], { 0: [0, 1] }), [0, 0], 'killed by first strike before it deals any');
  assert.deepEqual(dmg(['ds'], ['bear'], { 0: [0] }), [4, 0], '1 past the bear, then all 3');
  assert.deepEqual(dmg(['ds'], ['giant'], { 0: [0] }), [1, 0], '3 of 5, then the 2 left and 1 past');
  assert.deepEqual(dmg(['deadly'], ['giant', 'giant'], { 0: [0, 1] }), [2, 0]);
  assert.deepEqual(dmg(['toxic'], ['bear'], { 0: [0] }), [2, 1]);
  assert.deepEqual(dmg(['toxic'], ['giant'], { 0: [0] }), [0, 0], 'no poison when nothing goes through');
  const f = fight(['ds'], ['bear'], { 0: [0] });
  assert.deepEqual(combatStrikes(f.s, db), [{ id: f.a[0], damage: 4, poison: 0 }]);
});

test('lifelink: blockers, the Horde only with a life total, double strike twice', () => {
  const { s, b } = fight(['giant'], ['link'], { 0: [0] });
  assert.deepEqual(combatHits(s, db).gain, [[b[0], 3]]);
  assert.ok(validAction(end(s)));
  const t = run(s, end(s));
  assert.equal(t.life, 23);
  assert.ok(t.log.some(l => /Ann gains 3 life \(lifelink\)/.test(l.msg)));
  assert.equal(combatHits(fight(['link']).s, db).gain, undefined);
  const h = fight(['dlink'], [], {}, { hordeLife: true }), was = h.s.hordeLife;
  assert.deepEqual(combatHits(h.s, db).gain, [[h.a[0], 2], [h.a[0], 2]]);
  assert.equal(run(h.s, end(h.s)).hordeLife, was + 4);
  assert.equal(run(h.s, end(h.s)).life, 16);
});

test('lifelink sets off "whenever you gain life", and attacks on the Horde give it too', () => {
  const { s, b } = fight(['giant'], ['link', 'vito'], { 0: [0] }), a = end(s);
  assert.deepEqual(newTriggers(s, run(s, a), db, a).map(x => [x.name, x.amt]), [['vito', 3]]);
  const t = run(s, { t: 'END_COMBAT', damage: 0 });
  assert.deepEqual(survivorLifelink(t, db, b), [[b[0], 3]]);
  const hit = { t: 'SURVIVOR_ATTACK', ids: b, tap: b, damage: 4, gain: [[b[0], 3]] };
  assert.ok(validAction(hit) && !validAction({ t: 'LIFE', d: 1, gain: [[1, 1]] }));
  assert.equal(run(t, hit).life, 23);
  assert.deepEqual(newTriggers(t, run(t, hit), db, hit).filter(x => x.when === 'gain').map(x => x.amt), [3]);
});

test('each side shows the abilities that do something for it', () => {
  const on = (owner, s) => KW_TOGGLES.filter(k => kwForSide(k, owner, s));
  assert.ok(!on('s1').includes('trample') && on('s1').includes('reach') && on('s1').includes('lifelink'));
  assert.ok(on(null, { hordeLife: 10 }).includes('lifelink') && !on(null, { hordeLife: null }).includes('lifelink') && !on(null).includes('reach'));
});

test('blocking a flier says who can\'t', () => {
  assert.equal(blockText({ name: 'Dragon', blockedBy: 1 }, false, ['Bear']), 'Dragon has flying: Bear has neither flying nor reach');
  assert.equal(blockText({ name: 'Dragon', blockedBy: 1 }, false, []), 'Dragon: 1 blocker');
});
