// Replacement effects (replace.js): "those tokens plus…", "twice that many". They change what is made, once, and never use the stack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceTokens } from '../horde/js/replace.js';
import { readTriggers } from '../horde/js/triggers.js';
import { validAction } from '../horde/js/actions.js';
import { card, game, idOf, idsOf, run, skipSetup } from './helpers.js';
import { act } from './table.js';

const cre = (name, text, more = {}) => ({ name, type: 'Creature — Human', power: '2', toughness: '2', text, ...more });
const tok = (name, more = {}) => ({ name, type: `Token Artifact — ${name}`, text: '', ...more });
const DB = {
  chatter: cre('Chatterfang, Squirrel General', "If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.", { parts: ['squirrel'] }),
  lives: { name: 'Parallel Lives', type: 'Enchantment', text: 'If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.' },
  taq: cre('Taq', 'If one or more creature tokens would be created under your control, three times that many of those tokens are created instead.'),
  xorn: cre('Xorn', 'If you would create one or more Treasure tokens, instead create those tokens plus an additional Treasure token.', { parts: ['treasure'] }),
  maker: cre('Maker', 'If you would create a Clue, Food, or Treasure token, instead create one of each.', { parts: ['clue', 'food', 'treasure'] }),
  perhaps: cre('Perhaps', 'If you would create one or more Treasure tokens, you may instead create those tokens plus an additional Treasure token.', { parts: ['treasure'] }),
  arti: cre('Arti', 'Whenever one or more artifacts you control enter, draw a card.'), guard: cre('Guard', 'Whenever another creature enters, you gain 1 life.'),
  faerie: { name: 'Faerie', type: 'Token Creature — Faerie', power: '1', toughness: '1', text: 'Flying' },
  squirrel: { name: 'Squirrel', type: 'Token Creature — Squirrel', power: '1', toughness: '1', colors: ['G'], text: '' },
  treasure: tok('Treasure'), food: tok('Food'), clue: tok('Clue'), bear: cre('Bear', ''),
};
const make = (ref, n = 1, owner = 's1') => ({ t: 'CREATE', ref, name: DB[ref].name, n, creature: /Creature/.test(DB[ref].type), ...(owner && { owner }) });
const board = (...refs) => run(skipSetup(game([card('X')])), { t: 'SEAT', seat: 's1', name: 'Ann' }, ...refs.map(r => make(r)));
// What is made, by name.
function made(s, a) {
  const r = replaceTokens(s, DB, a);
  assert.ok(validAction(r.a), JSON.stringify(r.a));
  assert.deepEqual(replaceTokens(s, DB, r.a).a, r.a, 'once for an event (614.5)');
  const t = run(s, r.a), had = n => idsOf(s, n).length;
  return Object.fromEntries(['Faerie', 'Squirrel', 'Treasure', 'Food', 'Clue', 'Bear'].map(n => [n, idsOf(t, n).length - had(n)]).filter(x => x[1]));
}

test('"those tokens plus": that many, or one more however many', () => {
  assert.deepEqual(made(board('chatter'), make('faerie', 5)), { Faerie: 5, Squirrel: 5 });
  assert.deepEqual(made(board('xorn'), make('treasure', 3)), { Treasure: 4 });
  assert.deepEqual(made(board('xorn', 'xorn'), make('treasure')), { Treasure: 3 });
  assert.deepEqual(made(board('xorn'), make('food')), { Food: 1 });
});

test('twice and three times as many, for each other and for the ones added', () => {
  assert.deepEqual(made(board('lives'), make('faerie', 3)), { Faerie: 6 });
  assert.deepEqual(made(board('lives', 'lives'), make('faerie')), { Faerie: 4 });
  assert.deepEqual(made(board('chatter', 'lives'), make('faerie', 2)), { Faerie: 4, Squirrel: 4 });
  assert.deepEqual(made(board('taq'), make('faerie', 2)), { Faerie: 6 });
  assert.deepEqual(made(board('taq'), make('food')), { Food: 1 });
  const s = board('lives', 'bear');
  assert.deepEqual(made(s, { t: 'CLONE', id: idOf(s, 'Bear'), n: 1, owner: 's1' }), { Bear: 2 }, 'copies too');
});

test('one of each', () => assert.deepEqual(made(board('maker'), make('food', 2)), { Food: 2, Treasure: 2, Clue: 2 }));

test('only its own side\'s tokens, and not when it is switched off', () => {
  const s = board('chatter', 'lives');
  assert.deepEqual(made(s, make('faerie', 1, null)), { Faerie: 1 });
  assert.deepEqual(made(run(s, { t: 'SET_OPT', k: 'replace', v: false }), make('faerie')), { Faerie: 1 });
});

test('the log says why', () => {
  const s = board('chatter', 'lives');
  assert.equal(run(s, replaceTokens(s, DB, make('faerie')).a).log.at(-1).msg, 'Created 2× Faerie and 2× Squirrel for Ann (Parallel Lives, Chatterfang, Squirrel General).');
});

test('it is one event: "one or more" sees it once, "another creature" each', () => {
  const s = board('xorn', 'maker', 'arti'), t = act(s, DB, replaceTokens(s, DB, make('treasure')).a);
  assert.deepEqual(t.stack.map(x => [x.name, x.amt]), [['Arti', 4]]);
  const g = board('chatter', 'guard');
  assert.deepEqual(act(g, DB, replaceTokens(g, DB, make('faerie', 2)).a).stack.map(x => x.name), Array(4).fill('Guard'));
});

test('a token\'s card data not loaded yet is asked for, and then found', () => {
  const { squirrel, ...db } = DB, s = board('chatter'), r = replaceTokens(s, db, make('faerie'));
  assert.deepEqual(r.missing.map(x => [x.ref, x.step.name]), [['chatter', 'Squirrel']]);
  assert.ok(squirrel && replaceTokens(s, DB, make('faerie')).missing.length === 0);
  assert.equal(r.a.plus, undefined);
});

test('"you may": not by itself, it goes on the stack for the player', () => {
  const s = board('perhaps');
  assert.deepEqual(made(s, make('treasure')), { Treasure: 1 });
  assert.deepEqual(act(s, DB, make('treasure')).stack.map(x => x.name), ['Perhaps']);
  assert.deepEqual(readTriggers(DB.xorn.text, DB.xorn.type, 'Xorn'), [], 'the others are not triggers');
});
