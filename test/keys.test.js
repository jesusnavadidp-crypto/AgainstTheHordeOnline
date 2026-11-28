// Keyboard helpers: which focused elements swallow shortcuts, and how keys are read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTextEntry, shortcutKey } from '../horde/js/ui/keyrules.js';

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
