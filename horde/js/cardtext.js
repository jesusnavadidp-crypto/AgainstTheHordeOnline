// What a card's rules text says, read from the text alone: the bonuses it gives ("Other Zombies you control get
// +1/+1") and who it gives haste. No game state here: rules.js works out which creatures on the table they reach.
import { signedPT } from './game.js';

/* ---------- static +N/+N from card text ("Other Zombies you control get +1/+1") ---------- */
// boosts(text) lists the bonuses a card's text gives while it's on the battlefield:
// [{ p, t, other, who: 'you'|'all'|'opp', filter }]. `other`: not itself. `filter`: null (any creature) or a list
// of alternatives, each a list of atoms that must all hold: ['sub', typed, singular], ['token'], ['nontoken'],
// ['color', 'W'] ('': colorless), ['type', 'artifact'], ['super', 'legendary']. Only plain, permanent statements count: anything
// conditional, timed, triggered or activated, or about a qualifier it doesn't understand is skipped, and so is
// anything counted, except counters on the card or the creature ("for each +1/+1 counter on it": see splitPer).
export const NO_BOOSTS = Object.freeze([]);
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
      else if (w === 'colorless') atoms.push(['color', '']);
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
export function parseSubject(h) {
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
const cap = w => w[0].toUpperCase() + w.slice(1);
/** A bonus in words: "+1/+1 to other Zombies you control". */
export function describeBoost(b) {
  const atom = a => a[0] === 'sub' ? cap(a[1]) : a[0] === 'token' ? 'tokens' : a[0] === 'nontoken' ? 'nontoken creatures' : a[0] === 'color' ? !a[1] ? 'colorless' : Object.keys(COLOR_LETTER).find(k => COLOR_LETTER[k] === a[1]) : a[1];
  const per = b.n !== undefined ? ` (${b.n} counter${b.n === 1 ? '' : 's'})`
    : b.per ? ` for each ${{ plus: '+1/+1 counter', minus: '−1/−1 counter' }[b.per] || 'counter'} on it` : '';
  if (b.self) return `${signedPT(b.p, b.t)} to itself${per}`;
  const what = b.filter ? b.filter.map(alt => alt.map(atom).join(' ')).join(' and ') : 'creatures';
  return `${signedPT(b.p, b.t)} to ${b.other ? 'other ' : ''}${what}${b.who === 'you' ? ' you control' : b.who === 'opp' ? ' your opponents control' : ''}${per}`;
}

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

/* ---------- maximum hand size ---------- */
const HAND_N = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const HAND_WHO = { you: 'you', your: 'you', players: 'all', 'each player': 'all', "each player's": 'all', 'each opponent': 'opp', "each opponent's": 'opp', 'your opponents': 'opp' };
/** What a card's text does to maximum hand sizes: [{ who: 'you' | 'opp' | 'all', none | set: n | by: ±n }]. A size it can't
 * work out ("equal to…") counts as none: the players know better. */
export function handLimits(text) {
  const t = (text || '').toLowerCase().replace(/[’]/g, "'").replace(/"[^"]*"/g, ''), out = [];      // (quoted: what an emblem or token would have)
  for (const m of t.matchAll(/\b(you|players|each player|each opponent|your opponents) (?:have|has) no maximum hand size/g)) out.push({ who: HAND_WHO[m[1]], none: true });
  for (const m of t.matchAll(/\b(your|each player's|each opponent's) maximum hand size is (?:(increased|reduced) by )?([a-z]+|\d+)/g)) {
    const n = /^\d+$/.test(m[3]) ? +m[3] : HAND_N.indexOf(m[3]), who = HAND_WHO[m[1]];
    out.push(n < 0 ? { who, none: true } : m[2] ? { who, by: m[2] === 'increased' ? n : -n } : { who, set: n });
  }
  return out;
}
