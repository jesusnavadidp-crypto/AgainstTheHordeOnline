// "When this creature enters, if you control three or more artifacts, draw a card": the "if" is looked at twice, when it would
// trigger and when it resolves (603.4). New ones: an entry in CONDITIONS.
import { seatOf, survivorsTurn } from '../game.js';
import { count } from './amounts.js';
import { NUMW, plain } from './words.js';

const N = '(\\d+|[a-z]+)';
const num = w => (/^\d+$/.test(w) ? +w : NUMW[w]);
// [pattern, (match, k) => true, false or null (it can't say)]. k: { s, item, zs (its side's zones), seat, n(words): counted }
const least = (v, w, fewer) => (v === null || num(w) === undefined ? null : fewer ? v <= num(w) : v >= num(w));
const CONDITIONS = [
  [new RegExp(`^you control ${N} or (more|fewer) (.+)$`), (m, k) => least(k.n(`the number of ${m[3]} you control`), m[1], m[2] === 'fewer')],
  [/^you (?:control no|don't control an?|don't control any) (.+)$/, (m, k) => { const v = k.n(`the number of ${m[1]} you control`); return v === null ? null : !v; }],
  [/^you control (an?|another) (.+)$/, (m, k) => { const v = k.n(`the number of ${m[1] === 'another' ? 'other ' : ''}${m[2]} you control`); return v === null ? null : v > 0; }],
  [new RegExp(`^you have ${N} or (more|less) life$`), (m, { s, item }) => { const v = item.owner ? s.life : s.hordeLife; return least(v ?? null, m[1], m[2] === 'less'); }],
  [/^you(?:'ve)? gained life this turn$/, (m, { s, seat }) => ((seat || s).gained || 0) > 0],
  [new RegExp(`^you have (?:(no)|${N} or (more|fewer)) cards in (?:your )?hand$`), (m, { zs }) => (m[1] ? !zs.hand.length : least(zs.hand.length, m[2], m[3] === 'fewer'))],
  [new RegExp(`^(?:there are ${N} or more|you have ${N} or more) ((?:[a-z]+ )?cards) in your graveyard$`), (m, k) => least(k.n(`the number of ${m[3]} in your graveyard`), m[1] || m[2])],
  [new RegExp(`^(?:~|it) has (?:(an?)|${N} or more) \\+1/\\+1 counters? on it$`), (m, k) => least(k.src ? Math.max(0, k.src.counters || 0) : null, m[1] ? '1' : m[2])],
  [/^it(?:'s| is) (not )?your turn$/, (m, { s, item }) => (survivorsTurn(s) === !!item.owner) !== !!m[1]],
];
/** "if <words>, <rest>" at the start of an effect: { words, rest }, or null. */
export function condition(effect, name = '') {
  const m = plain(effect || '', name).match(/^if ([^,]+), ([\s\S]+)$/i);
  return m && { words: m[1].toLowerCase(), rest: m[2] };
}
/** Whether it is so now: true, false, or null when the table can't tell. */
export function holds(s, db, item, words) {
  const seat = item.owner ? seatOf(s, item.owner) : null, zs = item.owner ? seat?.zones : s.zones;
  if (!zs) return null;
  const k = { s, item, seat, zs, src: s.cards[item.srcs?.[0]], n: w => count(s, db, item, w) };
  for (const [re, f] of CONDITIONS) { const m = words.match(re); if (m) return f(m, k) ?? null; }
  return null;
}
