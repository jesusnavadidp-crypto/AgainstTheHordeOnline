// Words the effects reader shares: numbers, colors, keywords.
import { PUMP_KW } from '../actions.js';

export const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };
export const WORDS = Object.keys(NUMW).filter(w => w !== 'a' && w !== 'an').join('|');
export const AMT = `(\\d+|x|an?|${WORDS}|that (?:many|much))`;
export const COLORS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: '' };
export const COLOR_OF = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const TOKEN_KW = [...PUMP_KW, 'defender', 'prowess', 'flash', 'fear', 'intimidate', 'shadow', 'skulk', 'persist', 'undying', 'changeling'];
export const isKw = k => TOKEN_KW.includes(k) || /^firebending \d+$/.test(k) || /^[a-z]+walk$/.test(k);
export const NOT_COUNTERS = ['loyalty', 'poison', 'energy', 'experience'];
export const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Card text with the card's own name, and "this creature" and the like, as '~'; plain quotes and dashes, no reminder text. */
export function plain(effect, name = '') {
  let t = effect.replace(/[’]/g, "'").replace(/[−–]/g, '-').replace(/[“”]/g, '"').replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, '<q>');
  for (const n of new Set([name, name.split(',')[0], name.split(' // ')[0]])) if (n.length > 2) t = t.replace(new RegExp(`\\b${esc(n)}\\b`, 'g'), '~');
  return t.replace(/\bthis (?:creature|permanent|artifact|enchantment|land|vehicle|token|card|spell|aura|equipment|saga|planeswalker|class|spacecraft|planet)\b/gi, '~');
}
/** The text of a trigger another one made, as players read it. */
export const says = (text, name) => text.replace(/<(them|it)>/g, '$1').replace(/~/g, name);
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
