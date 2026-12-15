// Resolving an effect step by step (effects/resolve.js), the numbers it counts (effects/amounts.js), and cascade as a trigger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextStep, planLine, planStep, readEffects } from '../horde/js/effects.js';
import { count } from '../horde/js/effects/amounts.js';
import { newTriggers, readTriggers, triggerOf } from '../horde/js/triggers.js';
import { reduce } from '../horde/js/game.js';
import { validAction } from '../horde/js/actions.js';
import { topOf } from '../horde/js/stack.js';
import { card, game, idsOf, run } from './helpers.js';

const cre = (name, power, cmc, text = '', type = 'Creature — Beast') => ({ name, type, power: String(power), toughness: String(power + 1), cmc, text });
const DB = { big: cre('Big', 5, 6), small: cre('Small', 1, 2), foe: cre('Foe', 9, 7), zombie: cre('Zombie', 2, 0, '', 'Token Creature — Zombie'),
  apex: cre('Apex', 10, 10, 'Cascade, cascade, cascade, cascade'), elf: cre('Elf', 3, 4, 'Haste\nCascade'),
  burst: { name: 'Burst', type: 'Instant', cmc: 3, text: 'Cascade\nDraw a card.' } };
const make = (ref, owner = 's1', n = 1) => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: true, ...(owner && { owner }) });
const deck = [...Array(12)].map(() => ({ ref: 'small', name: 'Small', section: 'main', creature: true }));
const start = (...as) => run(game([card('X')]), { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', entries: deck, order: deck.map((_, i) => i), hand: 0 }, ...as);
const item = { ref: 'big', name: 'Big', when: 'enters', i: 0, owner: 's1', srcs: [1] };
const steps = t => readEffects(t, 'Test').steps;

// Resolves `text` on the stack. Returns what happened, in order, and the state after. `during`: what a dialog does to the state.
const did = a => a.t + (a.n ?? a.d ?? '');
function play(s, text, { it = item, during = x => x, stop = Infinity } = {}) {
  const log = [];
  s = run(s, { t: 'STACK_PUSH', items: [{ ...it, text }] });
  for (const { id } = topOf(s); topOf(s)?.id === id && log.length < stop;) {
    const next = nextStep(topOf(s), planLine(s, DB, topOf(s)));
    if (next.ask) { log.push(`${next.ask.key} ${next.ask.n} (${next.ask.at}/${next.ask.of})`); s = during(s, next.ask.at); }
    const a = next.action || next.done([]);
    assert.ok(validAction(a), JSON.stringify(a));
    log.push(...(a.acts || []).map(did));
    s = reduce(s, a);
  }
  return { did: log, s };
}

test('in order: a dialog is waited for before the next step', () => {
  assert.deepEqual((play(start(), 'scry 2, then draw two cards.')).did, ['scry 2 (1/1)', 'SEAT_DRAW2']);
  assert.deepEqual((play(start(), 'discover 4, then discover 3.')).did, ['discover 4 (1/1)', 'discover 3 (1/1)']);
});

test('X is worked out once, then four cascades with it, whatever the first ones bring', () => {
  const text = 'cascade X four times, where X is the highest power among creatures you control.';
  assert.deepEqual(steps(text), [{ do: 'ability', key: 'cascade', n: { x: 'the highest power among creatures you control' }, repeat: 4 }]);
  const { did } = play(start(make('big'), make('small'), make('foe', null)), text, { during: s => reduce(s, make('foe')) });
  assert.deepEqual(did, [1, 2, 3, 4].map(k => `cascade 5 (${k}/4)`));
  assert.equal(planStep(start(make('big')), DB, item, steps(text)[0]).label, 'Cascade from mana value 5, 4 times');
});

test('one X for every step of its sentence; a new sentence counts again', () => {
  const where = 'where X is the greatest power among creatures you control';
  const s = start(make('big')), bigger = x => reduce(x, make('foe'));
  assert.deepEqual((play(s, `scry X, then draw X cards, ${where}.`, { during: bigger })).did, ['scry 5 (1/1)', 'SEAT_DRAW5']);
  assert.deepEqual((play(s, 'scry 1. Draw cards equal to the greatest power among creatures you control.', { during: bigger })).did, ['scry 1 (1/1)', 'SEAT_DRAW9']);
});

test('halfway, the state says how far it got: the rest can go on from there', () => {
  const r = play(start(), 'scry 1, then draw a card.', { stop: 1 });
  assert.deepEqual([r.did, topOf(r.s).at], [['scry 1 (1/1)'], 1]);
  const next = nextStep(topOf(r.s), planLine(r.s, DB, topOf(r.s)));
  assert.deepEqual(next.action.acts, [{ t: 'SEAT_DRAW', seat: 's1', n: 1 }]);
  assert.equal(planStep(start(), DB, item, steps('scry X, where X is the number of Zombies you control.')[0]).ask, undefined, 'scry 0: nothing');
});

test('what can be counted', () => {
  const s = start(make('big'), make('small'), make('foe', null)), n = w => count(s, DB, item, w);
  assert.deepEqual(['the greatest power among creatures you control', 'the highest power among creatures on the battlefield', 'the greatest power among creatures your opponents control'].map(n), [5, 9, 9]);
  assert.deepEqual(['the greatest toughness among creatures you control', 'the greatest mana value among permanents you control', 'the least power among creatures you control', 'the total power of creatures you control'].map(n), [6, 6, 1, 6]);
  assert.deepEqual(['~\'s mana value', 'twice ~\'s mana value', 'half the number of creatures you control, rounded up', 'the number of creatures you control'].map(n), [6, 12, 1, 2]);
  assert.equal(n('the number of sides of a die'), null);
  // Dark Confidant: "its" is the revealed card, which the table doesn't know. Still a loss, with the number to set.
  const p = planStep(s, DB, item, steps('You lose life equal to its mana value.')[0]);
  assert.deepEqual([p.label, p.guess], ['Ann loses 1 life', true]);
});

test('cascade triggers when the card is cast: once for each time it is printed', () => {
  const read = k => readTriggers(DB[k].text, DB[k].type, DB[k].name).map(t => [t.when, t.effect]);
  assert.deepEqual(read('apex'), Array(4).fill(['cast', 'cascade']));
  assert.deepEqual(read('elf'), [['cast', 'cascade']]);
  assert.deepEqual(read('burst'), [['spell', 'Draw a card.'], ['cast', 'cascade']]);
  assert.deepEqual(readTriggers('Whenever you cast a spell with cascade, draw a card.', 'Creature', 'X').filter(t => t.effect === 'cascade'), []);
  assert.deepEqual(steps('cascade four times'), [{ do: 'ability', key: 'cascade', n: { x: '~\'s mana value' }, repeat: 4 }]);
  // Played from hand; and one found by a cascade was cast too.
  const s = run(start(), { t: 'SEAT_DECK', seat: 's1', name: 'Ann', deckName: 'D', hand: 1, order: [0, 1, 2], entries: ['apex', 'elf', 'small'].map(ref => ({ ref, name: DB[ref].name, section: 'main', creature: true })) });
  const a = { t: 'MOVE', ids: [...s.seats.s1.zones.hand], to: 'battlefield' }, lines = newTriggers(s, reduce(s, a), DB, a);
  const [line] = lines, p = planStep(reduce(s, a), DB, line, steps(triggerOf(DB, line).effect)[0]);
  assert.deepEqual([lines.map(x => x.name), p.ask], [Array(4).fill('Apex'), { key: 'cascade', n: 10, runs: 1 }]);
  const elf = idsOf(s, 'Elf', s.seats.s1.zones.library), dig = title => ({ t: 'DIG', seat: 's1', title, open: true, piles: [{ ids: elf, to: 'battlefield' }] });
  const cast = title => newTriggers(s, reduce(s, dig(title)), DB, dig(title)).map(x => x.name);
  assert.deepEqual([cast('Cascade (1 of 4)'), cast('Reveal until: creature')], [['Elf'], []]);
});
