// Typing a number instead of clicking +/− many times: click the number, type, then Enter
// (or click away) applies it and Esc cancels. Input that isn't a whole number in range is ignored.
// Names (an area's) are edited the same way (editText).

/** A whole number from what was typed, or null if it isn't one or is out of [min, max]. */
export function parseWhole(text, min = -Infinity, max = Infinity) {
  const t = String(text ?? '').trim().replace(/^[−–]/, '-').replace(/%$/, '').trim();
  if (!/^[+-]?\d{1,7}$/.test(t)) return null;
  const v = parseInt(t, 10);
  return v >= min && v <= max ? v : null;
}

let open = null;        // the field being edited: { input, done }

/** Show a small input over `el`, starting at get(); set(value) is called with a valid new value. */
export function editNumber(el, { get, set, min, max }) {
  const start = get();
  if (start == null) return;
  floatField(el, String(start), { numeric: true, width: r => Math.max(r.width + 18, 54) }, text => {
    const v = parseWhole(text, min, max);
    if (v === null) return false;
    if (v !== start) set(v);
  });
}

/** The same for a short text (a name): `clean` tidies what was typed (empty: keep the old text). */
export function editText(el, { get, set, max = 40, clean = t => t.trim() }) {
  const start = get();
  if (start == null) return;
  floatField(el, start, { maxLength: max, width: r => Math.max(r.width + 40, 150), align: 'left' }, text => {
    const v = clean(text);
    if (v && v !== start) set(v);
  });
}

// An input floating over `el`. Enter (or clicking away) calls apply(text), Esc cancels; apply returning
// false means the text was refused (the element shakes).
function floatField(el, start, { numeric, maxLength, width, align }, apply) {
  open?.done(false);
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const input = document.createElement('input');
  input.className = 'num-input' + (numeric ? '' : ' text-input');
  if (numeric) input.inputMode = 'numeric';
  if (maxLength) input.maxLength = maxLength;
  input.autocomplete = 'off';
  input.value = start;
  const w = Math.min(width(r), innerWidth - 16);
  const left = align === 'left' ? r.left - 6 : r.left + r.width / 2 - w / 2;
  Object.assign(input.style, {
    left: Math.max(8, Math.min(left, innerWidth - w - 8)) + 'px', top: r.top + r.height / 2 + 'px', width: w + 'px',
    fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
  });
  document.body.appendChild(input);
  input.focus({ preventScroll: true });
  input.select();
  const done = ok => {
    if (open?.input !== input) return;
    open = null;
    removeEventListener('scroll', onScroll, true);
    input.remove();
    if (ok && apply(input.value) === false) el.animate?.([{ transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }], { duration: 180 });
  };
  // The field floats over the element: if the page scrolls, apply what was typed rather than drift.
  const onScroll = e => { if (e.target === document || e.target.contains?.(el)) done(true); };
  addEventListener('scroll', onScroll, true);
  open = { input, done };
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); done(true); }
    else if (e.key === 'Escape') { e.preventDefault(); done(false); }
  });
  input.addEventListener('blur', () => done(true));
}

/** Make `el` (a number shown between − and + buttons) editable by clicking it. */
export function numberField(el, opts) {
  el.classList.add('num-edit');
  if (!el.title) el.title = 'Click to type a value';
  el.addEventListener('click', e => { e.stopPropagation(); editNumber(el, opts); });
}
