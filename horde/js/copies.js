// Which cards stack together on a battlefield, and every copy of a card there ("Apply to all").
// Pure (no DOM): view.js groups stacks with stackKey, the card menu reaches all copies with allCopies.
import { autoLane, showsSick } from './rules.js';

// Abilities and bonus settings made by hand keep a card out of a stack, and so does being a copy (of what: what it really is underneath).
const kwKey = c => (c.kw ? JSON.stringify(c.kw) : '') + (c.boost ? '|b:' + c.boost : '') + (c.chosen ? '|ch:' + c.chosen : '') + (c.copy ? '|copy:' + c.copy.ref : '')
  + (c.eot ? '|eot:' + JSON.stringify(c.eot) : '') + (c.level > 1 ? '|level:' + c.level : '') + (c.anim ? '|anim' : '');

// The stack a battlefield card belongs to, or null if it never stacks. Horde tokens stack; on a Survivor
// board (`seat`: its id) tokens and lands do, per lane. Cards differing in anything shown stay apart; with the
// state `s`, so do summoning-sick ones.
export function stackKey(db, c, seat, s = null) {
  const sick = s && showsSick(s, db, c) ? '|sick' : '';
  if (seat) {
    const ln = c.lane || autoLane(db, c);
    if (!c.token && ln !== 'land') return null;
    if (c.blockedBy != null) return null;
    return `${seat}:${c.ref}|${+c.tapped}|${c.counters}|${+c.attacking}|${+!!c.blocked}|${c.blocking || 0}|${ln}|${+!!c.flipped}|${c.marks || 0}|${kwKey(c)}${sick}`;
  }
  if (!c.token || c.blockedBy != null) return null;        // blocked by a creature: its own pile, so its blockers are plain to see
  return `${c.ref}|${+c.tapped}|${c.counters}|${+c.attacking}|${+c.blocked}|${+!!c.flipped}|${kwKey(c)}${sick}${c.blocking ? `|on:${c.blocking}` : ''}`;
}

// Stacks that differ only in their counters, a bonus until end of turn, blocking or, on a Survivor's board, being sent to
// attack are one family: they sit together, each card where it was (see inPlace), so a click doesn't move the card under it.
export const familyKey = (db, c, seat, s = null) => stackKey(db, { ...c, counters: 0, marks: 0, eot: undefined, blocking: null, ...(seat ? { attacking: false, blocked: false, blockedBy: null } : {}) }, seat, s);

/** A lane's piles ({ ids, family }) so that a counter doesn't move its card: a family's piles sit where its first one is,
 * in the order of `list`, the battlefield. Piles without a family stay where they are. */
export function inPlace(piles, list) {
  const at = new Map(list.map((id, i) => [id, i])), seen = new Set();
  return piles.flatMap(p => {
    if (!p.family) return [p];
    if (seen.has(p.family)) return [];
    seen.add(p.family);
    return piles.filter(q => q.family === p.family).sort((a, b) => at.get(a.ids[0]) - at.get(b.ids[0]));
  });
}

// Cards attached to a host on the battlefield, and their hosts: drawn together, so never stacked.
export function attachments(s) {
  const bf = [...s.zones.battlefield];
  for (const k in s.seats || {}) bf.push(...s.seats[k].zones.battlefield);
  const on = new Set(bf), tied = new Set();
  for (const id of bf) { const h = s.cards[id].attachedTo; if (h && on.has(h)) { tied.add(id); tied.add(h); } }
  return tied;
}

// Every card on the same battlefield in the same stack as `id` (`id` first), however many piles
// the stack is drawn as. A card that doesn't stack, or isn't on a battlefield, is only itself.
export function allCopies(s, db, id) {
  const c = s.cards[id];
  if (!c) return [];
  const seat = c.owner && s.seats?.[c.owner]?.zones.battlefield.includes(id) ? c.owner : null;
  const list = seat ? s.seats[seat].zones.battlefield : s.zones.battlefield;
  if (!list.includes(id)) return [id];
  const tied = attachments(s), k = stackKey(db, c, seat, s);
  if (k == null || tied.has(id)) return [id];
  return [id, ...list.filter(i => i !== id && !tied.has(i) && stackKey(db, s.cards[i], seat, s) === k)];
}
