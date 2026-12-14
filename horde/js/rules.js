// Card rules that need Scryfall data (`db`, keyed by card ref) but no DOM: faces, keywords,
// power/toughness and combat. Pure functions, so the tests in test/ can run them in Node.
import { blockersOf, homeOf, seatOf, survivorSick, survivorsTurn, zoneOf } from './game.js';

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
 * 'text' (its card text; a face-down card has none). The last change wins: a side change clears card switches.
 * Haste can also come from the Horde deck's rule ('rule') or another card ('other', with its name in `by`). */
export function kwState(s, db, c, kw) {
  const f = c?.kw?.[kw];
  if (typeof f === 'boolean') return { on: f, from: 'card' };
  const v = sideKw(s, c?.owner, kw);
  if (v !== null) return { on: v, from: 'side' };
  // A Horde deck's "d" flag (walls, Eldrazi Spawn…) counts as printed Defender, so the switches reach it too.
  if (hasKw(db, c, kw) || (kw === 'defender' && !!c?.cantAttack)) return { on: true, from: 'text' };
  if (kw === 'haste' && c) {
    const rule = s.deck?.haste;
    if (!c.owner && (rule === 'all' || (rule === 'tokens' && c.token))) return { on: true, from: 'rule' };
    const by = hasteFrom(s, db, c);
    if (by) return { on: true, from: 'other', by };
  }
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
/** Of these attackers, the ones that tap (all but vigilance): the `tap` list of BEGIN_COMBAT, ATTACK and SURVIVOR_ATTACK. */
export const attackTaps = (s, db, ids) => ids.filter(id => s.cards[id] && !vigilant(s, db, s.cards[id]));
/** "All attack": every untapped Horde creature not attacking yet, sick or not (a card let them), but no defenders. */
export const allAttackers = (s, db) => s.zones.battlefield.filter(id => {
  const c = s.cards[id];
  return c.creature && !c.tapped && !c.attacking && !defender(s, db, c);
});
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

/* ---------- static +N/+N from card text ("Other Zombies you control get +1/+1") ---------- */
// boosts(text) lists the bonuses a card's text gives while it's on the battlefield:
// [{ p, t, other, who: 'you'|'all'|'opp', filter }]. `other`: not itself. `filter`: null (any creature) or a list
// of alternatives, each a list of atoms that must all hold: ['sub', typed, singular], ['token'], ['nontoken'],
// ['color', 'W'], ['type', 'artifact'], ['super', 'legendary']. Only plain, permanent statements count: anything
// conditional, timed, counted ("for each", X), triggered or activated, or about a qualifier it doesn't understand is skipped.
const NO_BOOSTS = Object.freeze([]);
const boostCache = new Map();
const COLOR_LETTER = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const IRREGULAR = { wolves: 'wolf', elves: 'elf', dwarves: 'dwarf', werewolves: 'werewolf', allies: 'ally', mice: 'mouse', halflings: 'halfling' };
const KEEP_IE = new Set(['zombies', 'faeries', 'pixies']);
// Words that qualify a group in ways the table can't judge (or that aren't creature types).
const NOT_TYPE = new Set(('attacking blocking tapped untapped enchanted equipped fortified chosen target another this that it its each with without who which having has have ' +
  'of the a an and or your their you opponent opponents other basic face-down land lands permanent permanents planeswalker planeswalkers spell spells card cards player players').split(' '));
export const singular = w => IRREGULAR[w] || (/ies$/.test(w) ? (KEEP_IE.has(w) ? w.slice(0, -1) : w.slice(0, -3) + 'y')
  : /(?:x|ch|sh|ss)es$/.test(w) ? w.slice(0, -2) : /s$/.test(w) && !/(?:ss|us)$/.test(w) ? w.slice(0, -1) : w);
// "zombie creatures", "creature tokens", "humans and zombies", "white creatures" → alternatives (see above), or null if not understood.
function parseFilter(np) {
  const alts = [];
  for (const part of np.split(/,? and |,? or |, /)) {
    const atoms = [];
    for (const w of part.trim().split(/\s+/)) {
      if (/^creatures?$/.test(w)) continue;
      if (/^tokens?$/.test(w)) atoms.push(['token']);
      else if (w === 'nontoken') atoms.push(['nontoken']);
      else if (w === 'legendary') atoms.push(['super', 'legendary']);
      else if (w === 'artifact' || w === 'enchantment') atoms.push(['type', w]);
      else if (COLOR_LETTER[w]) atoms.push(['color', COLOR_LETTER[w]]);
      else if (!/^[a-z]+$/.test(w) || NOT_TYPE.has(w) || w.startsWith('non')) return null;
      else atoms.push(['sub', w, singular(w)]);
    }
    if (!atoms.length && !/creature/.test(part)) return null;
    alts.push(atoms);
  }
  return alts.some(a => !a.length) ? undefined : alts;       // undefined: any creature
}
// One subject ("other zombie creatures you control") → { other, who, filter }, or null.
function parseSubject(h) {
  let other = false;
  const q = h.match(/^(each other|all other|other|all|each)\s+/);
  if (q) { other = /other/.test(q[1]); h = h.slice(q[0].length); }
  const th = h.match(/^creatures?(?: (you control|your opponents control))? that'?s? (?:an? )?(.+)$/) || h.match(/^creatures?(?: (you control|your opponents control))? that is (?:an? )?(.+)$/);
  if (th) {
    const alts = th[2].split(/,? or (?:an? )?|, (?:an? )?/).map(w => /^[a-z]+$/.test(w) && !NOT_TYPE.has(w) ? [['sub', w, singular(w)]] : null);
    return alts.includes(null) ? null : { other, who: th[1] === 'you control' ? 'you' : th[1] ? 'opp' : 'all', filter: alts };
  }
  let who = null;
  const ctl = h.match(/\s+(you control|your opponents control|an opponent controls|opponents control)$/);
  if (ctl) { who = ctl[1] === 'you control' ? 'you' : 'opp'; h = h.slice(0, ctl.index); }
  else if (!q && !/s$/.test(h)) return null;                   // a lone singular ("this creature", "it") isn't a group
  const f = parseFilter(h);
  return f === null ? null : { other, who: who || 'all', filter: f || null };
}
// "… for each +1/+1 counter on this creature" (Joraga Warcaller): `per` is what is counted ('plus', 'minus', 'mark' for any
// named counter, 'any') and `on` where: 'src' (the card giving it) or 'each' (each creature that gets it: "on it").
// `self`: the card itself ("This creature gets…"). Returns the line without that part, or null if there is none.
const PER = /(?:,? where x is (?:equal to )?the number of| for each) (?:([+-]1\/[+-]1|[a-z]+) )?counters? on (~|it|them)(?= and\b|$)/;
function splitPer(l, names) {
  for (const n of names) l = l.split(n).join('~');
  l = l.replace(/^[^—:]{1,40} — /, '').replace(/\bthis (?:creature|permanent|artifact|enchantment|land|token|vehicle)\b/g, '~');
  const m = l.match(PER);
  if (!m || m[1] === 'loyalty') return null;
  const per = !m[1] ? 'any' : m[1] === '+1/+1' ? 'plus' : m[1] === '-1/-1' ? 'minus' : /^[a-z]+$/.test(m[1]) ? 'mark' : null;
  if (!per) return null;
  l = l.replace(PER, '').replace(' of the chosen type', ' of that type').replace(/([+-])x\b/g, '$11');
  return { l, per, on: m[2] === '~' || /^~ /.test(l) ? 'src' : 'each' };
}
const countOn = (c, per) => {
  const n = c.counters || 0, k = c.marks || 0;
  return per === 'plus' ? Math.max(0, n) : per === 'minus' ? Math.max(0, -n) : per === 'mark' ? k : Math.abs(n) + k;
};
function parseBoosts(text, name) {
  const out = [], names = name ? [...new Set([name, name.split(',')[0]])].map(x => x.toLowerCase()) : [];
  const t = text.replace(/\([^)]*\)/g, '').replace(/"[^"]*"/g, '').replace(/[−–]/g, '-').replace(/[’]/g, "'");
  for (const line of t.split(/\n|(?<=[.!?])\s+/)) {
    let l = line.trim().replace(/\.$/, '').toLowerCase();
    const per = splitPer(l, names);
    if (per) l = per.l;
    if (!l || /^(when|whenever|at|if|as|during|until|you may)\b|:|\b(until|as long as|for each|during|unless|where|equal to|number of|instead|chosen|target|if)\b|\bx\b/.test(l)) continue;
    const m = l.match(/^(.+?)\s+gets?\s+([+-]\d+)\/([+-]\d+)\b(.*)$/);
    if (!m || !/^(?:and\b.*|,.*)?$/.test(m[4].trim())) continue;
    const cnt = per ? { per: per.per, on: per.on } : {};
    if (per && m[1] === '~') { out.push({ p: +m[2], t: +m[3], self: true, other: false, who: 'you', filter: null, ...cnt }); continue; }
    const subs = m[1].split(/(?<=\bcontrols?) and /).map(parseSubject);
    // Who gets it isn't understood ("of the chosen type"): its numbers are still right for the card's own setting (BOOST).
    if (subs.includes(null)) { if (per?.on === 'src') out.nums ||= { p: +m[2], t: +m[3], ...cnt }; continue; }
    for (const x of subs) out.push({ p: +m[2], t: +m[3], ...x, ...cnt });
  }
  return out.length || out.nums ? out : NO_BOOSTS;
}
/** `name`: the card's, so "counter on Kangee" is read as "on this creature". */
export function boosts(text, name = '') {
  if (!text) return NO_BOOSTS;
  const key = name + '\0' + text;
  let r = boostCache.get(key);
  if (!r) boostCache.set(key, r = parseBoosts(text, name));
  return r;
}
/** The bonuses read from the face a card shows. */
export const readBoosts = (db, c) => { const f = face(db, c); return boosts(f.text, f.name); };
/* ---------- haste from other cards ("Creatures you control have haste") ---------- */
// hasteGrants(text) lists who a card gives haste while it's on the battlefield: boosts() subjects ({ other, who, filter }),
// { attached: true } (Equipment, Auras), or with `entering` ("Whenever a creature you control enters, it gains haste").
// As with boosts, conditional, activated and one-shot text is skipped: the Haste switches cover those.
const hasteCache = new Map();
function parseHaste(text) {
  const out = [];
  const t = text.replace(/\([^)]*\)/g, '').replace(/"[^"]*"/g, '').replace(/[’]/g, "'");
  for (const line of t.split(/\n|(?<=[.!?])\s+/)) {
    const l = line.trim().replace(/\.$/, '').toLowerCase();
    if (!/\bhaste\b/.test(l) || /:|\b(if|unless|as long as|may|pay|instead|chosen|target|loses?|during)\b/.test(l)) continue;
    const e = l.match(/^whenever (.+?) enters?(?: the battlefield)?( under your control)?, (?:it|they|that creature|those creatures)\b.*\bgains? (?:.+ )?haste\b/);
    if (e) {
      const h = e[1].replace(/^.+ or another /, 'each ').replace(/^another /, 'each other ').replace(/^one or more (other )?/, 'all $1').replace(/^an? /, 'each ');
      const x = parseSubject(h + (e[2] ? ' you control' : ''));
      if (x) out.push({ ...x, entering: true });
      continue;
    }
    const m = l.match(/^(.+?) (?:gets? [+-]\d+\/[+-]\d+,? and )?(?:has|have) (?:.+ )?haste\b/);
    if (!m || /^(when|whenever|at|until)\b/.test(l)) continue;
    if (/^(equipped|enchanted) creature$/.test(m[1])) { out.push({ attached: true }); continue; }
    const subs = m[1].split(/(?<=\bcontrols?) and /).map(parseSubject);
    if (!subs.includes(null)) out.push(...subs);
  }
  return out;
}
export function hasteGrants(text) {
  if (!text || !/haste/i.test(text)) return NO_BOOSTS;
  let r = hasteCache.get(text);
  if (!r) hasteCache.set(text, r = parseHaste(text));
  return r;
}
// An "entering" ability only reaches creatures that came in after its card: an earlier turn, or further along the same board.
function cameAfter(zs, src, c) {
  if ((src.enteredS ?? 0) < (c.enteredS ?? 0) || (src.enteredTurn ?? 0) < (c.enteredTurn ?? 0)) return true;
  const i = zs.battlefield.indexOf(c.id);
  return i < 0 || zs.battlefield.indexOf(src.id) < i;
}
/** The name of a card in play that gives creature `c` haste, or null. */
export function hasteFrom(s, db, c) {
  if (!s.zones || !s.cards || !homeOf(s, c)?.battlefield.includes(c.id) || !isCreatureNow(db, c)) return null;
  const f = face(db, c);
  for (const zs of sidesOf(s)) for (const id of zs.battlefield) {
    const src = s.cards[id];
    if (src) for (const g of hasteGrants(face(db, src).text)) {
      if (g.attached ? src.attachedTo === c.id : reaches(db, src, c, f, g) && (!g.entering || cameAfter(zs, src, c))) return src.name;
    }
  }
  return null;
}
const fmtPT = (p, t) => `${p < 0 ? '-' : '+'}${Math.abs(p)}/${t < 0 ? '-' : '+'}${Math.abs(t)}`;
export const signedPT = fmtPT;
const cap = w => w[0].toUpperCase() + w.slice(1);
/** A bonus in words: "+1/+1 to other Zombies you control". */
export function describeBoost(b) {
  const atom = a => a[0] === 'sub' ? cap(a[1]) : a[0] === 'token' ? 'tokens' : a[0] === 'nontoken' ? 'nontoken creatures' : a[0] === 'color' ? Object.keys(COLOR_LETTER).find(k => COLOR_LETTER[k] === a[1]) : a[1];
  const per = b.n !== undefined ? ` (${b.n} counter${b.n === 1 ? '' : 's'})`
    : b.per ? ` for each ${{ plus: '+1/+1 counter', minus: '−1/−1 counter' }[b.per] || 'counter'} on it` : '';
  if (b.self) return `${fmtPT(b.p, b.t)} to itself${per}`;
  const what = b.filter ? b.filter.map(alt => alt.map(atom).join(' ')).join(' and ') : 'creatures';
  return `${fmtPT(b.p, b.t)} to ${b.other ? 'other ' : ''}${what}${b.who === 'you' ? ' you control' : b.who === 'opp' ? ' your opponents control' : ''}${per}`;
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
const setBy = own => { const b = own.find(x => !x.self) || own.nums; return b ? { p: b.p, t: b.t, ...(b.per && { per: b.per, on: b.on }) } : { p: 1, t: 1 }; };
/** The +N/+N a card's own setting would give ("all"/"other"): its text's numbers if any, else +1/+1. */
export const boostValues = (db, c) => setBy(readBoosts(db, c));
const sidesOf = s => [s.zones, ...Object.values(s.seats || {}).map(x => x.zones)];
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
      case 'color': return !!f.colors?.includes(a[1]);
      default: return new RegExp(`\\b${a[1]}\\b`).test(type.split('—')[0]);
    }
  }));
}
// Whether the subject `b` of card `src` covers creature `c` (face `f`).
const reaches = (db, src, c, f, b) => !(b.self && src.id !== c.id) && !(b.other && src.id === c.id)
  && !(b.who === 'you' ? (src.owner || '') !== (c.owner || '') : b.who === 'opp' && !src.owner === !c.owner)
  && fits(db, c, f, b.filter);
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
      if (!reaches(db, src, c, f, b)) continue;
      const k = b.per ? countOn(c, b.per) : 1, p = b.p * k, t = b.t * k;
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
  const tb = textBonus(s, db, c);
  return { p: k + (c.owner ? side?.p || 0 : a) + tb.p, t: k + (c.owner ? side?.t || 0 : a) + tb.t };
}
/** The bonuses on a creature in words, for its hover preview: [{ p, t, label }]. */
export function bonusParts(s, db, c) {
  const out = [], mod = c.owner && seatOf(s, c.owner)?.mod;
  if (!c.owner && s.anthem) out.push({ p: s.anthem, t: s.anthem, label: 'Horde bonus' });
  if (mod && (mod.p || mod.t)) out.push({ p: mod.p || 0, t: mod.t || 0, label: 'your modifier' });
  for (const x of textBonus(s, db, c).parts) out.push({ p: x.p, t: x.t, label: `from ${x.name}` });
  return out;
}

// Power and toughness with +1/+1 counters, the Horde bonus or the Survivor's modifier, and other cards' text.
export function power(s, db, c) {
  const d = face(db, c);
  const p = parseInt(d.power), t = parseInt(d.toughness), b = ptBonus(s, db, c);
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
    } else if ((was.counters !== c.counters || !!was.flipped !== !!c.flipped || (!c.owner && prev.anthem !== s.anthem) || (shifts && power(prev, db, was).t > 0)) && noToughness(s, db, c)) die.push(id);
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
