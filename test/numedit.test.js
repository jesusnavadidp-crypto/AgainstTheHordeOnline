// Typed numbers: what counts as a valid value.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWhole } from '../horde/js/ui/numedit.js';
import { validAction } from '../horde/js/actions.js';

test('a typed number: whole, in range, else ignored', () => {
  assert.equal(parseWhole('35'), 35);
  assert.equal(parseWhole(' 7 '), 7);
  assert.equal(parseWhole('+3'), 3);
  assert.equal(parseWhole('−2'), -2);
  assert.equal(parseWhole('150%', 10, 500), 150);
  for (const bad of ['', 'abc', '3.5', '1e3', '12a', '--1', null]) assert.equal(parseWhole(bad), null, String(bad));
  assert.equal(parseWhole('0', 1, 999), null);
  assert.equal(parseWhole('1000', 1, 999), null);
});

test('a typed life total goes out as a difference the server accepts', () => {
  for (const t of ['LIFE', 'POISON', 'HORDE_LIFE', 'ANTHEM']) assert.ok(validAction({ t, d: 9999 - -999 }), t);
  assert.ok(validAction({ t: 'CMD_DEATH', id: 4, d: -10 }));
  assert.ok(!validAction({ t: 'CMD_DEATH', id: 4, d: 11 }));
});
