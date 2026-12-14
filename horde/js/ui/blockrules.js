// Choosing blockers by clicking creatures, as small pure helpers so tests can import them (see blocking.js).
import { blockersOf } from '../game.js';

/** Whether player `me`'s creature `c` (on their battlefield) can be put on attacker `id`, or taken off it. */
export const canPick = (c, id, me) => !!c?.creature && c.owner === me && (c.blocking === id || (!c.tapped && !c.blocking));

/** Of a clicked pile's cards, the one the click puts on attacker `id` or takes off it; undefined when none can. */
export const pickFrom = (cards, id, me) => (cards.find(c => c?.blocking === id && c.owner === me) || cards.find(c => canPick(c, id, me)))?.id;

/** The BLOCK action that adds creature `b` to attacker `a`'s blockers, or takes it away. Anyone else's blockers stay. */
export function toggleBlock(a, b) {
  const was = blockersOf(a), [by, ...also] = was.includes(b) ? was.filter(x => x !== b) : [...was, b];
  return by == null ? { t: 'BLOCK', ids: [a.id], v: false } : { t: 'BLOCK', ids: [a.id], v: true, by, ...(also.length ? { also } : {}) };
}

/** What the bar says while choosing: `menace` needs two. */
export function blockText(a, menace) {
  const n = blockersOf(a).length;
  if (menace && n < 2) return `${a.name} has menace: choose ${n ? 'one more blocker' : 'two or more blockers'}`;
  return n ? `${a.name}: ${n} blocker${n > 1 ? 's' : ''}` : `Choose who blocks ${a.name}`;
}
