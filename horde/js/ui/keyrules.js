// Small pure helpers for the keyboard handler (no DOM at load, so tests can import them).
import { isArea } from '../game.js';

// Fields that take typed text: while one has focus, letters are typing, not shortcuts.
// Checkboxes, radios, sliders and buttons don't take letters, so shortcuts still work after clicking one.
const NOT_TEXT = new Set(['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image']);
export function isTextEntry(el) {
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return tag === 'INPUT' && !NOT_TEXT.has(String(el.type || 'text').toLowerCase());
}

// The key as the shortcut table spells it: lower case, and the typographic minus shown in menus as '-'.
export function shortcutKey(key) {
  if (typeof key !== 'string' || [...key].length !== 1) return null;
  const k = key.toLowerCase();
  if (k === '−' || k === '_') return '-';
  return /^[a-z+=-]$/.test(k) ? k : null;
}

// Clicks on a card wait this long for a second click before acting (a double click shows the card full screen).
export const DOUBLE_CLICK_MS = 250;
// Two clicks make a double click when they land on the same card, close together in time and place.
export function isDoubleClick(a, b, ms = DOUBLE_CLICK_MS) {
  if (!a || !b || a.id == null || a.id !== b.id) return false;
  const dt = b.t - a.t;
  return dt >= 0 && dt <= ms && Math.hypot(b.x - a.x, b.y - a.y) <= 16;
}

// Space/Enter press the main button, except on a control reached with the keyboard (Tab), which keeps
// them. A control focused by a click doesn't: Chrome counts it as :focus-visible once any key is pressed,
// so how the focus arrived is tracked instead.
export function keyStaysOnControl(isControl, focusedByPointer) {
  return !!isControl && !focusedByPointer;
}

// The zones where a key acts on the card under the mouse (zones as zoneOf names them). `owned`: a
// Survivor's card. Piles (graveyard, exile, library) are not cards on the table, so their keys only
// reach cards drawn there (the Horde's exile has none); A, B and F have their own checks.
const KEY_ZONES = {
  t: ['battlefield'],
  c: ['hand'],
  s: ['battlefield'],
  d: ['battlefield', 'hand'],
  e: ['battlefield', 'hand', 'graveyard', 'stack'],
  h: ['battlefield', 'graveyard', 'exile'],
  '+': ['battlefield', 'exile'], '=': ['battlefield', 'exile'], '-': ['battlefield', 'exile'],
};
export function cardKeyWorks(k, zone, owned) {
  // Play: from a hand, your command zone, or any area.
  if (k === 'p') return zone === 'hand' || isArea(zone) || (!!owned && zone === 'command');
  return !!KEY_ZONES[k]?.includes(zone);
}

// Keys over a pile rather than a card (piles are hovered by their id: 'library' is the Horde's library).
// M mills one card off the Horde's library, as the library menu's Mill does.
export function pileKeyAction(k, pile) {
  return k === 'm' && pile === 'library' ? 'mill' : null;
}

// Turn a card over: F, and R as a second key (a double-faced card transforms, any other turns face down or up).
export const isFlipKey = k => k === 'f' || k === 'r';

// Keys that still work while the Horde plays its turn (the board's other keys wait): F/R turn a revealed card
// over, J, K and L open the side panel's Stack, Tokens and Game log, also over the big reveal (Space/Enter still continue).
const WHILE_BUSY = new Set(['f', 'r', 'j', 'k', 'l']);
export const worksWhileHordePlays = k => WHILE_BUSY.has(k);
// The side panel tab a key opens: J the stack, K tokens, L the game log.
export const panelKeyTab = k => ({ j: 'todo', k: 'tokens', l: 'log' })[k] || null;

// While a card is shown full screen (double click), these keys close it; any other key does nothing.
export function closesShownCard(key) {
  return key === 'Escape' || key === ' ' || key === 'Enter';
}

// Which menu item a letter picks: the item showing that letter (R picks the item showing F, Transform).
export function menuItemFor(items, k) {
  const want = k === 'r' ? 'f' : k;
  return items.findIndex(it => it && it !== 'sep' && it.kbd && shortcutKey(it.kbd) === want);
}
