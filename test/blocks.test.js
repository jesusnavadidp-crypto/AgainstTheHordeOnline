// Both sides attack and block: the Survivors' attack in two moments (DECLARE_ATTACK, SURVIVOR_ATTACK), confirmed blocks (BLOCKERS)
// and what blocking sets off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openBlocks, reduce } from '../horde/js/game.js';
import { validAction } from '../horde/js/actions.js';
import { combatHits, survivorClashes, survivorHits } from '../horde/js/combat.js';
import { hordeBlockers } from '../horde/js/rules.js';
import { stackKey } from '../horde/js/copies.js';
import { newTriggers, readTriggers } from '../horde/js/triggers.js';
import { card, game, idOf, idsOf, run, skipSetup, zoneOf } from './helpers.js';
import { act, down, resolveTop } from './table.js';

const cr = (name, p, t, text = '', more = {}) => ({ name, type: 'Creature — Beast', power: String(p), toughness: String(t), text, ...more });
const GARGAROTH = 'Reach, vigilance, trample\nWhenever this creature attacks or blocks, choose one —\n• Create a 3/3 green Beast creature token.\n• You gain 3 life.\n• Draw a card.';
const db = {
  elder: cr('Elder Gargaroth', 6, 6, GARGAROTH), bear: cr('Bear', 2, 2), wall: cr('Wall', 0, 4), first: cr('First', 3, 1, 'First strike'),
  wurm: cr('Wurm', 5, 5, 'Trample'), link: cr('Link', 3, 3, 'Lifelink'), rat: cr('Rat', 2, 2, 'Infect'), toxic: cr('Toxic', 2, 2, 'Toxic 1'),
  deadly: cr('Deadly', 1, 1, 'Deathtouch'), watcher: cr('Watcher', 1, 1, 'Whenever a creature you control blocks, you gain 1 life.'),
  thorn: cr('Thorn', 2, 5, 'Whenever this creature blocks or becomes blocked by a creature, that creature gets -1/-1 until end of turn.'),
  proud: cr('Proud', 2, 2, 'Whenever this creature becomes blocked, it gets +2/+2 until end of turn.'),
  hurt: cr('Hurt', 1, 4, 'Whenever this creature is dealt damage, you gain 1 life.'), thief: cr('Thief', 2, 2, 'Whenever this creature deals combat damage to a player, you gain 1 life.'),
  mourn: cr('Mourn', 1, 1, 'Whenever another creature you control dies, you gain 1 life.'),
};
const make = (ref, owner) => ({ t: 'CREATE', ref, name: db[ref].name, n: 1, creature: true, ...(owner && { owner }) });
// Ann's `mine` against the Horde's `horde`, on a Survivors' turn (`theirs`: in the Horde's combat, all of it attacking).
function table(mine, horde, theirs = false) {
  let s = run(skipSetup(game(Array.from({ length: 20 }, () => card('X')))), { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'START_HORDE_TURN' },
    ...mine.map(r => make(r, 's1')), ...horde.map(r => make(r)));
  const a = [...s.seats.s1.zones.battlefield], b = [...s.zones.battlefield];
  s = theirs ? run(s, { t: 'PHASE', phase: 'main' }, { t: 'BEGIN_COMBAT', ids: b, tap: b }) : run(s, { t: 'BEGIN_COMBAT', ids: [] }, { t: 'END_COMBAT', damage: 0 });
  return { s, a, b };
}
const block = (id, by, ...also) => ({ t: 'BLOCK', ids: [id], v: true, by, ...(also.length && { also }) });
const strike = (s, ids) => ({ t: 'SURVIVOR_ATTACK', ids, ...survivorHits(s, db, ids) });

test('the Survivors attack: they tap and the step is blocks; the damage comes after, once, and then main 2', () => {
  const { s, a, b } = table(['bear', 'link'], ['wall']), lib = s.zones.library.length;
  const t = run(s, { t: 'DECLARE_ATTACK', ids: a, tap: [a[0]] });
  assert.deepEqual([t.step, t.cards[a[0]].tapped, t.cards[a[1]].tapped, t.cards[a[1]].attacking, t.zones.library.length], ['blocks', true, false, true, lib]);
  assert.deepEqual(run(t, { t: 'DECLARE_ATTACK', ids: [a[0]], tap: [] }).cards[a[1]].attacking, true, 'a second press changes nothing');
  assert.equal(run(t, { t: 'STEP', step: 'main2', from: 'blocks' }).step, 'blocks', 'STEP doesn\'t skip the damage');
  assert.equal(run(t, { t: 'ATTACK', ids: [a[0]], v: false }).step, 'blocks');
  const u = run(t, block(a[0], b[0]), { t: 'BLOCKERS' }), end = run(u, strike(u, a));
  assert.deepEqual([end.step, end.zones.library.length, end.life], ['main2', lib - 3, 23]);
  for (const id of [...a, ...b]) { const c = end.cards[id]; assert.ok(!c.attacking && !c.blocked && !c.blocking && c.blockedBy == null && !c.blockSet); }
  assert.equal(run(table(['bear'], [], true).s, { t: 'DECLARE_ATTACK', ids: a }).step, undefined, 'not on the Horde\'s turn');
});

test('who may block: the other side, untapped; a Survivor\'s attacker only once they have attacked', () => {
  const { s, a, b } = table(['bear', 'wall'], ['bear', 'wall']);
  assert.ok(!run(s, { t: 'ATTACK', ids: [a[0]], v: true }, block(a[0], b[0])).cards[a[0]].blocked, 'not yet');
  const t = run(s, { t: 'TAP', ids: [b[0]], v: true }, { t: 'DECLARE_ATTACK', ids: [a[0]], tap: [a[0]] });
  assert.deepEqual(hordeBlockers(t), [b[1]]);
  assert.ok(!run(t, block(a[0], b[0])).cards[a[0]].blocked, 'tapped');
  assert.equal(run(t, block(a[0], a[1])).cards[a[0]].blockedBy ?? null, null, 'not its own side');
  const u = run(t, block(a[0], b[1]));
  assert.deepEqual([u.cards[a[0]].blockedBy, u.cards[b[1]].blocking], [b[1], a[0]]);
  assert.match(u.log.at(-1).msg, /Wall \(Horde\) blocks Bear/);
  assert.equal(run(u, { t: 'MOVE', ids: [b[1]], to: 'graveyard' }).cards[a[0]].blocked, true, 'stays blocked');
  assert.ok(!run(u, { t: 'END_SURVIVOR_TURN' }).cards[b[1]].blocking, 'ending the turn lets go of them');
});

test('one combat for both sides: first strike, trample, deathtouch, lifelink', () => {
  const go = (mine, horde, ...by) => {
    const { s, a, b } = table(mine, horde), t = run(s, { t: 'DECLARE_ATTACK', ids: a }, block(a[0], ...by.map(i => b[i])));
    return { ...survivorHits(t, db, a), a, b, t };
  };
  const f = go(['first'], ['bear'], 0);
  assert.deepEqual([f.damage, f.kill], [0, [f.b[0]]]);
  const w = go(['wurm'], ['bear', 'bear'], 0, 1);
  assert.deepEqual([w.damage, w.kill.length], [1, 2]);
  assert.deepEqual(survivorClashes(w.t, db, w.a)[0].by.map(x => x.dealt), [2, 2]);
  const d = go(['wurm'], ['deadly'], 0);
  assert.deepEqual([d.damage, d.kill.sort()], [4, [d.a[0], d.b[0]].sort()]);
  const l = go(['link'], ['wall'], 0);
  assert.deepEqual([l.damage, l.gain], [0, [[l.a[0], 3]]]);
  const r = go(['rat'], ['wall'], 0);
  assert.deepEqual(r.counters, [[r.b[0], -2]]);
});

test('against the Horde infect and toxic are plain damage, as before', () => {
  const { s, a } = table(['rat', 'toxic'], []), t = run(s, { t: 'DECLARE_ATTACK', ids: a });
  assert.deepEqual(survivorHits(t, db, a), { damage: 4, kill: [], counters: [] });
});

test('reading blocks: "attacks or blocks", "becomes blocked", and by whom', () => {
  const read = x => readTriggers(x, 'Creature — Beast', 'Elder Gargaroth').map(t => [t.when, !!t.foe, t.subj?.who]);
  assert.deepEqual(read(GARGAROTH), [['attacks', false, undefined], ['blocks', false, undefined]]);
  assert.deepEqual(read('Whenever this creature blocks or becomes blocked, draw a card.'), [['blocks', false, undefined], ['blocked', false, undefined]]);
  assert.deepEqual(read('Whenever this creature blocks or becomes blocked by a creature, draw a card.'), [['blocks', true, undefined], ['blocked', true, undefined]]);
  assert.deepEqual(read('Whenever this creature blocks a creature, draw a card.'), [['blocks', true, undefined]]);
  assert.deepEqual(read('Whenever a creature you control becomes blocked, draw a card.'), [['blocked', false, 'you']]);
  assert.deepEqual(read('Whenever this creature becomes blocked by a Goblin, draw a card.'), [], 'not understood: left out');
});

test('Elder Gargaroth triggers when it attacks and when it blocks, and the mode chosen resolves', () => {
  const { s, a } = table(['elder'], ['bear']);
  let t = act(s, db, { t: 'DECLARE_ATTACK', ids: a, tap: [] });
  assert.deepEqual(t.stack.map(x => [x.name, x.when]), [['Elder Gargaroth', 'attacks']]);
  t = resolveTop(t, db, { choice: { modes: [1] } });
  assert.equal(t.life, 23);
  assert.deepEqual(down(act(t, db, strike(t, a))), [], 'the damage isn\'t a second attack');

  const h = table(['elder'], ['bear', 'bear'], true);
  let u = act(h.s, db, block(h.b[0], h.a[0]));
  assert.deepEqual(down(u), [], 'only once the blocks are final');
  assert.ok(openBlocks(u));
  u = act(u, db, { t: 'BLOCKERS' });
  assert.deepEqual(u.stack.map(x => [x.name, x.when, x.owner, x.of]), [['Elder Gargaroth', 'blocks', 's1', undefined]]);
  assert.ok(!openBlocks(u));
  u = resolveTop(u, db, { choice: { modes: [1] } });
  assert.equal(u.life, 23);
  assert.deepEqual(down(act(u, db, { t: 'BLOCKERS' })), [], 'confirming again sets nothing off');
  assert.deepEqual(combatHits(u, db).kill, [h.b[0]]);
});

test('blocks changed after they were confirmed: only the new ones trigger', () => {
  const { s, a, b } = table(['thorn', 'watcher', 'bear'], ['proud', 'bear'], true);
  let t = act(act(s, db, block(b[0], a[0])), db, { t: 'BLOCKERS' });
  assert.deepEqual(t.stack.map(x => [x.name, x.when, x.of]).sort(), [['Proud', 'blocked', undefined], ['Thorn', 'blocks', [b[0]]], ['Watcher', 'blocks', [a[0]]]]);
  t = run(t, { t: 'STACK_POP', ids: t.stack.map(x => x.id), how: 'skipped' }, block(b[0], a[0], a[2]));
  assert.ok(t.cards[a[0]].blockSet && !t.cards[a[2]].blockSet && t.cards[b[0]].blockSet);
  t = act(t, db, { t: 'BLOCKERS' });
  assert.deepEqual(t.stack.map(x => [x.name, x.of]), [['Watcher', [a[2]]]]);
  const moved = run(t, block(b[1], a[0]));
  assert.ok(!moved.cards[a[0]].blockSet, 'on another attacker it blocks anew');
});

test('"becomes blocked by a creature": once for each; "that creature" is the other one, "it" the card itself', () => {
  const { s, a, b } = table(['thorn', 'proud'], ['bear', 'bear', 'wall']);
  const t = act(run(s, { t: 'DECLARE_ATTACK', ids: a }, block(a[0], b[0], b[1]), block(a[1], b[2])), db, { t: 'BLOCKERS' });
  const of = name => t.stack.filter(x => x.name === name).map(x => x.of);
  assert.deepEqual(of('Thorn').flat().sort(), [b[0], b[1]]);
  assert.deepEqual(of('Proud'), [undefined]);
  let u = t;
  while (u.stack.length) u = resolveTop(u, db);
  assert.deepEqual([u.cards[b[0]].eot, u.cards[b[1]].eot, u.cards[a[1]].eot].map(e => e.p), [-1, -1, 2]);
  assert.equal(u.cards[a[0]].eot, undefined);
});

test('damage to the Horde and in its blocks: hits, damaged and dies, dead tokens included', () => {
  const { s, a, b } = table(['thief', 'hurt', 'bear', 'mourn'], ['bear', 'wurm']);
  const t = run(s, { t: 'DECLARE_ATTACK', ids: a.slice(0, 3) }, block(a[1], b[0]), block(a[2], b[1]), { t: 'BLOCKERS' }), hit = strike(t, a.slice(0, 3));
  const u = reduce(t, hit), got = newTriggers(t, u, db, hit);
  assert.deepEqual(hit.kill, [a[2]]);
  assert.equal(zoneOf(u, a[2]), null, 'a token: gone');
  assert.deepEqual(got.map(x => [x.name, x.when, x.amt]).sort(), [['Hurt', 'damaged', 2], ['Mourn', 'dies', undefined], ['Thief', 'hits', 2]]);
});

test('tokens made tapped and attacking join a Survivors\' attack while it lasts', () => {
  const { s, a } = table(['bear'], []), tok = { ...make('rat', 's1'), tapped: true, attacking: true };
  assert.ok(!run(s, tok).cards[idOf(run(s, tok), 'Rat')].attacking);
  const t = run(s, { t: 'DECLARE_ATTACK', ids: a }, tok);
  assert.ok(t.cards[idOf(t, 'Rat')].attacking);
});

test('blocking creatures don\'t stack with the others', () => {
  const { s, a, b } = table(['bear'], ['bear', 'bear']), t = run(s, { t: 'DECLARE_ATTACK', ids: a }, block(a[0], b[0]));
  assert.notEqual(stackKey(db, t.cards[b[0]], null, t), stackKey(db, t.cards[b[1]], null, t));
  assert.equal(stackKey(db, t.cards[a[0]], 's1', t), null, 'nor a blocked attacker');
  assert.equal(idsOf(t, 'Bear').length, 3);
});

test('the new actions are checked', () => {
  assert.ok(validAction({ t: 'DECLARE_ATTACK', ids: [1], tap: [1] }) && validAction({ t: 'BLOCKERS' }));
  assert.ok(validAction({ t: 'SURVIVOR_ATTACK', ids: [1], damage: 1, kill: [2], counters: [[2, -1]] }));
  assert.ok(!validAction({ t: 'DECLARE_ATTACK' }) && !validAction({ t: 'DECLARE_ATTACK', ids: ['x'] }) && !validAction({ t: 'SURVIVOR_ATTACK', ids: [1], damage: 1, kill: 'x' }));
});
