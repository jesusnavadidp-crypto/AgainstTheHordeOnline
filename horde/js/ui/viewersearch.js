// The pile viewer's search: pure, no DOM. Every word of the query must be in the card's name, type or text.
import { face, isFaceDown } from '../rules.js';

// Lower case, no accents, straight apostrophes: applied to both the query and the card.
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[‘’ʼ]/g, "'").toLowerCase();

const bits = f => [f?.name, f?.type, f?.text];

/** "Look at the top N": of the cards looked at (`top`), those still above the rest of the library (`rest`, as it was then),
 * in library order; a card put on the bottom is no longer among them. null once the library was shuffled: nobody knows
 * where they are now. */
export function stillOnTop(top, rest, lib) {
  const below = new Set(rest), now = lib.filter(id => below.has(id)), here = new Set(lib);
  if (rest.filter(id => here.has(id)).some((id, i) => id !== now[i])) return null;
  const end = now.length ? lib.indexOf(now[0]) : lib.length, looked = new Set(top);
  return lib.slice(0, end).filter(id => looked.has(id));
}

/** Whether card `c` matches `query` (blank matches everything). A face-down card matches only on the label shown. */
export function matchesSearch(db, c, query) {
  const words = norm(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const shown = face(db, c);
  let parts = [shown.name || c?.name];
  if (!isFaceDown(db, c)) {
    const d = db[c?.ref];
    parts = [...parts, shown.type, shown.whole || shown.text, ...(d?.back ? [...bits(d), ...bits(d.back)] : [])];
  }
  const hay = norm(parts.filter(Boolean).join('\n'));
  return words.every(w => hay.includes(w));
}
