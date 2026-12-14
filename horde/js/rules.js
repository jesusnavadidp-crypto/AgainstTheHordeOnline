// Card rules that need Scryfall data (`db`, keyed by card ref) but no DOM: faces, keywords,
// power/toughness and combat. Pure functions, so the tests in test/ can run them in Node.
import { blockersOf, canAttack, homeOf, seatOf, survivorSick, zoneOf } from './game.js';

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
export const hordeAttackers = (s, db) => s.zones.battlefield.filter(id => canAttack(s, s.cards[id]) && !defender(s, db, s.cards[id]) && !noToughness(s, db, s.cards[id]));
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

/* ---------- entering with counters, and creatures with 0 toughness ---------- */
const isCreatureNow = (db, c) => { const t = face(db, c).type; return t ? /\bCreature\b/.test(t) : !!c.creature; };
const WORD_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
// "Unbreathing Horde enters with a +1/+1 counter on it for each other Zombie you control and each Zombie card in
// your graveyard." Returns { n } (how many +1/+1 counters it enters with, counted from `s`), { unknown: true }
// when the card has such text the table can't count (X, a kicker or other condition), or null when it has none.
export function entryCounters(s, db, c) {
  const d = face(db, c), text = d.text || '';
  const m = text.match(/(^|[.\n]\s*)([^.\n]*?)\benters(?: the battlefield)? with (\w+) (?:additional )?\+1\/\+1 counters?(?: on it)?([^.\n]*)/i);
  if (!m) return null;
  const who = m[2].trim().toLowerCase(), name = (d.name || c.name || '').toLowerCase();
  // "If it was kicked, it enters with…": a condition the table can't check.
  if (/^(if|as long as|unless)\b/.test(who)) return { unknown: true };
  // Only text about itself ("Each other creature you control enters with…" is about other cards).
  if (!(who === name || who === name.split(',')[0] || /^(it|this [a-z]+)$/.test(who))) return null;
  const base = /^\d+$/.test(m[3]) ? +m[3] : WORD_NUM[m[3].toLowerCase()], rest = m[4].trim();
  if (!base || (rest && !/^for each /i.test(rest))) return { unknown: true };
  if (!rest) return { n: base };
  const zs = homeOf(s, c);
  if (!zs) return { unknown: true };
  const has = (type, word) => new RegExp(`\\b${word}s?\\b`, 'i').test(type || '');
  let n = 0;
  for (const part of rest.replace(/^for each /i, '').split(/,? and (?:each )?/i)) {
    let p;
    if ((p = part.match(/^(other )?([a-z]+) you control$/i)))
      n += zs.battlefield.filter(id => (!p[1] || id !== c.id) && s.cards[id] && has(face(db, s.cards[id]).type, p[2])).length;
    else if ((p = part.match(/^(?:([a-z]+) )?card in your graveyard$/i)))
      n += zs.graveyard.filter(id => s.cards[id] && (!p[1] || has(db[s.cards[id].ref]?.type, p[1]))).length;
    else return { unknown: true };
  }
  return { n: base * n };
}
// Toughness 0 or less, counting `extra` +1/+1 counters it's about to get. Only printed numbers count:
// a "*" toughness depends on things the table doesn't track.
function noToughness(s, db, c, extra = 0) {
  if (!isCreatureNow(db, c) || !/^-?\d+$/.test(String(face(db, c).toughness ?? ''))) return false;
  return power(s, db, c).t + extra <= 0;
}
/** After an action (`prev` → `s`): the +1/+1 counters cards that just entered a battlefield get from their text
 * (counters: [[id, n]]), the creatures that then have 0 or less toughness and die (die: [ids], the SBA action),
 * and cards whose entry counters the table can't count (unknown: [ids]). A creature printed 0/0 without such
 * text (an Army token, a Germ) isn't killed as it enters: its counters come from another card. */
export function settleBoard(prev, s, db) {
  const counters = [], die = [], unknown = [];
  const sides = [s.zones, ...Object.values(s.seats || {}).map(x => x.zones)];
  for (const zs of sides) for (const id of zs.battlefield) {
    const c = s.cards[id], was = prev.cards[id];
    if (!c) continue;
    if (!was || zoneOf(prev, id) !== 'battlefield') {
      const e = entryCounters(s, db, c);
      if (e?.unknown) { unknown.push(id); continue; }
      if (e?.n) counters.push([id, e.n]);
      const printed = parseInt(face(db, c).toughness);
      if ((e || printed > 0) && noToughness(s, db, c, e?.n || 0)) die.push(id);
    } else if (was.counters !== c.counters || !!was.flipped !== !!c.flipped || (!c.owner && prev.anthem !== s.anthem)) {
      if (noToughness(s, db, c)) die.push(id);
    }
  }
  return { counters, die, unknown };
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
  return { damage, poison, kill: [...kill], counters, strikes };
}
