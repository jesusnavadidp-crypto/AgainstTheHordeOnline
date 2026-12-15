// What a card's rules text says, read from the text alone: the bonuses it gives ("Other Zombies you control get
// +1/+1") and who it gives haste. No game state here: rules.js works out which creatures on the table they reach.
import { signedPT } from './game.js';

/* ---------- static +N/+N from card text ("Other Zombies you control get +1/+1") ---------- */
// boosts(text) lists the bonuses a card's text gives while it's on the battlefield:
// [{ p, t, other, who: 'you'|'all'|'opp', filter }], or { p, t, attached: true } for an Aura's or Equipment's. `other`: not itself. `filter`: null (any creature) or a list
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
    if (!per && /^(?:equipped|enchanted) creature(?: has .+ and)?$/.test(m[1])) { out.push({ p: +m[2], t: +m[3], attached: true }); continue; }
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
  if (b.attached) return `${signedPT(b.p, b.t)} to the creature it's attached to`;
  const what = b.filter ? b.filter.map(alt => alt.map(atom).join(' ')).join(' and ') : 'creatures';
  return `${signedPT(b.p, b.t)} to ${b.other ? 'other ' : ''}${what}${b.who === 'you' ? ' you control' : b.who === 'opp' ? ' your opponents control' : ''}${per}`;
}

/* ---------- keyword abilities ---------- */
// A line that is only keywords ("Flying, first strike, protection from black") against a sentence that names some ("Creatures you
// control have flying, first strike, and trample").
const SENTENCE = /\b(?:has|have|gains?|gets?|loses?|is|are|can|can't|you|creatures?|when|whenever|if|as|at|until|target|each|choose|with|all|other)\b|[:"•]/;
const plain = text => text.replace(/\([^)]*\)/g, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/"[^"]*"/g, '');
const NO_KWS = Object.freeze(new Set()), kwCache = new Map();
/** The keywords a card has by its own keyword lines, in lower case ("toxic 2" with its number). Not those it gives to others, nor
 * a level's or a station's. */
export function ownKeywords(text) {
  if (!text) return NO_KWS;
  let r = kwCache.get(text);
  if (r) return r;
  r = new Set();
  for (const line of plain(text).toLowerCase().split('\n')) {
    const l = line.trim().replace(/\.$/, '');
    if (/^level \d/.test(l)) break;
    if (!l || SENTENCE.test(l.replace(/\b(protection|hexproof) from [^,;]*/g, '$1'))) continue;
    for (const x of l.split(/[,;]/)) r.add(x.trim());
  }
  kwCache.set(text, r);
  return r;
}

// kwGrants(text) lists the keywords a card gives while it's on the battlefield: boosts() subjects with `kw` ({ kw, other, who,
// filter }), { attached: true } (Equipment, Auras) or { self: true }; `turn`: only during its controller's turn, `attacking`: only
// attackers, `plus`: only creatures with a +1/+1 counter; `entering` (haste only): "Whenever a creature you control enters, it
// gains haste". As with boosts, other conditions, activated and one-shot text are skipped: the switches cover those.
const GIVEN = new Set(['flying', 'reach', 'menace', 'trample', 'first strike', 'double strike', 'deathtouch', 'lifelink', 'indestructible', 'infect',
  'wither', 'vigilance', 'haste', 'defender']);
const grantCache = new Map();
function parseGrants(text) {
  const out = [];
  for (const line of plain(text).split(/\n|(?<=[.!?])\s+/)) {
    let l = line.trim().replace(/\.$/, '').toLowerCase();
    const turn = /^during your turn, | during your turn$/.test(l);
    if (turn) l = l.replace(/^during your turn, | during your turn$/, '');
    if (/:|\b(if|unless|as long as|may|pay|instead|chosen|target|loses?|during)\b/.test(l)) continue;
    const e = l.match(/^whenever (.+?) enters?(?: the battlefield)?( under your control)?, (?:it|they|that creature|those creatures)\b.*\bgains? (?:.+ )?haste\b/);
    if (e) {
      const h = e[1].replace(/^.+ or another /, 'each ').replace(/^another /, 'each other ').replace(/^one or more (other )?/, 'all $1').replace(/^an? /, 'each ');
      const x = parseSubject(h + (e[2] ? ' you control' : ''));
      if (x) out.push({ kw: 'haste', ...x, entering: true });
      continue;
    }
    const m = l.match(/^(.+?) (?:gets? [+-]\d+\/[+-]\d+,? (?:and )?)?(?:has|have) (.+)$/);
    if (!m || /^(when|whenever|at|until)\b/.test(l)) continue;
    const kws = m[2].split(/,? and |, /).map(x => x.trim().replace(/^(?:has|have) /, '')).filter(x => GIVEN.has(x));
    if (!kws.length) continue;
    let who = m[1];
    const more = { ...(turn && { turn }) };
    if (/^(other )?attacking /.test(who)) { more.attacking = true; who = who.replace('attacking ', ''); }
    if (/ with a \+1\/\+1 counter on (?:it|them)$/.test(who)) { more.plus = true; who = who.replace(/ with a \+1\/\+1 counter on (?:it|them)$/, ''); }
    const subs = /^(?:equipped|enchanted) creature$/.test(who) ? [{ attached: true }] : who === 'this creature' ? [{ self: true, other: false, who: 'you', filter: null }]
      : who.split(/(?<=\bcontrols?) and /).map(parseSubject);
    if (!subs.includes(null)) for (const kw of kws) out.push(...subs.map(x => ({ kw, ...x, ...more })));
  }
  return out;
}
export function kwGrants(text) {
  if (!text || !/\b(?:ha(?:s|ve)|gains?)\b/i.test(text)) return NO_BOOSTS;
  let r = grantCache.get(text);
  if (!r) grantCache.set(text, r = parseGrants(text));
  return r;
}

/* ---------- entering tapped ---------- */
const tapCache = new Map();
/** What a card makes enter tapped ("Creatures and nonbasic lands your opponents control enter tapped"): [{ who: 'you' | 'opp' |
 * 'all', type, word }], `type` 'permanent' for any, `word` a condition on it ('nonbasic', 'snow', 'non-phyrexian') or ''. Only plain
 * statements: not "this turn", nor with "as long as". */
export function entersTappedRules(text) {
  if (!text || !/ enter (?:the battlefield )?tapped/i.test(text)) return NO_BOOSTS;
  let out = tapCache.get(text);
  if (out) return out;
  out = [];
  for (const line of plain(text).toLowerCase().split('\n')) {
    const m = line.trim().match(/^(?:[^—•|]{1,40} — )?([a-z, -]+?)( your opponents control| you control)? enter (?:the battlefield )?tapped\.?$/);
    const kinds = m && m[1].split(/,? and |, /).map(x => x.match(/^(?:(nonbasic|basic|snow|non-[a-z]+) )?(creature|artifact|land|enchantment|planeswalker|permanent)s$/));
    if (kinds && !kinds.includes(null)) for (const k of kinds) out.push({ who: !m[2] ? 'all' : / you /.test(m[2]) ? 'you' : 'opp', type: k[2], word: k[1] || '' });
  }
  tapCache.set(text, out);
  return out;
}

/** Whether a card says it always enters tapped itself ("This land enters tapped."). Not with "unless", "if" or a cost: the player knows. */
export function selfEntersTapped(text, name = '') {
  if (!/enters (?:the battlefield )?tapped\./i.test(text || '')) return false;
  const self = ['this [a-z]+', ...(name ? [name, name.split(',')[0]].map(n => n.toLowerCase().replace(/[^a-z0-9 ]/g, '\\$&')) : [])].join('|');
  return plain(text).toLowerCase().split('\n').some(l => new RegExp(`^(?:${self}) enters (?:the battlefield )?tapped\\.`).test(l.trim()));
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
