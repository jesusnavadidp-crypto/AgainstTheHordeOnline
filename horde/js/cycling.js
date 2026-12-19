// Cycling: discard a card from your hand to draw one (or, for "Plainscycling", to search for one). What a card's cycling costs now,
// with the cards that change it, and what it does. Pure. Paying for it and the stack: ui/activate.js. What it sets off: triggers.js.
import { seatOf } from './game.js';
import { face, isFaceDown } from './rules.js';
import { costText, readCost } from './activated.js';
import { holds } from './effects/conditions.js';

const ONE = /^((?:basic )?[a-z]*)cycling(?: (\{.+\})| ?— ?(.+?)\.?)$/i;
const clean = text => (text || '').replace(/\s*\([^)]*\)/g, '').replace(/[’‘]/g, "'").split('\n').map(l => l.trim()).filter(Boolean);
/** A text's cycling abilities: [{ name: 'Cycling' | 'Plainscycling'…, cost, effect }]. */
export function readCycling(text) {
  if (!/cycling/i.test(text || '')) return [];
  return clean(text).flatMap(l => (/ ?— ?/.test(l) ? [l] : l.split(/, (?=[a-z]+cycling \{)/i)).map(x => x.match(ONE)).filter(Boolean)).map(m => {
    const kind = m[1].toLowerCase(), what = kind === 'basic land' ? 'a basic land card' : kind === 'land' ? 'a land card' : `${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind[0]?.toUpperCase()}${kind.slice(1)} card`;
    return { name: `${m[1][0]?.toUpperCase() || ''}${m[1].slice(1)}${m[1] ? 'cycling' : 'Cycling'}`, cost: m[2] || m[3],
      effect: kind ? `Search your library for ${what}, reveal it, put it into your hand, then shuffle.` : 'Draw a card.' };
  });
}

// Cards that change the cost. `{0}` is always the better choice, so it is taken.
const FREE = /^(?:As long as (.+), )?you may pay \{0\} rather than pay (?:the cycling cost of the first card you cycle each turn|cycling costs)/i, LESS = /^Cycling abilities you activate cost \{(\d+)\} less/i;
/** What Survivor `seat` can do to cycle card `c` from their hand: [{ name, effect, cost (its text), mana, life, other, by (the card that
 *  makes it free) }]. */
export function cyclings(s, db, seat, c) {
  const zs = seatOf(s, seat)?.zones;
  if (!zs?.hand.includes(c?.id) || isFaceDown(db, c)) return [];
  const all = readCycling(face(db, c).text);
  if (!all.length) return all;
  let by = null, less = 0;
  for (const id of zs.battlefield) {
    const src = s.cards[id];
    if (!src || isFaceDown(db, src)) continue;
    for (const l of clean(face(db, src).text)) {
      const f = l.match(FREE), m = l.match(LESS);
      if (m) less += +m[1];
      if (f && (/first card/i.test(l) ? !seatOf(s, seat).cycled : !f[1] || holds(s, db, { ref: src.ref, owner: src.owner, srcs: [id] }, f[1].toLowerCase()) === true)) by ||= src.name;
    }
  }
  return all.map(x => {
    const pay = readCost(x.cost), mana = by ? '' : pay.mana.replace(/\{(\d+)\}/, (_, n) => (+n > less ? `{${n - less}}` : ''));
    return { ...x, mana, life: by ? 0 : pay.life || 0, other: by ? [] : [...pay.choose, ...pay.other], by,
      cost: by ? 'free' : [mana && costText(mana) + ' mana', pay.life && `${pay.life} life`, ...pay.choose, ...pay.other].filter(Boolean).join(', ') || 'free' };
  });
}
