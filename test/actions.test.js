// The shared action list (horde/js/actions.js) must match the reducer, and its checks must
// let real actions through and stop malformed ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ACTIONS, SEAT_ACTIONS, validAction } from '../horde/js/actions.js';

const reducerSource = fs.readFileSync(new URL('../horde/js/game.js', import.meta.url), 'utf8');
const handled = new Set([...reducerSource.matchAll(/case '([A-Z_]+)'/g)].map(m => m[1]));

test('every action the reducer handles is listed, and every listed action is handled', () => {
  assert.deepEqual([...handled].filter(t => !ACTIONS.has(t)), [], 'handled in game.js but missing from actions.js');
  assert.deepEqual([...ACTIONS].filter(t => !handled.has(t)), [], 'listed in actions.js but not handled in game.js');
});

test('seat actions are real actions and all name a seat', () => {
  for (const t of SEAT_ACTIONS) assert.ok(ACTIONS.has(t), t);
});

test('actions the app sends are accepted', () => {
  const ok = [
    { t: 'MOVE', ids: [1, 2], to: 'graveyard' },
    { t: 'MOVE', ids: [3], to: 'library', pos: 'bottom' },
    { t: 'TAP', ids: [1], v: true },
    { t: 'BLOCK', ids: [4], v: true, by: 9 },
    { t: 'BLOCK', ids: [4], v: true, by: 9, also: [10, 11] },
    { t: 'CLONE', id: 3, n: 2, owner: 'a1b2-c3', dfc: true },
    { t: 'COPY', id: 3, of: 5, dfc: false },
    { t: 'COPY', id: 3, of: null },
    { t: 'KW', ids: [1], kw: 'menace', on: true },
    { t: 'END_COMBAT', damage: 5, poison: 0, kill: [1], counters: [[2, -1]] },
    { t: 'END_SURVIVOR_TURN', setupLeft: 3 },
    { t: 'CREATE', ref: 'abc', name: 'Zombie', n: 3, creature: true, owner: 'a1b2-c3' },
    { t: 'SEAT_DECK', seat: 'local', entries: [{ ref: 'x', name: 'Forest', section: 'main' }], order: [0], deckName: 'Elves', freeMull: true },
    { t: 'COUNTER', ids: [1], d: 1, kind: 'loyalty' },
    { t: 'ATTACH', id: 1, host: null },
    { t: 'LANE', ids: [1], lane: null },
    { t: 'TAKE', ids: [1], seat: 'local', to: 'stolen' },
    { t: 'SET_OPT', k: 'tokensPersist', v: true },
    { t: 'CMD_DEATH', id: 7, d: -1 },
    { t: 'ORDER', ids: [1], target: 2, after: true },
    { t: 'BEGIN_COMBAT', ids: [1, 2], tap: [1] },
    { t: 'ATTACK', ids: [3], v: true, tap: [3] },
    { t: 'KW', ids: [1, 2], kw: 'vigilance', on: true },
    { t: 'KW', ids: [1], kw: 'defender', on: null },
    { t: 'REVEAL_OK', n: 2 },
    { t: 'SIDE_KW', kw: 'vigilance', v: false },
    { t: 'SIDE_KW', kw: 'vigilance', v: null },
    { t: 'SIDE_KW', seat: 'a1b2-c3', kw: 'defender', v: true },
    { t: 'FLIP', ids: [1] },
    { t: 'FLIP', ids: [1], dfc: true },
    { t: 'SEAT_TOP', seat: 'a1b2-c3', on: true },
    { t: 'SEAT_TOP', seat: 'local', on: false },
    { t: 'SBA', ids: [4, 5] },
    { t: 'DIG', title: 'Cascade', open: true, piles: [{ ids: [12], to: 'battlefield' }, { ids: [9, 10], to: 'library', pos: 'bottom' }] },
    { t: 'DIG', seat: 'local', piles: [{ ids: [1], to: 'hand' }] },
  ];
  for (const a of ok) assert.ok(validAction(a), JSON.stringify(a));
});

test('malformed actions are rejected', () => {
  const bad = [
    null, 'MOVE', [], {},
    { t: 'HACK' },
    { t: 'MOVE', to: 'graveyard' },                                   // no ids
    { t: 'MOVE', ids: ['1'], to: 'graveyard' },                       // ids must be numbers
    { t: 'LIFE', d: Infinity },
    { t: 'MILL', n: 10000 },
    { t: 'SEAT', seat: '__proto__', name: 'x' },
    { t: 'SEAT', seat: 'has spaces', name: 'x' },
    { t: 'END_COMBAT', damage: -3 },
    { t: 'SET_OPT', k: 'life', v: true },
    { t: 'LANE', ids: [1], lane: 'sky' },
    { t: 'CMD_DEATH', id: 1, d: 50 },
    { t: 'NOTE', msg: 'x'.repeat(501) },
    { t: 'SEAT_DECK', seat: 's', entries: [{ name: 'no ref' }] },
    { t: 'BEGIN_COMBAT', ids: [1], tap: 'all' },
    { t: 'ATTACK', ids: [1], v: true, tap: [-1] },
    { t: 'KW', ids: [1], kw: 'banding', on: true },
    { t: 'BLOCK', ids: [4], v: true, also: [10] },                       // also needs by
    { t: 'BLOCK', ids: [4], v: true, by: 9, also: 'x' },
    { t: 'BLOCK', ids: [4], v: true, by: 9, also: [-1] },
    { t: 'CLONE', id: 3, n: 0 },
    { t: 'CLONE', id: 3, n: 101 },
    { t: 'CLONE', n: 1 },
    { t: 'COPY', id: 3 },                                                  // of missing
    { t: 'COPY', id: 3, of: 'x' },
    { t: 'KW', ids: [1], kw: 'vigilance', on: 'yes' },
    { t: 'KW', kw: 'vigilance', on: true },                            // no ids
    { t: 'SBA' },                                                      // no ids
    { t: 'SBA', ids: 'all' },
    { t: 'SIDE_KW', v: true },                                         // no kw
    { t: 'SIDE_KW', kw: 'vigilance', v: 1 },
    { t: 'SIDE_KW', kw: 'vigilance', v: 'auto' },
    { t: 'SIDE_KW', kw: 'vigilance' },                                 // no setting
    { t: 'SIDE_KW', kw: 'vigilance', on: true },                       // an old build's switch
    { t: 'SIDE_KW', kw: 'banding', v: true },
    { t: 'SIDE_KW', kw: 'toString', v: true },
    { t: 'SIDE_KW', kw: null, v: true },
    { t: 'TAP', ids: [1], v: null },                                   // null only means Auto for SIDE_KW
    { t: 'AUTO_KW', on: true },                                        // the old name
    { t: 'REVEAL_OK' },
    { t: 'REVEAL_OK', n: 0 },
    { t: 'REVEAL_OK', n: 1.5 },
    { t: 'SIDE_KW', seat: '__proto__', kw: 'vigilance', v: true },
    { t: 'FLIP', ids: [1], dfc: 'yes' },
    { t: 'SEAT_TOP', seat: 'local', on: 1 },                           // strictly a boolean
    { t: 'SEAT_TOP', seat: 'local' },
    { t: 'SEAT_TOP', seat: 'local', on: 'true' },
    { t: 'DIG' },                                                      // no piles
    { t: 'DIG', piles: [{ ids: [1], to: 'library' }] },               // library needs a pos
    { t: 'DIG', piles: [{ ids: [1], to: 'hand', pos: 'top' }] },
    { t: 'DIG', piles: [{ ids: [1], to: 'toString' }] },
  ];
  for (const a of bad) assert.ok(!validAction(a), JSON.stringify(a));
});
