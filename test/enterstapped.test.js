// "Creatures your opponents control enter tapped" (cardtext.js entersTappedRules, rules.js entersTapped).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entersTappedRules } from '../horde/js/cardtext.js';
import { entersTapped, hordeAttackers } from '../horde/js/rules.js';
import { card, castTop, game, run, skipSetup } from './helpers.js';

const db = {
  sunwing: { type: 'Creature — Dinosaur', power: '2', toughness: '3', text: 'Flying\nCreatures your opponents control enter tapped.' },
  thalia: { type: 'Legendary Creature — Human', power: '3', toughness: '2', text: 'First strike\nCreatures and nonbasic lands your opponents control enter tapped.' },
  raptor: { type: 'Creature — Dinosaur', power: '3', toughness: '3', text: 'Haste' }, rock: { type: 'Artifact', text: '' },
  forest: { type: 'Basic Land — Forest', text: '' }, tower: { type: 'Land', text: '' },
};

test('reading what enters tapped', () => {
  const r = t => entersTappedRules(t).map(x => [x.who, x.word, x.type].filter(Boolean).join(' '));
  assert.deepEqual(r(db.sunwing.text), ['opp creature']);
  assert.deepEqual(r(db.thalia.text), ['opp creature', 'opp nonbasic land']);
  assert.deepEqual(r('Artifacts, creatures, and lands your opponents control enter tapped.'), ['opp artifact', 'opp creature', 'opp land']);
  assert.deepEqual(r('Venom Blast — Artifacts and creatures your opponents control enter the battlefield tapped.'), ['opp artifact', 'opp creature']);
  assert.deepEqual(r('Non-Phyrexian creatures enter tapped.'), ['all non-phyrexian creature']);
  for (const no of ['This land enters tapped.', 'Permanents enter tapped this turn.', 'As long as Archelos is tapped, other permanents enter tapped.', 'The tokens enter tapped and attacking.'])
    assert.deepEqual(r(no), [], no);
});

test('the Horde\'s creatures enter tapped, haste or not, and don\'t attack that turn', () => {
  const make = (ref, owner) => ({ t: 'CREATE', ref, name: ref, n: 1, creature: !['rock', 'forest', 'tower'].includes(ref), ...(owner && { owner }) });
  const start = run(skipSetup(game([card('raptor', { creature: true }), card('raptor', { creature: true })])), { t: 'SEAT', seat: 's1', name: 'Ann' }, { t: 'SEAT', seat: 's2', name: 'Ben' }, make('raptor'));
  const s = run(start, make('sunwing', 's1'), { t: 'START_HORDE_TURN' }), old = s.zones.battlefield[0];
  assert.equal(entersTapped(start, run(start, make('sunwing', 's1')), db).size, 0, 'those already there stay as they are');
  const cast = castTop(s, 2), got = entersTapped(s, cast, db), fresh = cast.zones.battlefield.filter(id => id !== old);
  assert.deepEqual([...got], [['sunwing', fresh]]);
  assert.deepEqual(hordeAttackers(run(cast, { t: 'TAP', ids: fresh, v: true }), db), [old]);
  assert.equal(entersTapped(s, run(s, make('raptor')), db).get('sunwing').length, 1, 'tokens too');
  assert.equal(entersTapped(s, run(s, make('rock')), db).size, 0);
  assert.equal(entersTapped(s, run(s, make('raptor', 's2')), db).size, 0, 'another Survivor isn\'t an opponent');
  assert.equal(entersTapped(s, run(s, { t: 'TAKE', ids: [old], seat: 's1', to: 'battlefield' }), db).size, 0, 'a change of control isn\'t entering');
  const horde = run(start, make('thalia'));                                                            // the Horde's: the Survivors' cards
  const n = ref => entersTapped(horde, run(horde, make(ref, 's1')), db).size;
  assert.deepEqual([n('raptor'), n('tower'), n('forest'), n('rock')], [1, 1, 0, 0]);
});
