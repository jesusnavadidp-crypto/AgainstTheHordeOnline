// Combat: what the Horde's attack and its blocks do, worked out from the cards' power, toughness and keywords. Pure.
import { blockersOf, zoneOf } from './game.js';
import { face, kwState, kwsGiven, power } from './rules.js';
import { ownKeywords } from './cardtext.js';

/** A creature's combat keywords: its text, other cards, and the players' switches (kwState). */
export function keywords(s, db, c) {
  const given = kwsGiven(s, db, c), has = kw => kwState(s, db, c, kw, given).on;
  const own = ownKeywords(face(db, c).text), num = name => { for (const k of own) if (k.startsWith(name + ' ')) return +k.slice(name.length) || 0; return 0; };
  return {
    wither: has('wither'), deathtouch: has('deathtouch'), trample: has('trample'), firstStrike: has('first strike') || has('double strike'),
    double: has('double strike'), indestructible: has('indestructible'), infect: has('infect'), lifelink: has('lifelink'),
    toxic: num('toxic'), poisonous: num('poisonous'),
  };
}

// What an attack does (the Horde's here, the Survivors' in survivorHits): damage/poison to the Survivors, and the results of each block
// (creatures that die, -1/-1 counters from infect/wither) and lifelink (`gain`, only when there is any). Simplified: blockers
// share an attacker's damage in order, damage that isn't lethal is ignored. With trample, what isn't needed to kill the blockers
// goes through, in the step it is dealt: a trampler killed by first strike deals none.
// The result is the payload of the END_COMBAT action.
export function combatHits(s, db) {
  const { damage, poison, kill, counters, gain } = combat(s, db);
  return { damage, poison, kill, counters, ...(gain.length && { gain }) };
}
/** What each attacker deals to the Survivors, in battlefield order: [{ id, damage, poison }]
 * (unblocked attackers, and trample going through a block). Sums to combatHits' totals. */
export const combatStrikes = (s, db) => combat(s, db).strikes;
/** Each block, in battlefield order: [{ id: attacker, by: [{ id: blocker, dealt, taken }] }], the damage the attacker
 * deals to that blocker and takes from it. For the animation only. */
export const combatClashes = (s, db) => combat(s, db).clashes;
/** The same for these Survivor creatures attacking the Horde, whose creatures may block: the payload of SURVIVOR_ATTACK. The Horde
 * gets no poison: infect and toxic creatures deal plain damage to it. */
export function survivorHits(s, db, ids) {
  const { damage, kill, counters, gain } = combat(s, db, ids);
  return { damage, kill, counters, ...(gain.length && { gain }) };
}
/** What each of them deals to the Horde: [{ id, damage, poison: 0 }], without those that deal none. */
export const survivorStrikes = (s, db, ids) => combat(s, db, ids).strikes;
export const survivorClashes = (s, db, ids) => combat(s, db, ids).clashes;

function combat(s, db, ids = s.zones.battlefield.filter(id => s.cards[id].attacking)) {
  let damage = 0, poison = 0;
  const kill = new Set(), counters = [], strikes = [], clashes = [], gain = [];
  const link = (c, k, n) => { if (k.lifelink && n > 0 && (c.owner || s.hordeLife != null)) gain.push([c.id, n]); };
  const hit = (id, d, pz) => { if (s.cards[id].owner) pz = 0; damage += d; poison += pz; if (d || pz) strikes.push({ id, damage: d, poison: pz }); };
  const P = c => power(s, db, c);
  const onField = c => zoneOf(s, c.id) === 'battlefield';
  for (const id of ids) {
    const a = s.cards[id];
    if (!a) continue;
    const ka = keywords(s, db, a), pa = Math.max(0, P(a).p);
    const bs = a.blocked ? blockersOf(a).map(i => s.cards[i]).filter(b => b && onField(b)) : [];
    if (a.blocked && !bs.length) continue;               // blocked by something off the table (or already gone)
    if (!bs.length) {
      const dmg = pa * (ka.double ? 2 : 1);
      const extra = pa > 0 ? (ka.toxic + ka.poisonous) * (ka.double ? 2 : 1) : 0;
      if (ka.infect && !a.owner) hit(id, 0, dmg + extra); else hit(id, dmg, extra);
      for (let i = ka.double ? 2 : 1; i > 0; i--) link(a, ka, pa);
      continue;
    }
    // Blocked: a first-strike damage step, then the regular one (double strike deals in both).
    const side = (c, k, p) => ({ c, k, p, t: P(c).t, dmg: 0, minus: 0, dead: false });
    const A = side(a, ka, pa), Bs = bs.map(b => side(b, keywords(s, db, b), Math.max(0, P(b).p)));
    const by = new Map(Bs.map(B => [B, { id: B.c.id, dealt: 0, taken: 0 }]));
    clashes.push({ id: a.id, by: [...by.values()] });
    // `src` deals its power among `dsts` in order: lethal damage to each (1 with deathtouch) and the rest to the last, or past them
    // all with trample. Blockers already dead take none: without trample nothing is dealt.
    let past = 0, pastSteps = 0;
    const deal = (src, dsts) => {
      if (src.dead || src.p <= 0) return;
      const to = dsts.filter(x => !x.dead), through = src === A && ka.trample;
      if (!to.length && !through) return;
      link(src.c, src.k, src.p);
      let rest = src.p;
      to.forEach((dst, i) => {
        const lethal = dst.deathtouched ? 0 : src.k.deathtouch ? 1 : Math.max(0, dst.t - dst.minus - dst.dmg);
        const n = i === to.length - 1 && !through ? rest : Math.min(rest, lethal);
        rest -= n;
        if (n <= 0) return;
        if (src === A) by.get(dst).dealt += n; else by.get(src).taken += n;
        if (src.k.infect || src.k.wither) dst.minus += n; else dst.dmg += n;
        if (src.k.deathtouch && !dst.k.indestructible) dst.deathtouched = true;
      });
      if (through && rest > 0) { past += rest; pastSteps++; }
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
    if (past) {
      const extra = (ka.toxic + ka.poisonous) * pastSteps;
      if (ka.infect && !a.owner) hit(a.id, 0, past + extra); else hit(a.id, past, extra);
    }
  }
  return { damage, poison, kill: [...kill], counters, strikes, clashes, gain };
}
