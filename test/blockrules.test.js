// Choosing blockers by clicking creatures (horde/js/ui/blockrules.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockText, canPick, pickFrom, toggleBlock } from '../horde/js/ui/blockrules.js';

const bear = (id, extra = {}) => ({ id, name: 'Bear', owner: 'me', creature: true, ...extra });

test('who can be picked: your untapped free creatures, and the ones already on this attacker', () => {
  assert.equal(canPick(bear(1), 9, 'me'), true);
  assert.equal(canPick(bear(1, { tapped: true }), 9, 'me'), false);
  assert.equal(canPick(bear(1, { tapped: true, blocking: 9 }), 9, 'me'), true);      // to take it off
  assert.equal(canPick(bear(1, { blocking: 8 }), 9, 'me'), false);
  assert.equal(canPick(bear(1, { owner: 'you' }), 9, 'me'), false);
  assert.equal(canPick(bear(1, { creature: false }), 9, 'me'), false);
});

test('a click on a pile takes back its blocker, else adds the first free card', () => {
  assert.equal(pickFrom([bear(1), bear(2, { blocking: 9 })], 9, 'me'), 2);
  assert.equal(pickFrom([bear(1, { tapped: true }), bear(2)], 9, 'me'), 2);
  assert.equal(pickFrom([bear(1, { tapped: true })], 9, 'me'), undefined);
});

test('each click adds a blocker or takes it away, keeping the others', () => {
  assert.deepEqual(toggleBlock({ id: 9 }, 1), { t: 'BLOCK', ids: [9], v: true, by: 1 });
  assert.deepEqual(toggleBlock({ id: 9, blockedBy: 1 }, 2), { t: 'BLOCK', ids: [9], v: true, by: 1, also: [2] });
  assert.deepEqual(toggleBlock({ id: 9, blockedBy: 1, blockedAlso: [2] }, 1), { t: 'BLOCK', ids: [9], v: true, by: 2 });
  assert.deepEqual(toggleBlock({ id: 9, blockedBy: 1 }, 1), { t: 'BLOCK', ids: [9], v: false });
});

test('the bar counts the blockers and asks for two against menace', () => {
  const a = { id: 9, name: 'Brute' };
  assert.equal(blockText(a), 'Choose who blocks Brute');
  assert.equal(blockText({ ...a, blockedBy: 1, blockedAlso: [2] }, true), 'Brute: 2 blockers');
  assert.match(blockText({ ...a, blockedBy: 1 }, true), /one more/);
});
