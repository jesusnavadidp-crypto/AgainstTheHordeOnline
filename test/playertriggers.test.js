// "Whenever you gain life / draw a card / sacrifice… / put a +1/+1 counter…": reading them, and which actions set them off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newTriggers, readTriggers, triggerOf } from '../horde/js/triggers.js';
import { planStep, readEffects } from '../horde/js/effects.js';
import { validAction } from '../horde/js/actions.js';
import { reduce } from '../horde/js/game.js';
import { addToRun, sameRun, startsRun } from '../horde/js/ui/todorules.js';
import { card, game, idOf, idsOf, run, skipSetup, tally } from './helpers.js';

const CRE = 'Creature — Human';
const DB = Object.fromEntries(Object.entries({
  vito: 'Whenever you gain life, target opponent loses that much life.',
  racc: 'Whenever you gain life for the first time each turn, create a 3/3 green Raccoon creature token.',
  crawler: 'Whenever you draw a card, each opponent loses 1 life.',
  homun: 'Whenever you draw your second card each turn, put a +1/+1 counter on this creature.',
  bowmaster: 'When this creature enters and whenever an opponent draws a card except the first one they draw in each of their draw steps, this creature deals 1 damage to any target.',
  korvold: 'Whenever you sacrifice a permanent, put a +1/+1 counter on this creature and draw a card.',
  abom: 'Whenever you sacrifice another creature, draw a card.',
  foodie: 'Whenever you sacrifice one or more Foods, create a 1/1 green Squirrel creature token.',
  devil: 'Whenever a player sacrifices a permanent, this creature deals 1 damage to any target.',
  artist: 'Whenever this creature or another creature dies, target player loses 1 life and you gain 1 life.',
  mage: 'Whenever a +1/+1 counter is put on this creature, you may draw a card.',
  witness: 'Whenever one or more +1/+1 counters are put on this creature, draw a card.',
  ascend: 'Whenever one or more +1/+1 counters are put on a creature you control, put that many growth counters on this enchantment.',
  bear: '',
}).map(([k, text]) => [k, { name: k, type: CRE, power: '2', toughness: '2', text }]));
DB.food = { name: 'food', type: 'Token Artifact — Food', text: '' };

const seated = () => run(skipSetup(game([card('X'), card('Y'), card('Z')])), ...['s1', 's2'].map(seat => ({ t: 'SEAT_DECK', seat, name: seat, deckName: 'D', hand: 7,
  order: Array.from({ length: 30 }, (_, i) => i), entries: Array.from({ length: 30 }, () => ({ ref: 'lib', name: 'lib', section: 'main' })) })));
const board = (...refs) => refs.reduce((s, r) => { const [ref, owner] = r.split('@'); return run(s, { t: 'CREATE', ref, name: ref, n: 1, creature: ref !== 'food', ...(owner !== 'horde' && { owner: owner || 's1' }) }); }, seated());
// [name, how many times, "that many"] for each line an action makes.
const set = (s, a) => {
  assert.ok(validAction(a), JSON.stringify(a));
  const items = newTriggers(s, reduce(s, a), DB, a);
  if (items.length) assert.ok(validAction({ t: 'STACK_PUSH', items }));
  return tally(items).map(x => [x.name, x.srcs.length, x.amt]);
};

test('the wordings on real cards', () => {
  const read = t => readTriggers(t + ', draw a card.', CRE, 'Grim').map(x => [x.when, x.by]);
  assert.deepEqual(read('Whenever you gain life'), [['gain', { who: 'you' }]]);
  assert.deepEqual(read('Whenever you gain life during your turn'), [['gain', { who: 'you', during: 'you' }]]);
  assert.deepEqual(read('Whenever an opponent draws their second card each turn'), [['draw', { who: 'opp', nth: [2] }]]);
  assert.deepEqual(read('Whenever you draw your first or second card each turn'), [['draw', { who: 'you', nth: [1, 2] }]]);
  for (const what of ['a Clue', 'another permanent', 'a nontoken permanent', 'a Blood token', 'an artifact or creature', 'a Clue or Food', 'a land', 'a black creature', 'Grim', 'this artifact or another artifact'])
    assert.deepEqual(read(`Whenever you sacrifice ${what}`).map(x => x[0]), ['sacrifice'], what);
  assert.deepEqual(read('Whenever you create or sacrifice a token').map(x => x[0]), ['tokens', 'sacrifice']);
  assert.deepEqual(read('Whenever you put one or more +1/+1 counters on a creature you control').map(x => x[0]), ['counter']);
  assert.deepEqual(read('Whenever you lose life'), [['lose', { who: 'you' }]]);
  assert.deepEqual(read('Whenever an opponent sacrifices a noncreature token').map(x => x[0]), ['sacrifice']);
  assert.deepEqual(read('Whenever one or more -1/-1 counters are put on a creature'), [['counter', { minus: true }]]);
  for (const no of ['Whenever you lose the game', 'Whenever you put a lore counter on a Saga you control'])
    assert.deepEqual(read(no), [], no);
});

test('life gained: the player who gains it, how much, the first time each turn', () => {
  const s = board('vito', 'racc', 'vito@s2');
  assert.deepEqual(set(s, { t: 'LIFE', d: 3, seat: 's1' }), [['vito', 1, 3], ['racc', 1, 3]]);
  assert.deepEqual(set(s, { t: 'LIFE', d: 3 }).length, 3, 'everyone gains');
  assert.deepEqual(set(s, { t: 'LIFE', d: -3, seat: 's1' }), []);
  const again = run(s, { t: 'LIFE', d: 1, seat: 's1' });
  assert.deepEqual(set(again, { t: 'LIFE', d: 3, seat: 's1' }), [['vito', 1, 3]]);
  assert.equal(run(again, { t: 'START_HORDE_TURN' }).seats.s1.gained, undefined, 'a new turn');
  const item = newTriggers(s, reduce(s, { t: 'LIFE', d: 3, seat: 's1' }), DB, { t: 'LIFE', d: 3, seat: 's1' })[0];
  assert.deepEqual(planStep(s, DB, item, readEffects(triggerOf(DB, item).effect, 'vito').steps[0]).actions, [{ t: 'DAMAGE_HORDE', n: 3 }]);
  assert.deepEqual(planStep(s, DB, item, readEffects('you gain 2 life.', 'vito').steps[0]).actions, [{ t: 'LIFE', d: 2, seat: 's1' }]);
});

test('a run of clicks is one gain', () => {
  const s = board('vito'), a = { t: 'LIFE', d: 1, seat: 's1' };
  let at = s, r = null;
  for (let i = 0; i < 5; i++) { const n = reduce(at, a); r = addToRun(r, { before: at, after: n, a }); at = n; }
  assert.deepEqual(newTriggers(r.before, r.after, DB, r.a).map(x => [x.srcs.length, x.amt]), [[1, 5]]);
  const back = addToRun(addToRun(null, { before: s, after: reduce(s, { ...a, d: -1 }), a: { ...a, d: -1 } }), { before: s, after: s, a });
  assert.deepEqual(newTriggers(back.before, back.after, DB, back.a), [], 'a wrong click put right');
  assert.ok(startsRun(a) && sameRun(a, { ...a, d: 5 }) && !sameRun(a, { ...a, seat: 's2' }) && !sameRun(a, null));
  assert.ok(!sameRun({ t: 'COUNTER', ids: [1], d: 1 }, { t: 'COUNTER', ids: [2], d: 1 }));
});

test('cards drawn: each one, the second each turn, not the opening hand', () => {
  const s = board('crawler', 'homun', 'bowmaster@horde');
  assert.deepEqual(set(s, { t: 'SEAT_DRAW', seat: 's1', n: 3 }), [['crawler', 3, undefined], ['homun', 1, undefined], ['bowmaster', 3, undefined]].sort((x, y) => (x[0] === 'bowmaster' ? -1 : y[0] === 'bowmaster' ? 1 : 0)));
  const one = run(s, { t: 'SEAT_DRAW', seat: 's1', n: 1 });
  assert.deepEqual(set(one, { t: 'SEAT_DRAW', seat: 's1', n: 1 }).map(x => x[0]).sort(), ['bowmaster', 'crawler', 'homun']);
  assert.deepEqual(set(run(one, { t: 'SEAT_DRAW', seat: 's1', n: 1 }), { t: 'SEAT_DRAW', seat: 's1', n: 1 }).map(x => x[0]).sort(), ['bowmaster', 'crawler']);
  assert.deepEqual(set(s, { t: 'SEAT_DRAW', seat: 's2', n: 1 }), [['bowmaster', 1, undefined]], 'another player\'s draw');
  assert.deepEqual(set(s, { t: 'SEAT_MULLIGAN', seat: 's1', order: [...s.seats.s1.zones.library, ...s.seats.s1.zones.hand], n: 7 }), []);
  // The turn's own draw.
  const combat = run(s, { t: 'START_HORDE_TURN' }, { t: 'PHASE', phase: 'main' }, { t: 'BEGIN_COMBAT', ids: [], tap: [] });
  assert.deepEqual(set(combat, { t: 'END_COMBAT', damage: 0 }).map(x => x[0]), ['crawler']);
});

test('sacrificed: only when it was, what it was, and itself too', () => {
  const s = board('korvold', 'abom', 'foodie', 'bear', 'food', 'food', 'devil@horde'), gone = ids => ({ t: 'MOVE', ids, to: 'graveyard' });
  const names = a => set(s, a).map(x => x.slice(0, 2)).sort();
  assert.deepEqual(names(gone([idOf(s, 'bear')])), [], 'destroyed');
  assert.deepEqual(names({ ...gone([idOf(s, 'bear')]), sac: true }), [['devil', 1], ['korvold', 1], ['abom', 1]].sort());
  assert.deepEqual(names({ ...gone(idsOf(s, 'food')), sac: true }), [['devil', 2], ['foodie', 1], ['korvold', 2]].sort());
  assert.deepEqual(names({ ...gone([idOf(s, 'abom')]), sac: true }), [['devil', 1], ['korvold', 1]].sort(), 'not "another"');
  assert.deepEqual(names({ ...gone([idOf(s, 'korvold')]), sac: true }), [['devil', 1], ['korvold', 1], ['abom', 1]].sort());
  assert.ok(!validAction({ t: 'MOVE', ids: [1], to: 'exile', sac: true }));
  assert.match(run(s, { ...gone([idOf(s, 'bear')]), sac: true }).log.at(-1).msg, /bear is sacrificed/);
});

test('"this creature or another creature dies" sees the others too', () => {
  const s = board('artist', 'bear');
  assert.deepEqual(set(s, { t: 'MOVE', ids: [idOf(s, 'bear')], to: 'graveyard' }), [['artist', 1, 1]].map(x => [x[0], x[1], undefined]));
  assert.deepEqual(set(s, { t: 'MOVE', ids: [idOf(s, 'artist')], to: 'graveyard' }).map(x => x[0]), ['artist']);
});

test('+1/+1 counters: each, one or more, on yours; taking them off is nothing', () => {
  const s = board('mage', 'witness', 'ascend', 'bear'), on = (name, d, kind) => ({ t: 'COUNTER', ids: [idOf(s, name)], d, ...(kind && { kind }) });
  assert.deepEqual(set(s, on('mage', 3)), [['mage', 3, 3], ['ascend', 1, 3]]);
  assert.deepEqual(set(s, on('witness', 3)), [['witness', 1, 3], ['ascend', 1, 3]]);
  assert.deepEqual(set(s, on('bear', 2)), [['ascend', 1, 2]]);
  assert.deepEqual(set(s, on('bear', -1)), []);
  assert.deepEqual(set(s, on('bear', 1, 'generic')), []);
  const less = run(s, on('bear', -1));
  assert.deepEqual(set(less, on('bear', 1)), [], 'a -1/-1 counter taken off');
});
