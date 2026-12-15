// Whether a Survivor could respond to something on the stack now: the table only waits for a pass from those who could. Pure.
// It looks at what they could pay for with their untapped permanents, whatever the colors.
import { areasOf, seatOf } from './game.js';
import { face, isFaceDown, summoningSick } from './rules.js';
import { parseGroup, select } from './effects/groups.js';
import { NUMW } from './effects/words.js';
import { started } from './stack.js';

const lines = text => (text || '').replace(/\s*\([^)]*\)/g, '').split('\n').map(l => l.trim()).filter(Boolean);
// The mana in a cost: "{2}{U}" is 3, "{X}" and "{T}" nothing.
const manaOf = cost => (cost.match(/\{[^}]*\}/g) || []).reduce((n, x) => { const v = x.slice(1, -1); return n + (/^\d+$/.test(v) ? +v : /^[TQXE]$/.test(v) ? 0 : 1); }, 0);
const ABILITY = /^(?:[A-Z][^:"•{]{0,40} — )?([^:"•]+): (.+)$/;
const COST = /\{|^(?:sacrifice|discard|pay|tap|untap|remove|exile|return|put|mill|reveal)\b/i;
/** The activated abilities in a text: [{ cost, does }]. */
const abilities = text => lines(text).map(l => l.match(ABILITY)).filter(m => m && COST.test(m[1])).map(m => ({ cost: m[1], does: m[2] }));
const taps = (s, db, c) => !c.tapped && !summoningSick(s, db, c);

// What its untapped permanents could make now.
function mana(s, db, cards) {
  return cards.reduce((n, c) => {
    const f = face(db, c), made = abilities(f.text).filter(a => /^add\b/i.test(a.does) && /\{T\}/.test(a.cost)).map(a => Math.max(1, (a.does.match(/^add ((?:\{[^}]*\})+)/i)?.[1].match(/\{/g) || []).length));
    return n + (taps(s, db, c) ? Math.max(0, ...made, /\bLand\b/.test(f.type || '') ? 1 : 0) : 0);
  }, 0);
}
// The parts of a cost besides mana that it can tell can't be paid.
function payable(s, db, c, cost, zs) {
  if (/\{T\}/.test(cost) && !taps(s, db, c)) return false;
  if (/\{Q\}/.test(cost) && !c.tapped) return false;
  if (/\bdiscard\b/i.test(cost) && !zs.hand.length) return false;
  if (/\bremove\b.*\bcounters?\b.*\b(?:this|it)\b/i.test(cost) && !c.counters && !c.marks && !c.loy) return false;
  const m = cost.match(/\bsacrifice (an?|another|\w+) ([^,]+)$/i) || cost.match(/\bsacrifice (an?|another|\w+) ([^,]+),/i), n = m && (/^another$/i.test(m[1]) ? 1 : NUMW[m[1].toLowerCase()]);
  const g = n && parseGroup(`each ${/^another$/i.test(m[1]) ? 'other ' : ''}${n > 1 ? m[2].replace(/s$/, '') : m[2]} you control`);
  return !g || select(s, db, { owner: c.owner, srcs: [c.id] }, g, true).length >= n;
}
// It waits only on the Horde's things, which are mostly in the Horde's turn.
const asSorcery = /activate only as a sorcery|activate (?:this ability )?only (?:any time you could cast a sorcery|during your turn)/i;

/** The names of the cards Survivor `id` could respond with now. */
export function responses(s, db, id) {
  const seat = seatOf(s, id), zs = seat?.zones, out = new Set();
  if (!zs) return [];
  const board = zs.battlefield.map(x => s.cards[x]).filter(c => c && !isFaceDown(db, c)), have = mana(s, db, board);
  const cast = (c, more = 0) => {
    const d = db[c.ref], f = d && face(db, { ...c, flipped: false }), text = f?.text || '';
    if (!d || !(/\bInstant\b/.test(f.type || '') || lines(text).some(l => /^(?:[a-z ]+, )*flash(?:,|$)/i.test(l)))) return;
    const free = /without paying (?:its|this spell's) mana cost|rather than pay/i.test(text), less = /\bconvoke\b|\bdelve\b|\baffinity\b|\bimprovise\b|\bcosts? \{\d+\} less\b/i.test(text);
    if (free || have >= (less ? 1 : d.cmc || 0) + more) out.add(c.name);
  };
  for (const x of zs.hand) cast(s.cards[x]);
  for (const x of zs.command) cast(s.cards[x], 2 * (s.cards[x].deaths || 0));
  for (const a of areasOf(s, id)) for (const x of zs[a.key] || []) cast(s.cards[x]);
  for (const c of board) for (const a of abilities(face(db, c).text)) {
    if (/^add\b/i.test(a.does) || asSorcery.test(a.does)) continue;
    if (manaOf(a.cost) <= have && payable(s, db, c, a.cost, zs)) out.add(c.name);
  }
  return [...out];
}
/** The seats that must pass before `item` resolves, of the players who are `here`. Only the Horde's things wait: it never responds to
 *  a Survivor's, and the Survivors don't need to ask each other. */
export function mustPass(s, db, item, here) {
  if (!item || item.owner || started(item)) return [];
  return here.filter(id => seatOf(s, id) && !seatOf(s, id).passing && !item.passed?.includes(id) && responses(s, db, id).length > 0);
}
