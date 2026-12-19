// Card rules that need Scryfall data (`db`, keyed by card ref) but no DOM: faces, keywords, haste, power/toughness
// and what the text of other cards adds. Pure functions, so the tests in test/ can run them in Node.
// Reading the text itself: cardtext.js. Combat: combat.js.
import { homeOf, seatOf, survivorSick, survivorsTurn, zoneOf } from './game.js';
import { COLOR_LETTER, NO_BOOSTS, boosts, entersTappedIf, entersTappedRules, starValues, selfEntersTapped, handLimits, kwGrants, ownKeywords } from './cardtext.js';
import { atLevel, charged, levelOf } from './levels.js';
import { count } from './effects/amounts.js';
import { holds } from './effects/conditions.js';

// The usual Magic card back (the same picture as the Horde's library), shown on a face-down card.
export const CARD_BACK = 'https://backs.scryfall.io/normal/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg';
// Any card can be turned face down (FLIP); a double-faced card turns to its other face instead.
// A face-down permanent is a 2/2 with no name, no text and no abilities.
const FACE_DOWN = Object.freeze({ name: '', type: '', text: '', cost: '', power: '2', toughness: '2', img: CARD_BACK, large: CARD_BACK, faceDown: true });
export const isFaceDown = (db, c) => !!c?.flipped && !db[c?.ref]?.back;
/** An instant or sorcery, on the face it shows (the back of Agadeem's Awakening is a land). Face down, it's a permanent.
 * Without card data it falls back to the card's own `spell` flag. */
export const isSpellCard = (db, c) => !!c && !isFaceDown(db, c) && !!(db[c.ref]?.back ? /\b(Instant|Sorcery)\b/.test(face(db, c).type || '') : c.spell);
/** Whether a card can be turned over in this zone: a double-faced card anywhere, any other card on the battlefield or in a hand. */
export const canTurnOver = (db, c, zone) => !!c && (!!db[c.ref]?.back || zone === 'battlefield' || zone === 'hand');

// The face a card shows: the back of a double-faced card once it has transformed, or nothing at all face down. `printed`: as it is on
// the card; `face`: as it is now, at its level (levels.js).
export const face = (db, c) => atLevel(printed(db, c), c);
export function printed(db, c) {
  const d = db[c?.ref] || {};
  if (!d.back) return c?.flipped ? FACE_DOWN : d;
  return c?.flipped ? { ...d, ...d.back } : { ...d, name: d.name.split(' // ')[0] };
}

// Keyword on the card's own keyword lines (e.g. "Flying, haste"), or given until end of turn (PUMP). What other cards give and the
// players' switches count too in kwOn: use that one for rules.
export const hasKw = (db, c, kw) => !!c?.eot?.kw?.includes(kw) || ownKeywords(face(db, c).text).has(kw);

// Keyword abilities players can switch (see KW and SIDE_KW in game.js). A side's setting: true (Active,
// every creature on that side has it), false (Inactive, none has it) or null (Auto, each follows its text).
export function sideKw(s, owner, kw) {
  const o = owner ? seatOf(s, owner) : s;
  const v = o?.sideKw?.[kw] ?? (o?.allKw?.[kw] ? true : undefined);   // allKw: saved before Auto/Active/Inactive
  return typeof v === 'boolean' ? v : null;
}
/** Whether a card has a switchable ability, and why: 'card' (switched by hand), 'side' (its side's setting) or
 * 'text' (its card text; a face-down card has none). The last change wins: a side change clears card switches.
 * It can also come from another card ('other', with its name in `by`), and Haste from the Horde deck's rule ('rule').
 * `given`: kwsGiven(s, db, c), when several keywords of one card are asked for. */
export function kwState(s, db, c, kw, given) {
  const f = c?.kw?.[kw];
  if (typeof f === 'boolean') return { on: f, from: 'card' };
  const v = sideKw(s, c?.owner, kw);
  if (v !== null) return { on: v, from: 'side' };
  // A Horde deck's "d" flag (walls, Eldrazi Spawn…) counts as printed Defender, so the switches reach it too.
  if (hasKw(db, c, kw) || (kw === 'defender' && !!c?.cantAttack)) return { on: true, from: 'text' };
  const rule = s.deck?.haste;
  if (kw === 'haste' && c && !c.owner && (rule === 'all' || (rule === 'tokens' && c.token))) return { on: true, from: 'rule' };
  const by = (given || kwsGiven(s, db, c)).get(kw);
  if (by !== undefined) return { on: true, from: 'other', by };
  return { on: false, from: 'text' };
}
export const kwOn = (s, db, c, kw) => kwState(s, db, c, kw).on;
// What a player sees when they look closely (hover, full screen): a face-down card shows its real
// front to them, though on the table it shows the card back and plays as a 2/2.
export const peekFace = (db, c) => (isFaceDown(db, c) ? { ...db[c.ref] } : face(db, c));
export const vigilant = (s, db, c) => kwOn(s, db, c, 'vigilance');
export const defender = (s, db, c) => kwOn(s, db, c, 'defender');
/** Summoning sickness: a creature that came under its side's control this turn, without haste from anywhere (kwState). */
export const summoningSick = (s, db, c) => !!c.creature
  && (c.owner ? survivorSick(s, c) : (c.enteredTurn ?? 0) >= s.turn) && !kwOn(s, db, c, 'haste');
/** Whether the table marks it: only while its side plays its turn, when it matters (a sick creature still blocks). */
export const showsSick = (s, db, c) => (c.owner ? survivorsTurn(s) : !survivorsTurn(s) && s.phase !== 'horde-ready')
  && summoningSick(s, db, c) && !defender(s, db, c);
/** The Horde creatures that attack on their own when combat begins. */
export const hordeAttackers = (s, db) => s.zones.battlefield.filter(id => s.cards[id].creature && !s.cards[id].tapped && !summoningSick(s, db, s.cards[id]) && !defender(s, db, s.cards[id]) && !noToughness(s, db, s.cards[id]));
/** Of these attackers, the ones that tap (all but vigilance): the `tap` list of BEGIN_COMBAT, ATTACK and DECLARE_ATTACK. */
export const attackTaps = (s, db, ids) => ids.filter(id => s.cards[id] && !vigilant(s, db, s.cards[id]));
/** "All attack": every untapped Horde creature not attacking yet, sick or not (a card let them), but no defenders. */
export const allAttackers = (s, db) => s.zones.battlefield.filter(id => {
  const c = s.cards[id];
  return c.creature && !c.tapped && !c.attacking && !defender(s, db, c);
});
/** The Horde creatures that could block the Survivors' attack. */
export const hordeBlockers = s => s.zones.battlefield.filter(id => s.cards[id].creature && !s.cards[id].tapped);
/** A Survivor creature that may be marked to attack the Horde. */
export function survivorCanAttack(s, db, c) {
  return !!c.creature && !c.tapped && !summoningSick(s, db, c) && !defender(s, db, c);
}

// Lane on a Survivor's board: the player's choice, else by the face that's up.
export function autoLane(db, c) {
  if (isFaceDown(db, c)) return 'cre';                    // a face-down permanent is a creature
  const t = face(db, c).type || '';
  return /\bCreature\b/.test(t) || (!t && c.creature) ? 'cre' : /\bLand\b/.test(t) ? 'land' : 'oth';
}

export const isWalker = (db, c) => /\bPlaneswalker\b/.test(face(db, c).type || '');

/* ---------- what other cards give: bonuses and haste (their text: cardtext.js) ---------- */
// How many of the counters a per-counter bonus counts are on `c`.
const countOn = (c, per) => {
  const n = c.counters || 0, k = c.marks || 0;
  return per === 'plus' ? Math.max(0, n) : per === 'minus' ? Math.max(0, -n) : per === 'mark' ? k : Math.abs(n) + k;
};
/** The bonuses read from the face a card shows. */
export const readBoosts = (db, c) => { const f = face(db, c); return boosts(f.text, f.name); };
// An "entering" ability only reaches creatures that came in after its card: an earlier turn, or further along the same board.
function cameAfter(zs, src, c) {
  if ((src.enteredS ?? 0) < (c.enteredS ?? 0) || (src.enteredTurn ?? 0) < (c.enteredTurn ?? 0)) return true;
  const i = zs.battlefield.indexOf(c.id);
  return i < 0 || zs.battlefield.indexOf(src.id) < i;
}
// What a static ability of `src` counts, or whether it applies now. Counting can look at power and keywords ("as long as you control a
// creature with power 4 or greater"), which ask for these abilities again: one being worked out adds nothing to itself, and after a few
// steps down they all stop.
const asking = new Set();
function ask(src, words, f, otherwise) {
  const key = src.id + '|' + words;
  if (asking.has(key) || asking.size > 3) return otherwise;
  asking.add(key);
  try { return f({ ref: src.ref, owner: src.owner, srcs: [src.id] }) ?? otherwise; } finally { asking.delete(key); }
}
const counted = (s, db, src, words) => ask(src, words, item => count(s, db, item, words), 0);
const applies = (s, db, src, b) => !b.cond || ask(src, b.cond, item => holds(s, db, item, b.cond), false) === true;
const NONE_GIVEN = Object.freeze(new Map());
// Whether a creature is of the type or color chosen for `src` (CHOOSE: src.chosen).
const isChosen = (db, src, c, f) => !!src.chosen && fits(db, c, f, [[COLOR_LETTER[src.chosen] ? ['color', COLOR_LETTER[src.chosen]] : ['sub', src.chosen, src.chosen]]]);
const vanilla = (s, db, c, f) => !(f.text || '').replace(/\([^)]*\)/g, '').trim() && !c.eot?.kw?.length && !kwsGiven(s, db, c).size;
/** Whether creature `c` is within the limits of group `b` of card `src` (cardtext.js parseWho; `reaches` checks the rest). `own`: a keyword counts only if
 *  no other card gives it, as the keywords cards give are being worked out. */
export const limits = (s, db, src, c, f, b, own = false) => (!b.turn || survivorsTurn(s) === !!src.owner) && (!b.attacking || !!c.attacking) && (!b.plus || c.counters > 0)
  && (!b.chosen || isChosen(db, src, c, f)) && (!b.has || kwState(s, db, c, b.has, own ? NONE_GIVEN : undefined).on) && (!b.plain || vanilla(s, db, c, f))
  && (!b.pt || ask(src, `${c.id} ${b.pt.what}`, () => { const v = b.pt.what === 'm' ? db[c.ref]?.cmc || 0 : power(s, db, c)[b.pt.what]; return b.pt.op === 'less' ? v <= b.pt.n : v >= b.pt.n; }, false));
/** The keywords other cards in play (or its own conditional text) give creature `c`: keyword → the name of the card. */
export function kwsGiven(s, db, c) {
  if (!c || !s.zones || !s.cards || !homeOf(s, c)?.battlefield.includes(c.id)) return NONE_GIVEN;
  const cre = isCreatureNow(db, c), f = face(db, c), out = new Map();
  for (const zs of sidesOf(s)) for (const id of zs.battlefield) {
    const src = s.cards[id];
    const sf = src && face(db, src);
    if (src) for (const g of kwGrants(sf.text, sf.name)) {
      if (out.has(g.kw) || (!cre && !g.any)) continue;
      if ((g.attached ? src.attachedTo === c.id : reaches(db, src, c, f, g) && (!g.entering || cameAfter(zs, src, c))) && limits(s, db, src, c, f, g, true) && applies(s, db, src, g)) out.set(g.kw, src.name);
    }
  }
  return out;
}
/** What a battlefield card gives: its text's boosts, unless its own setting (BOOST: c.boost) says otherwise. */
export function givenBy(db, c) {
  if (c.boost === 'none') return NO_BOOSTS;
  const d = db[c.ref];
  if (!d) return NO_BOOSTS;
  // Counted on this card: worked out now, with the count in `n`. Counted on each creature: textBonus does it.
  const now = b => { if (b.on !== 'src') return b; const n = countOn(c, b.per), r = { ...b, p: b.p * n, t: b.t * n, n }; delete r.per; delete r.on; return r; };
  const own = readBoosts(db, c);
  if (c.boost === 'all' || c.boost === 'other') return [now({ ...setBy(own), other: c.boost === 'other', who: 'you', filter: null })];
  return own.map(now);
}
// The numbers a card's own setting gives: its text's (per counter too), else +1/+1.
const setBy = own => { const b = own.find(x => !x.self) || own.nums; return b ? { p: b.p, t: b.t, ...(b.per && { per: b.per, on: b.on }), ...(b.count && { count: b.count }), ...(b.mates && { mates: b.mates }) } : { p: 1, t: 1 }; };
/** The +N/+N a card's own setting would give ("all"/"other"): its text's numbers if any, else +1/+1. */
export const boostValues = (db, c) => setBy(readBoosts(db, c));
export const sidesOf = s => [s.zones, ...Object.values(s.seats || {}).map(x => x.zones)];
// Whether creature `c` (on the table, face `f`) is one of the things a boost names.
function fits(db, c, f, filter) {
  if (!filter) return true;
  const type = (f.type || '').toLowerCase(), subs = (type.split('—')[1] || '').split(/\s+/);
  const changeling = filter.some(alt => alt.some(a => a[0] === 'sub')) && hasKw(db, c, 'changeling');
  return filter.some(alt => alt.every(a => {
    switch (a[0]) {
      case 'sub': return changeling || subs.includes(a[1]) || subs.includes(a[2]);
      case 'token': return !!c.token;
      case 'nontoken': return !c.token;
      case 'commander': return !!c.commander;
      case 'not': return !fits(db, c, f, [[a[1]]]);
      case 'color': return a[1] ? !!f.colors?.includes(a[1]) : f.colors?.length === 0;
      default: return new RegExp(`\\b${a[1]}\\b`).test(type.split('—')[0]);
    }
  }));
}
// Whether the subject `b` of card `src` covers creature `c` (face `f`).
export const reaches = (db, src, c, f, b) => !(b.self && src.id !== c.id) && !(b.other && src.id === c.id)
  && !(b.who === 'you' ? (src.owner || '') !== (c.owner || '') : b.who === 'opp' && !src.owner === !c.owner)
  && fits(db, c, f, b.filter);
const kindsOf = f => ((f.type || '').toLowerCase().split('—')[1] || '').trim().split(/\s+/).filter(Boolean);
// How many other creatures have its name, or share a creature type with it: on the side of `src` ('you') or everywhere.
function mates(s, db, src, c, { by, who }) {
  const f = face(db, c), mine = kindsOf(f).map(w => ['sub', w, w]), all = hasKw(db, c, 'changeling');
  const alike = (o, g) => (by === 'name' ? !!f.name && g.name === f.name : all ? kindsOf(g).length > 0 || hasKw(db, o, 'changeling') : mine.length > 0 && fits(db, o, g, mine.map(a => [a])));
  return sidesOf(s).flatMap(zs => zs.battlefield).filter(id => { const o = s.cards[id]; return o && id !== c.id && isCreatureNow(db, o) && (who === 'all' || (o.owner || '') === (src.owner || '')) && alike(o, face(db, o)); }).length;
}
/** What the battlefield's permanents give creature `c` by their text (or their BOOST setting):
 * { p, t, from: [names], parts: [{ p, t, name }] }. Side: 'you' is the same controller (the Horde has none),
 * 'opp' the other side (the Horde's opponents are the Survivors and the other way round), 'all' everyone.
 * No cache: each call walks the battlefields (boosts() is cached per text), so it can't go stale. */
export function textBonus(s, db, c) {
  const r = { p: 0, t: 0, from: [], parts: [] };
  if (!c || !s.zones || !homeOf(s, c)?.battlefield.includes(c.id) || !isCreatureNow(db, c)) return r;
  const f = face(db, c);
  for (const zs of sidesOf(s)) for (const id of zs.battlefield) {
    const src = s.cards[id];
    if (!src) continue;
    for (const b of givenBy(db, src)) {
      if ((b.attached ? src.attachedTo !== c.id : !reaches(db, src, c, f, b)) || !limits(s, db, src, c, f, b)) continue;
      if (!applies(s, db, src, b)) continue;
      const k = b.per ? countOn(c, b.per) : b.count ? counted(s, db, src, b.count) : b.mates ? mates(s, db, src, c, b.mates) : 1, p = b.p * k, t = b.t * k;
      if (!p && !t) continue;                                // no counters yet
      r.p += p; r.t += t; r.parts.push({ p, t, name: src.name });
      if (!r.from.includes(src.name)) r.from.push(src.name);
    }
  }
  return r;
}
/** Everything that adds to a creature's printed power/toughness: counters, the Horde bonus or the Survivor's own
 * modifier, and other cards' text. */
export function ptBonus(s, db, c) {
  const k = c.counters || 0, side = c.owner ? seatOf(s, c.owner)?.mod : null, a = s.anthem || 0;
  const tb = textBonus(s, db, c), e = c.eot;
  return { p: k + (c.owner ? side?.p || 0 : a) + tb.p + (e?.p || 0), t: k + (c.owner ? side?.t || 0 : a) + tb.t + (e?.t || 0) };
}
/** The bonuses on a creature in words, for its hover preview: [{ p, t, label }]. */
export function bonusParts(s, db, c) {
  const out = [], mod = c.owner && seatOf(s, c.owner)?.mod;
  if (!c.owner && s.anthem) out.push({ p: s.anthem, t: s.anthem, label: 'Horde bonus' });
  if (mod && (mod.p || mod.t)) out.push({ p: mod.p || 0, t: mod.t || 0, label: 'your modifier' });
  if (c.eot?.p || c.eot?.t) out.push({ p: c.eot.p, t: c.eot.t, label: 'until end of turn' });
  for (const x of textBonus(s, db, c).parts) out.push({ p: x.p, t: x.t, label: `from ${x.name}` });
  return out;
}

// Power and toughness with +1/+1 counters, the Horde bonus or the Survivor's modifier, and other cards' text.
export function power(s, db, c) {
  const d = face(db, c);
  let p = parseInt(d.power), t = parseInt(d.toughness);
  const b = ptBonus(s, db, c);
  if (/\*/.test(`${d.power}${d.toughness}`)) {             // "its power is equal to the number of…"
    const star = starValues(d.text, d.name), n = w => counted(s, db, c, w);
    if (star.p && /\*/.test(d.power)) p = n(star.p);
    if (star.t && /\*/.test(d.toughness)) t = n(star.t) + (star.plus || 0);
  }
  return { p: (isNaN(p) ? 0 : p) + b.p, t: (isNaN(t) ? 0 : t) + b.t, raw: d.power != null };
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
  const sides = sidesOf(s);
  // A lord leaving or arriving, or a changed modifier, can take a creature's toughness to 0: only then is it worth comparing.
  const gives = st => sidesOf(st).some(zs => zs.battlefield.some(id => st.cards[id] && givenBy(db, st.cards[id]).length));
  const mods = st => Object.values(st.seats || {}).map(x => `${x.id}:${x.mod?.p || 0}/${x.mod?.t || 0}`).join();
  const shifts = prev !== s && (mods(prev) !== mods(s) || gives(prev) || gives(s));
  for (const zs of sides) for (const id of zs.battlefield) {
    const c = s.cards[id], was = prev.cards[id];
    if (!c) continue;
    if (!was || zoneOf(prev, id) !== 'battlefield') {
      const e = entryCounters(s, db, c);
      if (e?.unknown) { unknown.push(id); continue; }
      if (e?.n) counters.push([id, e.n]);
      const printed = parseInt(face(db, c).toughness);
      if ((e || printed > 0) && noToughness(s, db, c, e?.n || 0)) die.push(id);
    } else if ((was.counters !== c.counters || (was.eot?.t || 0) !== (c.eot?.t || 0) || !!was.flipped !== !!c.flipped || (!c.owner && prev.anthem !== s.anthem) || (shifts && power(prev, db, was).t > 0)) && noToughness(s, db, c)) die.push(id);
  }
  return { counters, die, unknown };
}

/** Cards that entered with this action and say they enter tapped "unless…" or "if…": [{ id, tapped }], `tapped` null when the table can't tell.
 * Looked at without the cards that came in: a Forest isn't there yet as it enters. */
export function entersTappedWhen(prev, s, db) {
  const was = new Set(sidesOf(prev).flatMap(zs => zs.battlefield)), came = [];
  for (const zs of sidesOf(s)) for (const id of zs.battlefield) {
    const c = s.cards[id], f = c && !was.has(id) && !c.tapped && face(db, c), r = f && entersTappedIf(f.text, f.name);
    if (r) came.push({ c, r });
  }
  if (!came.length) return [];
  const there = zs => ({ ...zs, battlefield: zs.battlefield.filter(id => was.has(id)) });
  const st = { ...s, zones: there(s.zones), seats: Object.fromEntries(Object.entries(s.seats || {}).map(([k, x]) => [k, { ...x, zones: there(x.zones) }])) };
  return came.map(({ c, r }) => { const so = holds(st, db, { ref: c.ref, owner: c.owner, srcs: [c.id] }, r.words); return { id: c.id, tapped: so === null ? null : so !== r.unless }; });
}
/** The cards that entered a battlefield untapped with this action (`prev` → `s`) and that a card already there makes enter tapped
 * (Kinjalli's Sunwing), haste or not, or that say so themselves (a Guildgate, a Castle without its Forest): a map of that card's name → [ids]. */
export function entersTapped(prev, s, db) {
  const out = new Map(), rules = [];
  for (const zs of sidesOf(prev)) for (const id of zs.battlefield) {
    const src = prev.cards[id];
    if (src && db[src.ref]) for (const r of entersTappedRules(face(db, src).text)) rules.push({ ...r, src });
  }
  const is = (c, type, { type: want, word }) => (want === 'permanent' || (want === 'creature' ? isCreatureNow(db, c) : new RegExp(`\\b${want}\\b`).test(type)))
    && (!word || (word === 'nonbasic' ? !/\bbasic\b/.test(type) : word.startsWith('non-') ? !type.includes(word.slice(4)) : new RegExp(`\\b${word}\\b`).test(type)));
  const was = new Set(sidesOf(prev).flatMap(zs => zs.battlefield)), own = new Set(entersTappedWhen(prev, s, db).filter(x => x.tapped).map(x => x.id));
  for (const zs of sidesOf(s)) for (const id of zs.battlefield) {
    const c = s.cards[id];
    if (!c || c.tapped || was.has(id)) continue;
    const type = (face(db, c).type || '').toLowerCase();
    const r = rules.find(x => (x.who === 'all' || (x.who === 'you' ? (x.src.owner || '') === (c.owner || '') : !x.src.owner !== !c.owner)) && is(c, type, x));
    const f = face(db, c), by = r ? r.src.name : own.has(id) || selfEntersTapped(f.text, f.name) ? c.name : null;
    if (by !== null) out.set(by, [...out.get(by) || [], id]);
  }
  return out;
}

/** A card's level or station, for its badge and menu (levels.js levelOf), or null. */
export const levelShown = (db, c) => (isFaceDown(db, c) ? null : levelOf(printed(db, c), c));
/** Its badge for any-kind counters and levels: "Level 2", "◆ 5/7", "◆ 3". */
export function marksText(db, c) {
  const l = levelShown(db, c);
  if (l?.kind === 'class') return [`Level ${l.now}`, c.marks ? '◆ ' + c.marks : ''].filter(Boolean).join(' · ');
  return l ? `◆ ${l.now}${l.next ? '/' + l.next : ''}` : c.marks ? '◆ ' + c.marks : '';
}
// "As long as this Vehicle has three or more fire counters on it, it's an artifact creature": the words of the condition, or null.
const CREATURE_WHILE = /^As long as (.+), (?:it's|it is|this [a-z]+ is) an? (?:artifact )?creature\b/im;
const creatureWhile = f => (f.text || '').replace(/[’‘]/g, "'").match(CREATURE_WHILE)?.[1].replace(/\bthis (?:vehicle|artifact|permanent|enchantment|land)\b/gi, '~').toLowerCase() ?? null;
// Whether a card that isn't printed as a creature is one now: undefined when it has nothing that says so, or the table can't tell.
function creatureNow(s, db, c) {
  const f = printed(db, c), cond = creatureWhile(f);
  return charged(f, c) ?? (cond ? ask(c, cond, item => holds(s, db, item, cond), null) ?? undefined : undefined);
}
/** Those that become creatures, or stop being ones, as the table is now: Station cards, and "as long as…": [{ ids, v }] for ANIMATE. */
export function animated(s, db) {
  const on = [], off = [];
  for (const zs of sidesOf(s)) for (const id of zs.battlefield) {
    const c = s.cards[id], now = c && !isFaceDown(db, c) ? creatureNow(s, db, c) : undefined;
    if (now === true && (!c.creature || c.anim === 'eot')) on.push(id); else if (now === false && c.anim === true) off.push(id);
  }
  return [[on, true], [off, false]].filter(([ids]) => ids.length).map(([ids, v]) => ({ ids, v }));
}

/* ---------- Sagas ---------- */
/** The Sagas that get a lore counter with this action (`prev` → `s`): as they enter, and as their side's first main phase begins
 * (the Survivors' starts with their turn, the Horde's once it has cast its cards: not for a Saga among them). */
export function lore(prev, s, db) {
  const was = new Set(sidesOf(prev).flatMap(zs => zs.battlefield)), mine = (s.sTurn || 1) > (prev.sTurn || 1), theirs = s.phase === 'main' && prev.phase !== 'main';
  return sidesOf(s).flatMap(zs => zs.battlefield).filter(id => {
    const c = s.cards[id];
    if (!c || isFaceDown(db, c) || !/\bSaga\b/.test(face(db, c).type || '')) return false;
    return !was.has(id) || (c.owner ? mine : theirs && (c.enteredTurn ?? 0) < s.turn);
  });
}

/* ---------- "as this enters, choose a creature type" (CHOOSE) ---------- */
/** What a card asks to choose as it enters: 'type', 'color' or null. Only when its text then uses it. */
export function asksFor(db, c) {
  const t = isFaceDown(db, c) ? '' : face(db, c).text || '', m = t.match(/\benters(?: the battlefield)?,[^.]*\bchoose an? (creature type|color)\b/i);
  return m && /\bchosen\b/i.test(t) ? m[1].toLowerCase() === 'color' ? 'color' : 'type' : null;
}
/** The creature types, or colors, among a side's cards wherever they are, the most common first. */
export function kindsIn(s, db, owner, what) {
  const n = new Map(), add = w => n.set(w, (n.get(w) || 0) + 1);
  for (const c of Object.values(s.cards)) {
    const f = db[c.ref];
    if ((c.owner || '') !== (owner || '') || !f || !/\bCreature\b/.test(f.type || '')) continue;
    if (what === 'type') kindsOf({ type: f.type.split(' // ')[0] }).forEach(add); else for (const w in COLOR_LETTER) if (f.colors?.includes(COLOR_LETTER[w])) add(w);
  }
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(x => x[0]);
}
/** What to choose for the cards that just entered (`prev` → `s`): the most common among their side's cards. Their players can change it. */
export function choices(prev, s, db) {
  const was = new Set(sidesOf(prev).flatMap(zs => zs.battlefield)), out = [];
  for (const id of sidesOf(s).flatMap(zs => zs.battlefield)) {
    const c = s.cards[id], what = c && !was.has(id) && !c.chosen && asksFor(db, c), word = what && kindsIn(s, db, c.owner, what)[0];
    if (word) out.push({ id, word });
  }
  return out;
}

/* ---------- the end of the Survivors' turn: hands ---------- */
export const HAND_MAX = 7;
/** How many cards Survivor `seatId` may keep at the end of the turn: 7, unless cards on the table (or their own setting) say otherwise. */
export function maxHand(s, db, seatId) {
  if (s.seats?.[seatId]?.noHandLimit) return Infinity;
  let max = HAND_MAX, by = 0;
  for (const zs of sidesOf(s)) for (const id of zs.battlefield) {
    const c = s.cards[id];
    if (!c || !db[c.ref]) continue;
    for (const l of handLimits(face(db, c).text)) {
      if (l.who === 'you' ? c.owner !== seatId : l.who === 'opp' && c.owner) continue;         // the Survivors aren't each other's opponents
      if (l.none) return Infinity;
      if (l.set !== undefined) max = l.set; else by += l.by;
    }
  }
  return Math.max(0, max + by);
}
/** The Survivors who must discard before the turn ends: [{ seat, n }]. */
export const handsOver = (s, db) => Object.keys(s.seats || {}).map(seat => ({ seat, n: s.seats[seat].zones.hand.length - maxHand(s, db, seat) })).filter(x => x.n > 0);
