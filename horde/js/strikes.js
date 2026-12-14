// Planning the Horde's strikes on the Survivors, hit by hit (display only: the game state changes
// once, through END_COMBAT). Pure, no DOM, so test/strikes.test.js can run it in Node.

/** Merge per-attacker strikes (combatStrikes in rules.js) into one hit per card on screen.
 * groups: the id lists of the attack lane's cards in display order (a stack of identical tokens
 * is one card). Returns [{ ids, n, damage, poison }] in that order; n = attackers in the hit.
 * Strikes from cards not on screen come last, one hit each. */
export function groupStrikes(strikes, groups) {
  const byId = new Map(strikes.map(x => [x.id, x]));
  const out = [], used = new Set();
  for (const ids of groups) {
    const hits = ids.filter(id => byId.has(id) && !used.has(id));
    if (!hits.length) continue;
    hits.forEach(id => used.add(id));
    out.push({ ids: hits, n: hits.length, damage: sum(hits, byId, 'damage'), poison: sum(hits, byId, 'poison') });
  }
  for (const x of strikes) if (!used.has(x.id)) { used.add(x.id); out.push({ ids: [x.id], n: 1, damage: x.damage, poison: x.poison }); }
  return out;
}
const sum = (ids, byId, k) => ids.reduce((t, id) => t + byId.get(id)[k], 0);

/** Make the hits add up to the totals that END_COMBAT carries, so the countdown ends exactly on
 * the real life total. If they don't (another client worked it out from different card data),
 * everything lands as a single hit. */
export function fitStrikes(hits, damage, poison) {
  damage = Math.max(0, damage || 0); poison = Math.max(0, poison || 0);
  const d = hits.reduce((t, h) => t + h.damage, 0), p = hits.reduce((t, h) => t + h.poison, 0);
  if (d === damage && p === poison) return hits;
  if (!damage && !poison) return [];
  const ids = hits.flatMap(h => h.ids);
  return [{ ids, n: ids.length, damage, poison }];
}

/** The whole volley in the order it plays: every hit on the Survivors (`hits`, from fitStrikes) and every blow of a block
 * (`clashes`, from combatClashes: one per blocker), by the attacker's place on screen; a blocked attacker's blows come
 * before what tramples through. A blow is { ids: [attacker], on: blocker, dealt, taken }. */
export function volleyOrder(hits, clashes, groups) {
  const at = id => { const i = groups.findIndex(g => g.includes(id)); return i < 0 ? groups.length : i; };
  const blows = clashes.flatMap(c => c.by.map(b => ({ ids: [c.id], on: b.id, dealt: b.dealt, taken: b.taken })));
  return [...blows, ...hits].map((h, i) => ({ h, i, at: at(h.ids[0]) })).sort((a, b) => a.at - b.at || a.i - b.i).map(x => x.h);
}

/** One of the Survivors' hits on the Horde: how much its Horde life takes (first), and how much its library. */
export const splitHit = (damage, hordeLife) => { const life = Math.min(Math.max(0, hordeLife || 0), damage); return { life, cards: damage - life }; };

/** When each hit flies: [{ at, dur }] in ms; it lands at at + dur * HIT_AT. The first few hits
 * get room to read one by one, then they speed up, and the whole volley ends within `cap`. */
export const HIT_AT = 0.5;
export function strikePlan(n, { gap = 560, dur = 640, fast = 460, min = 110, cap = 3200 } = {}) {
  if (n <= 0) return [];
  const durs = Array.from({ length: n }, (_, i) => (i < 3 ? dur : fast));
  const gaps = [];
  for (let i = 1; i < n; i++) gaps.push(i < 3 ? gap : Math.max(min, gap * 0.75 ** (i - 2)));
  const room = cap - durs[n - 1], total = gaps.reduce((t, g) => t + g, 0);
  const k = total > room ? room / total : 1;
  let at = 0;
  return durs.map((d, i) => { if (i) at += gaps[i - 1] * k; return { at: Math.round(at), dur: d }; });
}
