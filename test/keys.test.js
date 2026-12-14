// Keyboard helpers: which focused elements swallow shortcuts, and how keys are read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardKeyWorks, closesShownCard, DOUBLE_CLICK_MS, isDoubleClick, isFlipKey, isTextEntry, keyStaysOnControl, menuItemFor, panelKeyTab, pileKeyAction, shortcutKey, worksWhileHordePlays } from '../horde/js/ui/keyrules.js';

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

test('F transforms, and R too; no other key does', () => {
  for (const k of ['f', 'F', 'r', 'R']) assert.equal(isFlipKey(shortcutKey(k)), true, k);
  for (const k of ['t', 'd', 'e', 'Enter', ' ']) assert.equal(isFlipKey(shortcutKey(k)), false, k);
});

test('M over the Horde library mills one (no menu open); not over other piles, and no other key', () => {
  assert.equal(pileKeyAction(shortcutKey('m'), 'library'), 'mill');
  assert.equal(pileKeyAction(shortcutKey('M'), 'library'), 'mill');
  assert.equal(pileKeyAction('m', 'graveyard'), null);
  assert.equal(pileKeyAction('m', null), null);
  assert.equal(pileKeyAction('t', 'library'), null);
});

test('in a menu, a letter picks the item showing it; R picks Transform (shown as F)', () => {
  const items = [{ label: 'Tap', kbd: 'T' }, 'sep', { head: 'Abilities' }, { label: 'Transform', kbd: 'F' }, { label: '−1 loyalty', kbd: '−' }];
  assert.equal(menuItemFor(items, 't'), 0);
  assert.equal(menuItemFor(items, 'f'), 3);
  assert.equal(menuItemFor(items, 'r'), 3);
  assert.equal(menuItemFor(items, '-'), 4);
  assert.equal(menuItemFor(items, 'd'), -1);
  assert.equal(menuItemFor([{ label: 'Tap', kbd: 'T' }], 'r'), -1, 'no Transform item: nothing');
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

test('a card shown full screen closes with Esc, Space or Enter, and ignores other keys (F no longer shows it)', () => {
  for (const k of ['Escape', ' ', 'Enter']) assert.equal(closesShownCard(k), true, k);
  for (const k of ['f', 'F', 't', 'd', 'Shift', 'ArrowLeft', 'z']) assert.equal(closesShownCard(k), false, k);
});

test('Space/Enter stay on a control only when it was reached with Tab, not after clicking it', () => {
  assert.equal(keyStaysOnControl(true, false), true, 'tabbed to a button');
  assert.equal(keyStaysOnControl(true, true), false, 'clicked a button: the main button gets the key');
  assert.equal(keyStaysOnControl(false, false), false, 'not a control');
  assert.equal(keyStaysOnControl(undefined, false), false, 'nothing focused');
});

test('which zones each card key acts in', () => {
  const works = (k, zone, owned = false) => cardKeyWorks(k, zone, owned);
  for (const z of ['battlefield']) assert.ok(works('t', z));
  for (const z of ['hand', 'stack', 'reveal', 'command', 'area:1']) assert.ok(!works('t', z), 't ' + z);
  for (const z of ['battlefield', 'hand']) assert.ok(works('d', z), 'd ' + z);
  for (const z of ['stack', 'reveal', 'area:1']) assert.ok(!works('d', z), 'd ' + z);
  for (const z of ['battlefield', 'hand', 'stack']) assert.ok(works('e', z), 'e ' + z);
  assert.ok(!works('e', 'reveal'), 'a revealed card waits for Continue');
  assert.ok(works('h', 'battlefield') && !works('h', 'hand'));
  for (const k of ['+', '=', '-']) assert.ok(works(k, 'battlefield') && !works(k, 'hand'), k);
  // P: any hand; a Survivor's command zone; any card in an area.
  assert.ok(works('p', 'hand') && works('p', 'hand', true));
  assert.ok(works('p', 'command', true) && works('p', 'area:1', true) && works('p', 'area:1', false));
  assert.ok(!works('p', 'command', false) && !works('p', 'battlefield', true) && !works('p', 'stack'));
  assert.ok(!works('z', 'battlefield') && !works('n', 'hand'));
});

test('during the Horde\'s turn K and L still open the side panel, and F/R still turn cards over; other board keys wait', () => {
  assert.equal(panelKeyTab('j'), 'todo');
  assert.equal(panelKeyTab('k'), 'tokens');
  assert.equal(panelKeyTab('l'), 'log');
  assert.equal(panelKeyTab('t'), null);
  for (const k of ['j', 'k', 'l', 'f', 'r']) assert.equal(worksWhileHordePlays(k), true, k);
  for (const k of ['t', 'd', 'e', 'n', 'u', 'p', 'm']) assert.equal(worksWhileHordePlays(k), false, k);
});
