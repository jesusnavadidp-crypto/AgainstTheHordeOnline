// Small pure helpers for the keyboard handler (no DOM at load, so tests can import them).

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

// While a card is shown full screen, these keys close it (F toggles it); any other key does nothing.
export function closesShownCard(key) {
  return key === 'Escape' || key === ' ' || key === 'Enter' || shortcutKey(key) === 'f';
}
