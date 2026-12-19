// What the stack shows, on the table and in its tab, and who may do what with it. Pure, so it is tested (see todo.js, stack.js).
import { started } from '../stack.js';

/** The saved switches for triggered abilities: the Horde's, and the player's own. Both on unless saved otherwise. */
export const normPrefs = p => ({ horde: p?.horde !== false, mine: p?.mine !== false });

/** Whose it is to deal with: the seat that chooses, else its controller's; '' for the Horde's, which anyone deals with. */
export const seatFor = x => x.part || x.owner || '';
/** Whether player `me` may resolve or skip it. `here`: the seats of those online; what someone who left has there is anyone's. */
export const mayAct = (x, me, here) => { const seat = seatFor(x); return !seat || seat === me || !here.includes(seat); };
/** Not while the Horde reveals its cards: its upkeep comes before, and what it cast after. */
export const resolvable = s => !!s && s.stack.length > 0 && (s.phase !== 'horde' || (!s.zones.reveal.length && !s.lastCast?.length));

/** The stack as it is drawn, the top first: what is the same and next to each other is one group, [[top item, …], …]. `keyOf(item)`: what
 *  it does. */
export function stackGroups(stack, keyOf) {
  const out = [];
  let last = null;
  for (const x of [...stack].reverse()) {
    const key = x.kind === 'spell' || started(x) ? null : [x.ref, x.when, x.owner, x.part, !!x.flipped, x.b, keyOf(x)].join('|');
    if (key && key === last) out.at(-1).push(x); else out.push([x]);
    last = key;
  }
  return out;
}
/** Moves `id` to the place of `at` among those a player may reorder (`can(item)`: the same key and not started): the STACK_ORDER ids,
 *  from the bottom up, or null when they can't swap. */
export function reorderTo(stack, id, at, keyOf) {
  const x = stack.find(i => i.id === id), key = x && keyOf(x);
  const own = stack.filter(i => !started(i) && keyOf(i) === key).map(i => i.id);
  if (!x || id === at || started(x) || !own.includes(at)) return null;
  const to = own.indexOf(at);
  own.splice(own.indexOf(id), 1);
  own.splice(to, 0, id);
  return own;
}
/** What was chosen on the screen, without what has left the stack. */
export function pruneChoices(choices, stack) {
  const ids = new Set((stack || []).map(x => x.id));
  return Object.fromEntries(Object.entries(choices).filter(([id]) => ids.has(+id)));
}

/** The cards to choose from, identical ones together: [[id, …], …]. `keyOf(id)`: null for a card that is its own group. */
export function groupPool(pool, keyOf) {
  const by = new Map();
  for (const id of pool) { const k = keyOf(id) ?? id; by.set(k, [...(by.get(k) || []), id]); }
  return [...by.values()];
}
/** A click on a group of identical cards, with `need` to choose: one more of them, or none once no more fit.
 *  With the choice already full, the newest replaces the oldest. */
export function togglePick(chosen, group, need) {
  const free = group.filter(id => !chosen.includes(id));
  if (free.length < group.length && (!free.length || chosen.length >= need)) return chosen.filter(id => !group.includes(id));
  return need > 0 && free.length ? [...chosen, free[0]].slice(-need) : chosen;
}

/** The badge text: nothing at 0. */
export const badgeText = n => (n > 0 ? (n > 99 ? '99+' : String(n)) : '');

/* Life and counters are often clicked in one at a time: + five times is one gain of 5, not five. Such a run is looked at for
 * triggers once it ends: a pause (RUN_MS), or the player doing something else. */
export const RUN_MS = 1000;
/** Whether action `a` continues the run `b` (null: none): the same player's life, or the same counters on the same cards. */
export const sameRun = (a, b) => !!a && !!b && a.t === b.t && (a.t === 'LIFE' || a.t === 'HORDE_LIFE' ? a.seat === b.seat
  : a.t === 'COUNTER' && (a.kind || '') === (b.kind || '') && a.ids.join() === b.ids.join());
export const startsRun = a => ['LIFE', 'HORDE_LIFE', 'COUNTER'].includes(a.t);
/** The run with one more step ({ before, after, a }) in it, as if it had been one action. */
export const addToRun = (run, x) => (run ? { before: run.before, after: x.after, a: { ...x.a, d: run.a.d + x.a.d } } : x);

/** A click on option `k` of a "choose one": chosen or not any more. With `max` already chosen, the oldest goes. */
export const toggleMode = (chosen, k, max) => (chosen.includes(k) ? chosen.filter(x => x !== k) : [...chosen, k].slice(-Math.max(1, max)));
/** "Choose one", "Choose two: 1 chosen", "Choose one or more". */
export function modeText({ min, max }, n) {
  const w = ['none', 'one', 'two', 'three', 'four', 'five'], what = min === max ? w[max] || max : !min ? `up to ${w[max] || max}` : max === 2 ? 'one or both' : `${w[min]} or more`;
  return `Choose ${what}${max > 1 && n ? `: ${n} chosen` : ''}`;
}

/* The deck on the table (deck.js). */
/** Where the left edge of each of `n` cards goes, the front one first. Closed: the others' edges peek out to its right, closer together
 *  the more there are. Open: in a row beside it, overlapped when `room` is short. `w`: a card's width. */
export function deckPlaces(n, w, room, open) {
  const last = Math.max(0, room - w), edge = Math.min(14, Math.min(200, last) / Math.max(1, n - 1)), x0 = w + 14;
  const gap = n > 2 ? Math.max(0, Math.min(w + 10, (last - x0) / (n - 2))) : 0;
  return Array.from({ length: n }, (_, i) => (!i ? 0 : open ? x0 + (i - 1) * gap : i * edge));
}
/** Which card is at `x` in the open row, by the part of it that shows: -1 for none. */
export function placeAt(x, places, w) {
  if (x < 0 || x > places.at(-1) + w) return -1;
  const i = places.findLastIndex(p => p <= x);
  return i === 0 && x > w ? -1 : i;
}
/** What set one off: "Enters: Grave Titan", "Dies: Bear and 2 more". A card that is gone has no name left. */
export function causeText(when, names) {
  const known = names.filter(Boolean);
  return known.length ? `${when}: ${known[0]}${names.length > 1 ? ` and ${names.length - 1} more` : ''}` : when;
}
