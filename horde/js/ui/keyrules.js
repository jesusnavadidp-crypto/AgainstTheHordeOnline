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
