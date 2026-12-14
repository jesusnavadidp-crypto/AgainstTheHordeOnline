// Combat: what the Horde's attack and its blocks do, worked out from the cards' power, toughness and keywords. Pure.
import { blockersOf, zoneOf } from './game.js';
import { face, hasKw, power } from './rules.js';

// Combat keywords read from the card's own keyword line in its rules text.
export function keywords(db, c) {
  const t = face(db, c).text || '';
  const own = name => new RegExp(`^(?:[\\w' -]+, )*${name}\\b`, 'im');
  const line = name => ({ test: x => own(name).test(x) || !!c?.eot?.kw?.includes(name) });      // or until end of turn (PUMP)
  return {
    wither: line('wither').test(t), deathtouch: line('deathtouch').test(t), trample: line('trample').test(t),
    firstStrike: line('first strike').test(t) || line('double strike').test(t), double: line('double strike').test(t),
    indestructible: line('indestructible').test(t),
    infect: line('infect').test(t),
    toxic: +(t.match(new RegExp(`^(?:[\\w' -]+, )*toxic (\\d+)`, 'im'))?.[1] || 0),
    poisonous: +(t.match(/^Poisonous (\d+)/im)?.[1] || 0),
  };
}

// What the Horde's attack does: damage/poison to the Survivors, and the results of each block
// (creatures that die, -1/-1 counters from infect/wither). Simplified: blockers share an attacker's
// damage in order, first/double strike decide who hits first, damage that isn't lethal is ignored.
// The result is the payload of the END_COMBAT action.
export function combatHits(s, db) {
  const { damage, poison, kill, counters } = combat(s, db);
  return { damage, poison, kill, counters };
}
/** What each attacker deals to the Survivors, in battlefield order: [{ id, damage, poison }]
 * (unblocked attackers, and trample going through a block). Sums to combatHits' totals. */
export const combatStrikes = (s, db) => combat(s, db).strikes;
/** Each block, in battlefield order: [{ id: attacker, by: [{ id: blocker, dealt, taken }] }], the damage the attacker
 * deals to that blocker and takes from it. For the animation only. */
export const combatClashes = (s, db) => combat(s, db).clashes;
/** What each of these Survivor creatures deals to the Horde: [{ id, damage, poison: 0 }], without those that deal none. */
export const survivorStrikes = (s, db, ids) => ids.map(id => s.cards[id]).filter(Boolean)
  .map(c => ({ id: c.id, damage: Math.max(0, power(s, db, c).p) * (hasKw(db, c, 'double strike') ? 2 : 1), poison: 0 })).filter(x => x.damage > 0);

function combat(s, db) {
  let damage = 0, poison = 0;
  const kill = new Set(), counters = [], strikes = [], clashes = [];
  const hit = (id, d, pz) => { damage += d; poison += pz; if (d || pz) strikes.push({ id, damage: d, poison: pz }); };
  const P = c => power(s, db, c);
  const onField = c => zoneOf(s, c.id) === 'battlefield';
  for (const id of s.zones.battlefield) {
    const a = s.cards[id];
    if (!a.attacking) continue;
    const ka = keywords(db, a), pa = Math.max(0, P(a).p);
    const bs = a.blocked ? blockersOf(a).map(i => s.cards[i]).filter(b => b && onField(b)) : [];
    if (a.blocked && !bs.length) continue;               // blocked by something off the table (or already gone)
    if (!bs.length) {
      const dmg = pa * (ka.double ? 2 : 1);
      const extra = pa > 0 ? (ka.toxic + ka.poisonous) * (ka.double ? 2 : 1) : 0;
      if (ka.infect) hit(id, 0, dmg + extra); else hit(id, dmg, extra);
      continue;
    }
    // Blocked: a first-strike damage step, then the regular one (double strike deals in both).
    const side = (c, k, p) => ({ c, k, p, t: P(c).t, dmg: 0, minus: 0, dead: false });
    const A = side(a, ka, pa), Bs = bs.map(b => side(b, keywords(db, b), Math.max(0, P(b).p)));
    const by = new Map(Bs.map(B => [B, { id: B.c.id, dealt: 0, taken: 0 }]));
    clashes.push({ id: a.id, by: [...by.values()] });
    // `src` deals its power among `dsts` in order: lethal damage to each (1 with deathtouch) and the rest to the last.
    const deal = (src, dsts) => {
      if (src.dead || src.p <= 0) return;
      const live = dsts.filter(x => !x.dead), to = live.length ? live : dsts.slice(-1);
      let rest = src.p;
      to.forEach((dst, i) => {
        const lethal = dst.deathtouched ? 0 : src.k.deathtouch ? 1 : Math.max(0, dst.t - dst.minus - dst.dmg);
        const n = i === to.length - 1 ? rest : Math.min(rest, lethal);
        rest -= n;
        if (n <= 0) return;
        if (src === A) by.get(dst).dealt += n; else by.get(src).taken += n;
        if (src.k.infect || src.k.wither) dst.minus += n; else dst.dmg += n;
        if (src.k.deathtouch && !dst.k.indestructible) dst.deathtouched = true;
      });
    };
    const settle = x => { x.dead = x.minus >= x.t || (!x.k.indestructible && (x.dmg >= x.t - x.minus || x.deathtouched)); };
    if (ka.firstStrike) deal(A, Bs);
    for (const B of Bs) if (B.k.firstStrike) deal(B, [A]);
    settle(A); Bs.forEach(settle);
    if (!ka.firstStrike || ka.double) deal(A, Bs);
    for (const B of Bs) if (!B.k.firstStrike || B.k.double) deal(B, [A]);
    settle(A); Bs.forEach(settle);
    if (A.minus) counters.push([a.id, -A.minus]);
    for (const B of Bs) if (B.minus) counters.push([B.c.id, -B.minus]);
    if (A.dead) kill.add(a.id);
    for (const B of Bs) if (B.dead) kill.add(B.c.id);
    if (ka.trample) {                                       // excess over what's lethal to every blocker goes through
      const lethal = ka.deathtouch ? bs.length : bs.reduce((n, b) => n + Math.max(0, P(b).t), 0);
      const excess = pa * (ka.double ? 2 : 1) - lethal;
      if (excess > 0) { const extra = ka.toxic + ka.poisonous; if (ka.infect) hit(a.id, 0, excess + extra); else hit(a.id, excess, extra); }
    }
  }
  return { damage, poison, kill: [...kill], counters, strikes, clashes };
}
