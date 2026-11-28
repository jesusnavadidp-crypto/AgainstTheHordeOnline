// Keyboard helpers: which focused elements swallow shortcuts, and how keys are read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closesShownCard, DOUBLE_CLICK_MS, isDoubleClick, isTextEntry, shortcutKey } from '../horde/js/ui/keyrules.js';

test('text fields swallow shortcut letters; checkboxes, sliders and buttons do not', () => {
  for (const el of [{ tagName: 'INPUT', type: 'text' }, { tagName: 'INPUT' }, { tagName: 'input', type: 'number' },
    { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true }])
    assert.equal(isTextEntry(el), true, JSON.stringify(el));
  for (const el of [{ tagName: 'INPUT', type: 'checkbox' }, { tagName: 'INPUT', type: 'range' }, { tagName: 'BUTTON' },
    { tagName: 'DIV' }, null, {}])
    assert.equal(isTextEntry(el), false, JSON.stringify(el));
});

test('shortcut keys: case-insensitive, and the menu minus sign reads as -', () => {
  assert.equal(shortcutKey('T'), 't');
  assert.equal(shortcutKey('r'), 'r');
  assert.equal(shortcutKey('+'), '+');
  assert.equal(shortcutKey('−'), '-');
  assert.equal(shortcutKey('-'), '-');
  assert.equal(shortcutKey('Enter'), null);
  assert.equal(shortcutKey(' '), null);
  assert.equal(shortcutKey('1'), null);
});

test('F is a shortcut key (show a card full screen)', () => {
  assert.equal(shortcutKey('f'), 'f');
  assert.equal(shortcutKey('F'), 'f');
});

test('a double click: two clicks on the same card within the window, close together', () => {
  const a = { t: 1000, x: 100, y: 100, id: 7 };
  assert.equal(isDoubleClick(a, { t: 1000 + DOUBLE_CLICK_MS, x: 104, y: 98, id: 7 }), true);
  assert.equal(isDoubleClick(a, { t: 1001 + DOUBLE_CLICK_MS, x: 100, y: 100, id: 7 }), false, 'too slow');
  assert.equal(isDoubleClick(a, { t: 1100, x: 100, y: 100, id: 8 }), false, 'another card');
  assert.equal(isDoubleClick(a, { t: 1100, x: 160, y: 100, id: 7 }), false, 'too far apart');
  assert.equal(isDoubleClick(null, a), false, 'first click');
  assert.equal(isDoubleClick({ ...a, id: undefined }, { ...a, id: undefined }), false, 'not on a card');
  assert.ok(DOUBLE_CLICK_MS >= 200 && DOUBLE_CLICK_MS <= 300);
});

test('a card shown full screen closes with Esc, F, Space or Enter, and ignores other keys', () => {
  for (const k of ['Escape', 'f', 'F', ' ', 'Enter']) assert.equal(closesShownCard(k), true, k);
  for (const k of ['t', 'd', 'Shift', 'ArrowLeft', 'z']) assert.equal(closesShownCard(k), false, k);
});
