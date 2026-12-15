// What the To do tab shows and when it opens by itself. Pure, so it is tested (see todo.js).

/** The reminder switches: the Horde's cards, and the player's own. Both on unless saved otherwise. */
export const normPrefs = p => ({ horde: p?.horde !== false, mine: p?.mine !== false });

/** The lines this player sees. A line without `owner` is the Horde's. One with a `part` is that Survivor's to choose (a discard). Online you see the Horde's and your own seat's;
 *  offline one person plays every seat, so all of them. A switch off hides that kind. */
export function visible(todo, me, online, prefs) {
  const p = normPrefs(prefs);
  return (todo || []).filter(x => !x.part || !online || x.part === me).filter(x => (x.owner ? (!online || x.owner === me) && p.mine : p.horde));
}

/** The number a player typed for step i of line id (undefined: none, use the planned one). */
export const numKey = (id, i) => `${id}:${i}`;
/** What is kept, without the lines that are gone. */
export function pruneKept(kept, todo) {
  const ids = new Set((todo || []).map(x => x.id)), out = {};
  for (const k of Object.keys(kept)) if (ids.has(+k.split(':')[0])) out[k] = kept[k];
  return out;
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

/** Lines that arrived with this change, or that happened again. An id below `prev.nextTodo` existed once: an undo brings it back, which isn't news. */
export function newLines(prev, next, me, online, prefs) {
  if (!prev || !next) return [];
  const had = new Map((prev.todo || []).map(x => [x.id, x.srcs?.length || 0])), from = prev.nextTodo || 1;
  return visible(next.todo, me, online, prefs).filter(x => (had.has(x.id) ? (x.srcs?.length || 0) > had.get(x.id) : x.id >= from));
}

/** Not while the Horde reveals: nothing can be applied then. The badge counts meanwhile, and the tab opens right after. */
export const mustWait = s => s.phase === 'horde';

/** Spells just went on the stack: the first render they can be resolved in. */
export const spellsArrived = (prev, next) => !!prev && next.phase === 'resolve' && (next.zones?.stack || []).length > 0
  && (prev.phase !== 'resolve' || next.zones.stack.some(id => !prev.zones.stack.includes(id)));

/** Should the tab open by itself? Whenever something triggers, the Horde's or the player's own. `held`: lines arrived while it had
 *  to wait. `panel`: { open, tab, pinned, using } of the side panel. Not over another tab that is pinned or being used (the pointer
 *  or a text field in it): then only the badge shows. */
export function shouldAutoOpen(prev, next, me, online, prefs, panel, held = false) {
  const spells = normPrefs(prefs).horde && spellsArrived(prev, next);
  if (mustWait(next) || !(held || spells || newLines(prev, next, me, online, prefs).length)) return false;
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
