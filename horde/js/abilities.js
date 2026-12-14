// The list of card abilities the table can assist with (scry, cascade, "reveal until…"): what each is called, how to spot
// it in a card's text, and its recipe (a spec for the dialog). Pure. To add one: add an entry to ABILITIES (see docs/ABILITIES.md).
import { STOPS } from './library.js';

/** Where cards can go, key → label. */
export const DESTS = {
  top: 'Top of library', bottom: 'Bottom of library', random: 'Bottom, random order',
  hand: 'Hand', cast: 'Play it', graveyard: 'Graveyard', exile: 'Exile',
};
const ALL = Object.keys(DESTS), NO_CAST = ALL.filter(k => k !== 'cast');
const PICK = 'Click a card to move it to the other group.';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const withN = (name, n) => (n ? `${name} ${n}` : name);

// Cards with the top ones looked at: scry and surveil keep everything and start with all of them in `found`.
const keep = (n, restLabel, restTo, hint) => ({
  stop: { by: 'count', n }, open: false, start: 'all', hint,
  found: { label: 'Keep on top', to: 'top', options: ['top'] },
  rest: { label: restLabel, to: restTo, options: [restTo] },
});
// Cascade and discover: reveal until a cheap enough nonland card.
const cascade = (max, hint, found) => ({
  stop: { by: 'mv', max }, open: true, start: 'hit', hint: `${hint} ${PICK}`,
  found: { label: 'Found', to: 'cast', options: found },
  rest: { label: 'The rest', to: 'random', options: ['random', 'exile', 'graveyard'] },
});

/** "Reveal until: creature": cards are revealed until one of this type (a STOPS key), which is the first one picked. */
export function untilDig(type, horde) {
  const label = (STOPS.find(x => x.key === type)?.label || type).toLowerCase();
  return {
    title: `Reveal until: ${label}`,
    spec: {
      stop: { by: 'type', type }, open: true, start: 'hit',
      hint: `Reveals cards until ${/^[aeiou]/.test(label) ? 'an' : 'a'} ${label} card. ${PICK}`,
      found: { label: 'Found', to: horde ? 'cast' : 'hand', options: ALL },
      rest: { label: 'The rest', to: 'bottom', options: NO_CAST },
    },
  };
}
/** "Reveal the top 3 cards": all revealed, you pick which go where. */
export function topDig(n, horde) {
  return {
    title: `Reveal the top ${plural(n, 'card')}`,
    spec: {
      stop: { by: 'count', n }, open: true, start: 'none',
      hint: `Reveals the top ${plural(n, 'card')}. ${PICK}`,
      found: { label: 'Picked', to: horde ? 'cast' : 'hand', options: ALL },
      rest: { label: 'The rest', to: 'bottom', options: NO_CAST },
    },
  };
}

/* ---------- reading card text ---------- */
const NUMS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
// A printed number: digits or a word. null for X ("scry X": not known), undefined for anything else.
const val = w => /^\d+$/.test(w) ? +w : w === 'x' ? null : NUMS[w];
const NUM = '(\\d+|[a-z]+)';
// The first match of `re` (its group 1 a number) as { n, at }. "scry a number of cards" and the like are not numbers.
function counted(re, e) {
  const m = e.match(re);
  if (!m) return null;
  const n = val(m[1]);
  return n === undefined || m[1] === 'a' || m[1] === 'an' ? null : { n, at: m.index };
}
const STOP_OF = { land: 'land', nonland: 'nonland', creature: 'creature', artifact: 'artifact', enchantment: 'enchantment',
  planeswalker: 'planeswalker', instant: 'instant', sorcery: 'sorcery', 'instant or sorcery': 'spell', permanent: 'permanent' };
const KEYWORD_ITEM = /^[a-z'-]+(?: [a-z0-9'{}/-]+){0,2}$/;

/**
 * The abilities, in menu order. `read(e, card, line)` looks for it in one clause `e` (a sentence with its "Whenever …,"
 * and cost cut off, lowercase, without reminder text; `line`: the whole line): { n, at } or null. n: the number printed, null for X.
 * does 'dig': dig(n, horde) → spec for the dialog. does 'token': creates n of `token`. inMenu false: the library menu has its own line.
 */
export const ABILITIES = [
  { key: 'scry', name: 'Scry', inMenu: true, does: 'dig',
    title: n => withN('Scry', n), menuLabel: n => withN('Scry', n),
    dig: n => keep(n, 'Put on the bottom', 'bottom', 'Look at the top cards. Click a card to put it on the bottom. Use the arrows to set the order of the rest.'),
    read: e => counted(new RegExp(`\\bscry ${NUM}\\b`), e) },
  { key: 'surveil', name: 'Surveil', inMenu: true, does: 'dig',
    title: n => withN('Surveil', n), menuLabel: n => withN('Surveil', n),
    dig: n => keep(n, 'Put in the graveyard', 'graveyard', 'Look at the top cards. Click a card to put it in the graveyard. Use the arrows to set the order of the rest.'),
    read: e => counted(new RegExp(`\\bsurveil ${NUM}\\b`), e) },
  { key: 'cascade', name: 'Cascade', inMenu: true, does: 'dig',
    title: () => 'Cascade', menuLabel: n => n ? `Cascade from mana value ${n}` : 'Cascade',
    dig: n => cascade((n || 0) - 1, `Reveals cards until a nonland card that costs less than ${n || 0}.`, ['cast', 'exile', 'hand', 'random']),
    // Only the keyword itself counts ("Trample, cascade"), not "Spells you cast have cascade" or "Whenever you cast a spell with cascade".
    read: (e, card, line) => {
      const items = line.replace(/\.$/, '').split(/,\s*|;\s*/);
      return items.includes('cascade') && items.every(i => KEYWORD_ITEM.test(i)) ? { n: card?.cmc ?? null, at: 0 } : null;
    } },
  { key: 'discover', name: 'Discover', inMenu: true, does: 'dig',
    title: n => withN('Discover', n), menuLabel: n => withN('Discover', n),
    dig: n => cascade(n, `Reveals cards until a nonland card that costs ${n} or less.`, ['cast', 'hand']),
    read: e => counted(new RegExp(`\\bdiscover ${NUM}\\b`), e) },
  { key: 'investigate', name: 'Investigate', inMenu: true, does: 'token', token: { name: 'Clue' },
    title: () => 'Investigate', menuLabel: n => n > 1 ? `Investigate ${n} times` : 'Investigate',
    read: e => {
      const m = e.match(/\binvestigate\b(?: (once|twice)\b| (\w+) times?\b)?/);
      if (!m || /^\s+(?:for each|that many|a number|once for)/.test(e.slice(m.index + m[0].length))) return null;
      const n = m[1] ? (m[1] === 'once' ? 1 : 2) : m[2] ? val(m[2]) : 1;
      return n === undefined ? null : { n, at: m.index };
    } },
  { key: 'look', name: 'Look at the top cards', inMenu: false, does: 'dig',
    title: n => `Look at the top ${plural(n, 'card')}`, menuLabel: n => `Look at the top ${plural(n, 'card')}`,
    dig: n => ({
      stop: { by: 'count', n }, open: false, start: 'none',
      hint: `Look at the top ${plural(n, 'card')}. ${PICK}`,
      found: { label: 'Picked', to: 'hand', options: ['hand', 'cast', 'top', 'graveyard', 'exile'] },
      rest: { label: 'The rest', to: 'bottom', options: ['bottom', 'random', 'graveyard', 'top', 'exile'] },
    }),
    read: e => {
      const m = e.match(/\blook at the top (?:(card)|(\d+|[a-z]+) cards) of your library\b(?! any time)/);   // \"any time\": nothing to do with the card
      const n = !m ? undefined : m[1] ? 1 : val(m[2]);
      return n === undefined || m[2] === 'a' ? null : { n, at: m.index };
    } },
  { key: 'reveal', name: 'Reveal the top cards', inMenu: false, does: 'dig',
    title: n => topDig(n).title, menuLabel: n => topDig(n).title,
    dig: (n, horde) => topDig(n, horde).spec,
    read: e => {
      const m = e.match(/\breveal the top (?:(card)|(\d+|[a-z]+) cards) of your library\b/);
      const n = !m ? undefined : m[1] ? 1 : val(m[2]);
      return n === undefined || m[2] === 'a' ? null : { n, at: m.index };
    } },
  // `n` is a STOPS key here. Only exact matches: "a creature card with mana value 3 or less" can't be matched, so it's left out.
  { key: 'until', name: 'Reveal until…', inMenu: false, does: 'dig',
    title: n => untilDig(n).title, menuLabel: n => untilDig(n).title,
    dig: (n, horde) => untilDig(n, horde).spec,
    read: e => {
      const m = e.match(/\breveal cards from the top of your library until you reveal an? ([a-z ]+?) cards?(?=$|[.,;]| and | then | put )/);
      const type = m && STOP_OF[m[1]];
      return type ? { n: type, at: m.index } : null;
    } },
];
export const abilityByKey = key => ABILITIES.find(a => a.key === key);

const readCache = new Map();
function parseAbilities(text, card) {
  const out = [], seen = new Set();
  const t = text.replace(/\([^)]*\)/g, '').replace(/"[^"]*"/g, '').replace(/[’]/g, "'").toLowerCase();
  for (const line of t.split('\n')) {
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      // What it does: after "Whenever you attack," and after a cost's ":", so a trigger about the ability itself ("Whenever you scry,") doesn't count.
      const e = sentence.trim().replace(/^(?:when|whenever|at|if|as|each time)\b[^,]*,\s*/, '').replace(/^.*:\s*/, '');
      const hits = [];
      for (const a of ABILITIES) {
        const r = a.read(e, card, line.trim());
        if (r && !seen.has(a.key)) { seen.add(a.key); hits.push({ key: a.key, n: r.n, at: r.at }); }
      }
      out.push(...hits.sort((x, y) => x.at - y.at).map(({ key, n }) => ({ key, n })));
    }
  }
  return out;
}
/** The abilities a card's text has, each once, in text order: [{ key, n }]. `n` is the number printed (cascade: `card.cmc`), or null when
 * it can't be read ("scry X"). Skips anything it isn't sure of: a trigger about the ability, or text that gives it to others. */
export function readAbilities(text, card = {}) {
  if (!text) return [];
  const key = (card.cmc ?? '') + '\0' + text;
  let r = readCache.get(key);
  if (!r) readCache.set(key, r = parseAbilities(text, card));
  return r;
}
