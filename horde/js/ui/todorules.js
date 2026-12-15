// What the Stack tab shows, who may do what with it, and when it opens by itself. Pure, so it is tested (see todo.js, stack.js).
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

/** What was put on the stack with this change. An id below `prev.nextStack` existed once: an undo brings it back, which isn't news. */
export function arrived(prev, next) {
  if (!prev || !next) return [];
  const had = new Set((prev.stack || []).map(x => x.id)), from = prev.nextStack || 1;
  return next.stack.filter(x => !had.has(x.id) && x.id >= from);
}
/** Should the tab open by itself? When something for a player to see to arrives. `held`: it arrived while it had to wait. `panel`:
 *  { open, tab, pinned, using } of the side panel. Not over another tab that is pinned or being used (the pointer or a text field in
 *  it): then only the badge shows. */
export function shouldAutoOpen(prev, next, panel, held = false) {
  if (!resolvable(next) || !(held || arrived(prev, next).length)) return false;
  return !panel.open || (panel.tab !== 'todo' && !panel.pinned && !panel.using);
}

/** The last line just went. */
export const emptied = (before, after) => before > 0 && after === 0;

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
