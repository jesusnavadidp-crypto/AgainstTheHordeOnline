// Choosing blockers by clicking creatures, as small pure helpers so tests can import them (see blocking.js).
import { blockersOf, survivorsTurn } from '../game.js';

/** Whether blockers can be chosen for `c` now: the Horde's attacker in its combat, a Survivor's once they have attacked. */
export const canBlock = (s, c) => !!c?.attacking && (c.owner ? survivorsTurn(s) && s.step === 'blocks' : s.phase === 'combat');

/** Whether creature `c` of `side` (a seat, or null: the Horde) can be put on attacker `id`, or taken off it. */
export const canPick = (c, id, side) => !!c?.creature && (c.owner || null) === side && (c.blocking === id || (!c.tapped && !c.blocking));

/** Of a clicked pile's cards, the one the click puts on attacker `id` or takes off it; undefined when none can. */
export const pickFrom = (cards, id, side) => (cards.find(c => c?.blocking === id && (c.owner || null) === side) || cards.find(c => canPick(c, id, side)))?.id;

/** The BLOCK action that adds creature `b` to attacker `a`'s blockers, or takes it away. Anyone else's blockers stay. */
export function toggleBlock(a, b) {
  const was = blockersOf(a), [by, ...also] = was.includes(b) ? was.filter(x => x !== b) : [...was, b];
  return by == null ? { t: 'BLOCK', ids: [a.id], v: false } : { t: 'BLOCK', ids: [a.id], v: true, by, ...(also.length ? { also } : {}) };
}

/** What the bar says while choosing: `menace` needs two; `cant` are the names of its blockers that can't reach a flier. The table only
 * says so: a card it can't read may allow it. */
export function blockText(a, menace, cant = []) {
  const n = blockersOf(a).length;
  if (cant.length) return `${a.name} has flying: ${cant.join(' and ')} ${cant.length > 1 ? 'have' : 'has'} neither flying nor reach`;
  if (menace && n < 2) return `${a.name} has menace: choose ${n ? 'one more blocker' : 'two or more blockers'}`;
  return n ? `${a.name}: ${n} blocker${n > 1 ? 's' : ''}` : `Choose who blocks ${a.name}`;
}
