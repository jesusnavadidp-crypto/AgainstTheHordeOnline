// Numbers in card text: printed ones, and counted ones ("the number of Zombies you control", "the greatest power among…").
// Reading gives a number, { x: 'words' } or null; count() turns the words into a number when the step is applied.
import { seatOf } from '../game.js';
import { face, isFaceDown, power, sidesOf } from '../rules.js';
import { COLOR_OF, NUMW } from './words.js';
import { parseGroup, select } from './groups.js';

/* ---------- numbers: a number, { x: 'words' } (counted when applied) or null (unknown) ---------- */
// "that many": the size of the step before it, whatever its sign.
const mag = n => (typeof n === 'number' ? Math.abs(n) : n?.x ? { x: n.x.replace(/^-1 times /, '') } : null);
export const neg = n => (typeof n === 'number' ? -n : n?.x ? { x: n.x.startsWith('-1 times ') ? n.x.slice(9) : '-1 times ' + n.x } : null);
// A printed amount: undefined when it isn't one this can read. `ctx.each`: "for each …" (one per thing counted).
export function amount(w, ctx) {
  w = w.toLowerCase();
  let v;
  if (/^that (many|much)$/.test(w)) { v = ctx.last === undefined ? { x: 'that many' } : mag(ctx.last); }      // (the damage dealt: item.amt)
  else if (w === 'x') v = ctx.where ? { x: ctx.where } : null;
  else if (/^\d+$/.test(w)) v = +w;
  else if (NUMW[w]) v = NUMW[w];
  else return undefined;
  if (!ctx.each || v === null || v === 0) return v;
  return typeof v === 'number' ? { x: (v === 1 ? '' : v + ' times ') + 'the number of ' + ctx.each } : undefined;
}
// "+2", "-x", "+x" in a +N/+N bonus.
export function bonus(w, ctx) {
  const sign = w[0] === '-' ? -1 : 1, v = amount(w.slice(1), ctx);
  return v === undefined ? undefined : sign < 0 ? neg(v) : v;
}

/* ---------- counting ("the number of Zombies you control") ---------- */
const ON_TABLE = / (?:on the battlefield|on the table|in play|all players control)$/;
const groupOf = w => { w = w.replace(ON_TABLE, ''); return parseGroup(/^(?:all|each|other)\b/.test(w) ? w : 'each ' + w); };
const MEASURE = { power: (s, db, c) => power(s, db, c).p, toughness: (s, db, c) => power(s, db, c).t, 'mana value': (s, db, c) => db[c.ref]?.cmc || 0 };
const PICK = [[/^(?:greatest|highest|largest)$/, v => Math.max(0, ...v)], [/^(?:least|lowest|smallest)$/, v => (v.length ? Math.min(...v) : 0)], [/^total$/, v => v.reduce((a, b) => a + b, 0)]];
export const ROLLED = /^(?:the|that) (?:result|number rolled|total|total of (?:those|the) (?:results|rolls))$/;
// What a number in a text can be: [pattern, (match, k) => the number, or null when it can't say]. The first that matches counts.
// k: { s, db, item, zs (the zones of the card's side), src (the card), again(words) }. New ones go here.
const TYPES = /\b(?:Artifact|Battle|Creature|Enchantment|Instant|Kindred|Land|Planeswalker|Sorcery|Tribal)\b/g;
const cardTypes = (db, cards) => new Set(cards.flatMap(c => (db[c?.ref]?.type || '').split(' // ')[0].match(TYPES) || []));
const numberOf = w => (/^\d+$/.test(w) ? +w : NUMW[w]);
const COUNTS = [
  [/^(-?\d+) times (.+)$/, (m, k) => { const v = k.again(m[2]); return v === null ? null : +m[1] * v; }],
  [/^(.+?) plus (.+)$/, (m, k) => { const [a, b] = m.slice(1).map(w => numberOf(w) ?? k.again(w)); return a === null || b === null ? null : a + b; }],
  [/^twice (.+)$/, (m, k) => { const v = k.again(m[1]); return v === null ? null : 2 * v; }],
  [/^half (.+?),? rounded (down|up)$/, (m, k) => { const v = k.again(m[1]); return v === null ? null : m[2] === 'down' ? Math.floor(v / 2) : Math.ceil(v / 2); }],
  // "the greatest power among creatures you control", "the total mana value of artifacts you control"
  [/^(?:the )?(greatest|highest|largest|least|lowest|smallest|total) (power|toughness|mana value) (?:among|of) (.+)$/, (m, { s, db, item }) => {
    const g = groupOf(m[3]);
    return g && PICK.find(([re]) => re.test(m[1]))[1](select(s, db, item, g).map(id => MEASURE[m[2]](s, db, s.cards[id])));
  }],
  // What the die rolled on the way here showed (a ROLL of this item's; before it, steps.js says it waits).
  [ROLLED, (m, { item }) => item.roll ?? null],
  [/^that many$/, (m, { item }) => item.amt ?? null],
  [/^(?:~|~'s|its|this creature's) (power|toughness)$/, (m, { s, db, src }) => (src ? MEASURE[m[1]](s, db, src) : null)],
  // Only the card's own: "its mana value" is mostly that of a card just revealed (Dark Confidant).
  [/^~'s mana value$/, (m, { db, item }) => db[item.ref]?.cmc ?? null],
  [/^(?:the number of )?(?:your )?devotion to (white|blue|black|red|green)$/, (m, { s, db, zs }) => zs
    && zs.battlefield.reduce((n, id) => n + (s.cards[id] && !isFaceDown(db, s.cards[id]) ? (face(db, s.cards[id]).cost?.match(/\{[^}]*\}/g) || []).filter(x => x.includes(COLOR_OF[m[1]])).length : 0), 0)],
  // Only the Survivors have poison counters here.
  [/^(?:the number of )?poison counters? (?:(your opponents have|each opponent has|on each opponent|on target opponent)|you have)$/, (m, { s, item }) => (!!m[1] !== !!item.owner ? s.poison ?? 0 : null)],
  [/^(?:the number of )?(?:(\+1\/\+1|-1\/-1|[a-z]+) )?counters? on (?:~|it|this [a-z]+)$/, (m, { src }) => src
    && (!m[1] || m[1] === '+1/+1' ? Math.max(0, src.counters || 0) : m[1] === '-1/-1' ? Math.max(0, -(src.counters || 0)) : src.marks || 0)],
  [/^(?:the number of )?(?:different )?card types? among cards in (your graveyard|all graveyards)$/, (m, { s, db, zs }) => {
    const ids = /^your/.test(m[1]) ? zs?.graveyard : sidesOf(s).flatMap(z => z.graveyard);
    return ids && cardTypes(db, ids.map(id => s.cards[id])).size;
  }],
  [/^(?!.*\b(?:among|types?|different|names?|with)\b)(?:the number of )?(?:([a-z ]+?) )?cards? in (?:(?:your|their) (graveyard|hand)|all graveyards)$/, (m, { s, db, zs }) => {
    const kinds = m[1] ? m[1].split(/ or /) : [];
    const ids = m[2] ? zs?.[m[2]] : sidesOf(s).flatMap(z => z.graveyard);
    return ids && ids.filter(id => {
      const type = db[s.cards[id]?.ref]?.type;
      return type !== undefined && kinds.every(k => (k === 'nonland' ? !/\bLand\b/.test(type) : k === 'permanent' ? !/\b(?:Instant|Sorcery)\b/.test(type) : new RegExp(`\\b${k}\\b`, 'i').test(type)));
    }).length;
  }],
  // "the number of other Zombies you control"
  [/^(?:the number of )?(.+)$/, (m, { s, db, item }) => { const g = groupOf(m[1]); return g && select(s, db, item, g, true).length; }],
];
/** Whether the words are something count() can work out (from the words alone: a static bonus is read before there is a table). */
export function countable(words) {
  const w = words.toLowerCase().trim(), m = w.match(/^(?:-?\d+ times|twice) (.+)$/) || w.match(/^half (.+?),? rounded (?:down|up)$/);
  if (m) return countable(m[1]);
  if (/^that many$/.test(w)) return false;
  const sum = w.match(/^(.+?) plus (.+)$/);
  if (sum) return sum.slice(1).every(x => numberOf(x) !== undefined || countable(x));
  const i = COUNTS.findIndex(([re]) => re.test(w)), g = w.match(COUNTS[i]?.[0]);
  return i >= 0 && (i === COUNTS.length - 1 ? !!groupOf(g[1]) : !/^(?:the )?(?:greatest|highest|largest|least|lowest|smallest|total) /.test(w) || !!groupOf(g[3]));
}
/** The number the words stand for, now, or null when they aren't something the table counts. */
export function count(s, db, item, words) {
  const w = words.toLowerCase().trim(), k = { s, db, item, zs: item.owner ? seatOf(s, item.owner)?.zones : s.zones, src: s.cards[item.srcs?.[0]], again: x => count(s, db, item, x) };
  for (const [re, f] of COUNTS) { const m = w.match(re); if (m) return f(m, k) ?? null; }
  return null;
}
// "That many": the damage or cards that set it off, already added up over every time it happened.
export const isAmount = spec => typeof spec?.x === 'string' && /\bthat many$/.test(spec.x);
