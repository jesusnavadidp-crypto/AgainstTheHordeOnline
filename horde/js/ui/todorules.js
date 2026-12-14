// What the To do tab shows and when it opens by itself. Pure, so it is tested (see todo.js).

/** The reminder switches: the Horde's cards, and the player's own. Both on unless saved otherwise. */
export const normPrefs = p => ({ horde: p?.horde !== false, mine: p?.mine !== false });

/** The lines this player sees. A line without `owner` is the Horde's. Online you see the Horde's and your own seat's;
 *  offline one person plays every seat, so all of them. A switch off hides that kind. */
export function visible(todo, me, online, prefs) {
  const p = normPrefs(prefs);
  return (todo || []).filter(x => (x.owner ? (!online || x.owner === me) && p.mine : p.horde));
}

/** The number a player typed for step i of line id (undefined: none, use the planned one). */
export const numKey = (id, i) => `${id}:${i}`;
/** What is kept, without the lines that are gone. */
export function pruneKept(kept, todo) {
  const ids = new Set((todo || []).map(x => x.id)), out = {};
  for (const k of Object.keys(kept)) if (ids.has(+k.split(':')[0])) out[k] = kept[k];
  return out;
}

/** Horde lines that arrived with this change. An id below `prev.nextTodo` existed once: an undo brings it back, which isn't news. */
export function newHordeLines(prev, next, me, online, prefs) {
  if (!prev || !next) return [];
  const had = new Set((prev.todo || []).map(x => x.id)), from = prev.nextTodo || 1;
  return visible(next.todo, me, online, prefs).filter(x => !x.owner && !had.has(x.id) && x.id >= from);
}

/** Not while the Horde reveals or its spells are on the table: the panel would cover them (and nothing can be applied
 *  during the reveal). The badge counts meanwhile, and the tab opens right after. */
export const mustWait = s => s.phase === 'horde' || (s.phase === 'resolve' && (s.zones?.stack || []).length > 0);

/** Should the tab open by itself? `held`: lines arrived while it had to wait. `panel`: { open, tab, by, pinned } of the side panel. Not while a player is using
 *  another tab of it: then only the badge shows. */
export function shouldAutoOpen(prev, next, me, online, prefs, panel, held = false) {
  if (mustWait(next) || !(held || newHordeLines(prev, next, me, online, prefs).length)) return false;
  if (!panel.open) return true;
  if (panel.tab === 'todo') return false;
  return panel.by === 'auto' && !panel.pinned;
}

/** The last line just went. */
export const emptied = (before, after) => before > 0 && after === 0;

/** The badge text: nothing at 0. */
export const badgeText = n => (n > 0 ? (n > 99 ? '99+' : String(n)) : '');
