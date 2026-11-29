// Typing a number instead of clicking +/− many times: click the number, type, then Enter
// (or click away) applies it and Esc cancels. Input that isn't a whole number in range is ignored.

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
  open?.done(false);
  const start = get();
  if (start == null) return;
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const input = document.createElement('input');
  input.className = 'num-input';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.value = String(start);
  const w = Math.max(r.width + 18, 54);
  Object.assign(input.style, {
    left: r.left + r.width / 2 - w / 2 + 'px', top: r.top + r.height / 2 + 'px', width: w + 'px',
    fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
  });
  document.body.appendChild(input);
  input.focus({ preventScroll: true });
  input.select();
  const done = apply => {
    if (open?.input !== input) return;
    open = null;
    removeEventListener('scroll', onScroll, true);
    input.remove();
    if (!apply) return;
    const v = parseWhole(input.value, min, max);
    if (v === null) { el.animate?.([{ transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }], { duration: 180 }); return; }
    if (v !== start) set(v);
  };
  // The field floats over the number: if the page scrolls, apply what was typed rather than drift.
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
