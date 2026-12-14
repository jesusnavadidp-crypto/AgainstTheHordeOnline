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

/** Horde lines that arrived with this change. An id below `prev.nextTodo` existed once: an undo brings it back, which isn't news. */
export function newHordeLines(prev, next, me, online, prefs) {
  if (!prev || !next) return [];
  const had = new Set((prev.todo || []).map(x => x.id)), from = prev.nextTodo || 1;
  return visible(next.todo, me, online, prefs).filter(x => !x.owner && !had.has(x.id) && x.id >= from);
}

/** Not while the Horde reveals (nothing can be applied then). Where the panel would cover the board (`beside` false), not
 *  over the spells to resolve or the attackers either. The badge counts meanwhile, and the tab opens right after. */
export const mustWait = (s, beside = true) => s.phase === 'horde' || (!beside && (s.phase === 'combat' || (s.phase === 'resolve' && (s.zones?.stack || []).length > 0)));

/** Spells just went on the stack: the first render they can be resolved in. Beside the board only. */
export const spellsArrived = (prev, next) => !!prev && next.phase === 'resolve' && (next.zones?.stack || []).length > 0
  && (prev.phase !== 'resolve' || next.zones.stack.some(id => !prev.zones.stack.includes(id)));

/** Should the tab open by itself? `held`: lines arrived while it had to wait. `panel`: { open, tab, by, pinned } of the side panel. Not while a player is using
 *  another tab of it: then only the badge shows. */
export function shouldAutoOpen(prev, next, me, online, prefs, panel, held = false, beside = true) {
  const spells = beside && normPrefs(prefs).horde && spellsArrived(prev, next);
  if (mustWait(next, beside) || !(held || spells || newHordeLines(prev, next, me, online, prefs).length)) return false;
  if (!panel.open) return true;
  if (panel.tab === 'todo') return false;
  return panel.by === 'auto' && !panel.pinned;
}

/** The last line just went. */
export const emptied = (before, after) => before > 0 && after === 0;

/** The badge text: nothing at 0. */
export const badgeText = n => (n > 0 ? (n > 99 ? '99+' : String(n)) : '');
