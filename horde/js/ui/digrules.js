// The state of the reveal dialog, pure (no DOM): which cards are in which group and where each group goes.
// `d` is never mutated; every function returns a new one. Tested. See docs/ABILITIES.md.
import { libraryOf, scan } from '../library.js';
import { isSpellCard } from '../rules.js';

/** Whether the order inside a group matters (it goes to the top or bottom of a library). */
export const ordered = to => to === 'top' || to === 'bottom';

// Cards in library order, split by `isFound`.
const split = (ids, isFound) => ({ found: ids.filter(isFound), rest: ids.filter(id => !isFound(id)) });

/** The dialog's first state, or null when the library is empty. */
export function newDig(s, db, seat, title, spec) {
  const r = scan(s, db, seat, spec.stop, 0);
  if (!r.ids.length) return null;
  const g = spec.start === 'all' ? { found: r.ids, rest: [] }
    : spec.start === 'none' ? { found: [], rest: r.ids }
    : split(r.ids, id => id === r.hit);
  return { seat, title, spec, ids: r.ids, found: g.found, rest: g.rest, foundTo: spec.found.to, restTo: spec.rest.to };
}

/** Move a card to the end of the other group. */
export function toggleCard(d, id) {
  const inFound = d.found.includes(id);
  if (!inFound && !d.rest.includes(id)) return d;
  const without = l => l.filter(x => x !== id);
  return inFound ? { ...d, found: without(d.found), rest: [...d.rest, id] } : { ...d, rest: without(d.rest), found: [...d.found, id] };
}

/** Move a card one place (-1 towards the first, +1 towards the last) within its group; at an end, nothing changes. */
export function nudge(d, id, by) {
  const key = d.found.includes(id) ? 'found' : d.rest.includes(id) ? 'rest' : null;
  if (!key) return d;
  const l = [...d[key]], i = l.indexOf(id), j = i + by;
  if (j < 0 || j >= l.length) return d;
  [l[i], l[j]] = [l[j], l[i]];
  return { ...d, [key]: l };
}

/** Where a group goes. Ignored unless the spec offers it. */
export function setDest(d, group, to) {
  if (group !== 'found' && group !== 'rest') return d;
  return d.spec[group].options.includes(to) ? { ...d, [group + 'To']: to } : d;
}

/** "Keep revealing" is offered for a search by type, while cards are left below the ones seen. */
export const canMore = (s, db, d) => d.spec.stop.by === 'type' && libraryOf(s, d.seat).length > d.ids.length;

/** Reveal on to the next match: it joins the found cards, the cards before it the rest. */
export function more(s, db, d) {
  const r = scan(s, db, d.seat, d.spec.stop, d.ids.length);
  if (!r.ids.length) return d;
  const g = split(r.ids, id => id === r.hit);
  return { ...d, ids: [...d.ids, ...r.ids], found: [...d.found, ...g.found], rest: [...d.rest, ...g.rest] };
}

/** The cards seen are still the library's top cards (nothing was drawn, milled or played meanwhile). */
export function isFresh(s, d) {
  const lib = libraryOf(s, d.seat);
  return lib.length >= d.ids.length && d.ids.every((id, i) => lib[i] === id);
}

/** The DIG action for the choices made. `shuffle(list)` returns a shuffled copy: it's the client's, so the reducer stays pure. */
export function digAction(s, db, d, shuffle) {
  const piles = [];
  const add = (ids, to, pos) => {
    if (!ids.length) return;
    // Two groups to the same end of the library are one pile, found first: the order between piles is then never in question.
    const same = to === 'library' && piles.find(p => p.to === 'library' && p.pos === pos);
    if (same) same.ids.push(...ids); else piles.push({ ids: [...ids], to, ...(pos ? { pos } : {}) });
  };
  for (const [ids, to] of [[d.found, d.foundTo], [d.rest, d.restTo]]) {
    if (to === 'top' || to === 'bottom') add(ids, 'library', to);
    else if (to === 'random') add(ids.length ? shuffle(ids) : ids, 'library', 'bottom');
    else if (to === 'cast' && !d.seat) {
      const spell = id => isSpellCard(db, s.cards[id]);
      add(ids.filter(spell), 'stack');
      add(ids.filter(id => !spell(id)), 'battlefield');
    } else add(ids, to === 'cast' ? 'battlefield' : to);
  }
  return { t: 'DIG', ...(d.seat ? { seat: d.seat } : {}), title: d.title.slice(0, 60), open: !!d.spec.open, piles };
}
