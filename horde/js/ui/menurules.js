// Menu shapes, pure (no DOM): grouping rarely used options into a submenu, and tidying separators. Tested.

const isReal = it => it !== 'sep' && !it.head && !it.note;

// An item as a submenu shows it: bound to the amount `k` chosen in the menu it came from (a submenu opened
// in place has no amount control of its own, so it would be called with 1).
function bind(it, k) {
  if (!isReal(it)) return it;
  const out = { ...it };
  if (typeof it.label === 'function') out.label = it.label(k);
  if (it.fn) out.fn = () => it.fn(k);
  if (it.sub) out.sub = () => it.sub(k);          // only this call is bound: what it returns (its own max, items) stays
  return out;
}

/** Items to spread into a menu: nothing for none, the item itself for one, else one "label ›" submenu of them. */
export function group(label, title, items, extra = {}) {
  const real = items.filter(isReal);
  if (!real.length) return [];
  if (real.length === 1) return items;
  return [{ label, ...extra, sub: k => ({ title, items: items.map(it => bind(it, k)) }) }];
}

/** No leading, trailing or doubled separators. */
export function tidy(items) {
  const out = [];
  for (const it of items) {
    if (!it) continue;
    if (it === 'sep' && (!out.length || out.at(-1) === 'sep')) continue;
    out.push(it);
  }
  if (out.at(-1) === 'sep') out.pop();
  return out;
}
