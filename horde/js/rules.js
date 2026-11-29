// Card rules that need Scryfall data (`db`, keyed by card ref) but no DOM: faces, keywords,
// power/toughness and combat. Pure functions, so the tests in test/ can run them in Node.
import { canAttack, seatOf, survivorSick, zoneOf } from './game.js';

// The usual Magic card back (the same picture as the Horde's library), shown on a face-down card.
export const CARD_BACK = 'https://backs.scryfall.io/normal/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg';
// Any card can be turned face down (FLIP); a double-faced card turns to its other face instead.
// A face-down permanent is a 2/2 with no name, no text and no abilities.
const FACE_DOWN = Object.freeze({ name: '', type: '', text: '', cost: '', power: '2', toughness: '2', img: CARD_BACK, large: CARD_BACK, faceDown: true });
export const isFaceDown = (db, c) => !!c?.flipped && !db[c?.ref]?.back;
/** Whether a card can be turned over in this zone: a double-faced card anywhere, any other card on the battlefield or in a hand. */
export const canTurnOver = (db, c, zone) => !!c && (!!db[c.ref]?.back || zone === 'battlefield' || zone === 'hand');

// The face a card shows: the back of a double-faced card once it has transformed, or nothing at all face down.
export function face(db, c) {
  const d = db[c?.ref] || {};
  if (!d.back) return c?.flipped ? FACE_DOWN : d;
  return c?.flipped ? { ...d, ...d.back } : { ...d, name: d.name.split(' // ')[0] };
}

// Keyword on the card's own keyword line (e.g. "Flying, haste").
export function hasKw(db, c, kw) {
  return new RegExp(`^(?:[\\w' -]+, )*${kw}\\b`, 'im').test(face(db, c).text || '');
}

// Keyword abilities players can switch (see KW and SIDE_KW in game.js). A side's setting: true (Active,
// every creature on that side has it), false (Inactive, none has it) or null (Auto, each follows its text).
export function sideKw(s, owner, kw) {
  const o = owner ? seatOf(s, owner) : s;
  const v = o?.sideKw?.[kw] ?? (o?.allKw?.[kw] ? true : undefined);   // allKw: saved before Auto/Active/Inactive
  return typeof v === 'boolean' ? v : null;
}
/** Whether a card has a switchable ability, and why: 'card' (switched by hand), 'side' (its side's setting) or
 * 'text' (its card text; a face-down card has none). The last change wins: a side change clears card switches. */
export function kwState(s, db, c, kw) {
  const f = c?.kw?.[kw];
  if (typeof f === 'boolean') return { on: f, from: 'card' };
  const v = sideKw(s, c?.owner, kw);
  if (v !== null) return { on: v, from: 'side' };
  // A Horde deck's "d" flag (walls, Eldrazi Spawn…) counts as printed Defender, so the switches reach it too.
  return { on: hasKw(db, c, kw) || (kw === 'defender' && !!c?.cantAttack), from: 'text' };
}
export const kwOn = (s, db, c, kw) => kwState(s, db, c, kw).on;
// What a player sees when they look closely (hover, full screen): a face-down card shows its real
// front to them, though on the table it shows the card back and plays as a 2/2.
export const peekFace = (db, c) => (isFaceDown(db, c) ? { ...db[c.ref] } : face(db, c));
export const vigilant = (s, db, c) => kwOn(s, db, c, 'vigilance');
export const defender = (s, db, c) => kwOn(s, db, c, 'defender');
/** The Horde creatures that attack on their own when combat begins. */
export const hordeAttackers = (s, db) => s.zones.battlefield.filter(id => canAttack(s, s.cards[id]) && !defender(s, db, s.cards[id]));
/** Of these attackers, the ones that tap (all but vigilance): the `tap` list of BEGIN_COMBAT, ATTACK and SURVIVOR_ATTACK. */
export const attackTaps = (s, db, ids) => ids.filter(id => s.cards[id] && !vigilant(s, db, s.cards[id]));
/** "All attack": every untapped Horde creature not attacking yet, sick or not (a card let them), but no defenders. */
export const allAttackers = (s, db) => s.zones.battlefield.filter(id => {
  const c = s.cards[id];
  return c.creature && !c.tapped && !c.attacking && !defender(s, db, c);
});
/** A Survivor creature that may be marked to attack the Horde. */
export function survivorCanAttack(s, db, c) {
  return !!c.creature && !c.tapped && (!survivorSick(s, c) || hasKw(db, c, 'haste')) && !defender(s, db, c);
}

// Lane on a Survivor's board: the player's choice, else by the face that's up.
export function autoLane(db, c) {
  if (isFaceDown(db, c)) return 'cre';                    // a face-down permanent is a creature
  const t = face(db, c).type || '';
  return /\bCreature\b/.test(t) || (!t && c.creature) ? 'cre' : /\bLand\b/.test(t) ? 'land' : 'oth';
}

export const isWalker = (db, c) => /\bPlaneswalker\b/.test(face(db, c).type || '');

// Power and toughness with +1/+1 counters, and the Horde's temporary bonus on Horde cards.
export function power(s, db, c) {
  const d = face(db, c);
  const p = parseInt(d.power), t = parseInt(d.toughness);
  return {
    p: (isNaN(p) ? 0 : p) + c.counters + (c.owner ? 0 : s.anthem),
    t: (isNaN(t) ? 0 : t) + c.counters + (c.owner ? 0 : s.anthem),
    raw: d.power != null,
  };
}

// Combat keywords read from the card's own keyword line in its rules text.
export function keywords(db, c) {
  const t = face(db, c).text || '';
  const line = name => new RegExp(`^(?:[\\w' -]+, )*${name}\\b`, 'im');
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
// (creatures that die, -1/-1 counters from infect/wither). Simplified: one blocker per
// attacker, first/double strike decide who hits first, damage that isn't lethal is ignored.
// The result is the payload of the END_COMBAT action.
export function combatHits(s, db) {
  const { damage, poison, kill, counters } = combat(s, db);
  return { damage, poison, kill, counters };
}
/** What each attacker deals to the Survivors, in battlefield order: [{ id, damage, poison }]
 * (unblocked attackers, and trample going through a block). Sums to combatHits' totals. */
export const combatStrikes = (s, db) => combat(s, db).strikes;

function combat(s, db) {
  let damage = 0, poison = 0;
  const kill = new Set(), counters = [], strikes = [];
  const hit = (id, d, pz) => { damage += d; poison += pz; if (d || pz) strikes.push({ id, damage: d, poison: pz }); };
  const P = c => power(s, db, c);
  const onField = c => zoneOf(s, c.id) === 'battlefield';
  for (const id of s.zones.battlefield) {
    const a = s.cards[id];
    if (!a.attacking) continue;
    const ka = keywords(db, a), pa = Math.max(0, P(a).p);
    const b = a.blocked && a.blockedBy && s.cards[a.blockedBy] && onField(s.cards[a.blockedBy]) ? s.cards[a.blockedBy] : null;
    if (a.blocked && !b) continue;                       // blocked by something off the table (or already gone)
    if (!b) {
      const dmg = pa * (ka.double ? 2 : 1);
      const extra = pa > 0 ? (ka.toxic + ka.poisonous) * (ka.double ? 2 : 1) : 0;
      if (ka.infect) hit(id, 0, dmg + extra); else hit(id, dmg, extra);
      continue;
    }
    // Blocked: a first-strike damage step, then the regular one (double strike deals in both).
    const kb = keywords(db, b), pb = Math.max(0, P(b).p);
    const side = (c, k, p) => ({ c, k, p, t: P(c).t, dmg: 0, minus: 0, dead: false });
    const A = side(a, ka, pa), B = side(b, kb, pb);
    const deal = (src, dst) => {
      if (src.dead || src.p <= 0) return;
      if (src.k.infect || src.k.wither) dst.minus += src.p; else dst.dmg += src.p;
      if (src.k.deathtouch && !dst.k.indestructible) dst.deathtouched = true;
    };
    const settle = x => { x.dead = x.minus >= x.t || (!x.k.indestructible && (x.dmg >= x.t - x.minus || x.deathtouched)); };
    if (ka.firstStrike) deal(A, B);
    if (kb.firstStrike) deal(B, A);
    settle(A); settle(B);
    if (!ka.firstStrike || ka.double) deal(A, B);
    if (!kb.firstStrike || kb.double) deal(B, A);
    settle(A); settle(B);
    if (A.minus) counters.push([a.id, -A.minus]);
    if (B.minus) counters.push([b.id, -B.minus]);
    if (A.dead) kill.add(a.id);
    if (B.dead) kill.add(b.id);
    if (ka.trample) {                                       // excess over what's lethal goes through
      const lethal = ka.deathtouch ? 1 : Math.max(0, P(b).t);
      const excess = pa * (ka.double ? 2 : 1) - lethal;
      if (excess > 0) { const extra = ka.toxic + ka.poisonous; if (ka.infect) hit(a.id, 0, excess + extra); else hit(a.id, excess, extra); }
    }
  }
  return { damage, poison, kill: [...kill], counters, strikes };
}
