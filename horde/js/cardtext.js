// What a card's rules text says, read from the text alone: the bonuses it gives ("Other Zombies you control get
// +1/+1") and who it gives haste. No game state here: rules.js works out which creatures on the table they reach.
import { signedPT } from './game.js';
import { countable } from './effects/amounts.js';
import { readable } from './effects/conditions.js';

/* ---------- static +N/+N from card text ("Other Zombies you control get +1/+1") ---------- */
// boosts(text) lists the bonuses a card's text gives while it's on the battlefield:
// [{ p, t, other, who: 'you'|'all'|'opp', filter }], or { p, t, attached: true } for an Aura's or Equipment's. `other`: not itself. `filter`: null (any creature) or a list
// of alternatives, each a list of atoms that must all hold: ['sub', typed, singular], ['token'], ['nontoken'],
// ['color', 'W'] ('': colorless), ['type', 'artifact'], ['super', 'legendary'], ['commander'], ['not', atom]. parseWho adds limits. Only plain, permanent statements count: anything
// timed, triggered or activated, or about a qualifier it doesn't understand is skipped.
// `count`: words to count, and p/t are for each ("for each other Squirrel on the battlefield", "where X is…"); counters on the card
// or the creature have their own form (splitPer). `cond`: only while it is so ("As long as you control your commander, …"). rules.js
// works both out on the table; what effects/amounts.js and conditions.js can't read is skipped here.
export const NO_BOOSTS = Object.freeze([]);
const boostCache = new Map();
export const COLOR_LETTER = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const IRREGULAR = { wolves: 'wolf', elves: 'elf', dwarves: 'dwarf', werewolves: 'werewolf', allies: 'ally', mice: 'mouse', halflings: 'halfling' };
const KEEP_IE = new Set(['zombies', 'faeries', 'pixies']);
// Words that qualify a group in ways the table can't judge (or that aren't creature types).
const NOT_TYPE = new Set(('attacking blocking tapped untapped enchanted equipped fortified chosen target another this that it its each with without who which having has have ' +
  'of the a an and or your their you opponent opponents other basic face-down historic modified monstrous suspected goaded outlaw outlaws land lands permanent permanents planeswalker planeswalkers spell spells card cards player players').split(' '));
export const singular = w => IRREGULAR[w] || (/ies$/.test(w) ? (KEEP_IE.has(w) ? w.slice(0, -1) : w.slice(0, -3) + 'y')
  : /(?:x|ch|sh|ss)es$/.test(w) ? w.slice(0, -2) : /s$/.test(w) && !/(?:ss|us)$/.test(w) ? w.slice(0, -1) : w);
// "zombie creatures", "creature tokens", "humans and zombies", "white creatures" → alternatives (see above), or null if not understood.
const CARD_TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker']);
const atomOf = w => (w === 'legendary' || w === 'basic' ? ['super', w] : CARD_TYPES.has(w) ? ['type', w] : COLOR_LETTER[w] ? ['color', COLOR_LETTER[w]] : w === 'colorless' ? ['color', ''] : ['sub', w, singular(w)]);
function parseFilter(np) {
  const alts = [];
  for (const part of np.split(/,? and |,? or |, /)) {
    const atoms = [];
    for (const w of part.trim().split(/\s+/)) {
      if (/^creatures?$/.test(w)) continue;
      if (/^tokens?$/.test(w)) atoms.push(['token']);
      else if (w === 'nontoken') atoms.push(['nontoken']);
      else if (/^commanders?$/.test(w)) atoms.push(['commander']);
      else if (/^non-?[a-z]+$/.test(w) && !/^non-?tokens$/.test(w)) atoms.push(['not', atomOf(w.replace(/^non-?/, ''))]);
      else if (!/^[a-z]+$/.test(w) || (NOT_TYPE.has(w) && w !== 'basic') || w === 'planeswalker') return null;
      else atoms.push(atomOf(w));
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
const HAS = 'flying|reach|menace|trample|first strike|double strike|deathtouch|lifelink|indestructible|infect|wither|vigilance|haste|defender';
/** parseSubject, with what else limits the group: `attacking`, `plus` (has a +1/+1 counter), `has` (a keyword), `pt` ({ what: 'p' | 't' | 'm' (mana
 *  value), op: 'less' | 'greater', n }), `plain` (no abilities), `chosen` (of the type or color chosen for the card: '@chosen', see
 *  selfless), `any` (permanents, not only creatures). rules.js `limits` checks them. */
export function parseWho(h) {
  const q = {};
  h = h.replace(/^((?:(?:each|all) )?(?:other )?)attacking (?!or\b)/, (m, a) => { q.attacking = true; return a; })
    .replace(/ with a \+1\/\+1 counter on (?:it|them)(?= |$)/, () => { q.plus = true; return ''; })
    .replace(new RegExp(` with (${HAS})(?= |$)`), (m, k) => { q.has = k; return ''; })
    .replace(/ with (power|toughness|mana value) (\d+) or (less|greater)(?= |$)/, (m, what, n, op) => { q.pt = { what: what[0], op, n: +n }; return ''; })
    .replace(/ with no abilities(?= |$)/, () => { q.plain = true; return ''; })
    .replace(/ @chosen(?= |$)/, () => { q.chosen = true; return ''; });
  let type = null;
  h = h.replace(/^((?:(?:each|all) )?(?:other )?)(permanent|artifact|enchantment|land)(s?)(?= (?:you|your|an?|opponents)\b|$)/, (m, a, w, many) => { q.any = true; if (w !== 'permanent') type = w; return `${a}creature${many}`; });
  const s = parseSubject(h);
  return s && { ...s, ...(type && { filter: [[['type', type]]] }), ...q };
}
// "… for each +1/+1 counter on this creature" (Joraga Warcaller): `per` is what is counted ('plus', 'minus', 'mark' for any
// named counter, 'any') and `on` where: 'src' (the card giving it) or 'each' (each creature that gets it: "on it").
// `self`: the card itself ("This creature gets…"). Returns the line without that part, or null if there is none.
const PER = /(?:,? where x is (?:equal to )?the number of| for each) (?:([+-]1\/[+-]1|[a-z]+) )?counters? on (~|it|them)(?= and\b|$)/;
// A line in lower case without its ability word ("Lieutenant — "), and with the card itself as '~'.
const namesOf = name => (name ? [...new Set([name, name.split(',')[0]])].map(x => x.toLowerCase().replace(/[’]/g, "'")) : []);
function selfless(l, names) {
  for (const n of names) l = l.replace(new RegExp(`(?<![\\w'])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'g'), '~');
  return l.replace(/^[^—:•]{1,40} — /, '').replace(/\bthis (?:creature|permanent|artifact|enchantment|land|token|vehicle|aura|equipment|saga|class|spacecraft|planet)\b/g, '~').replace(/ of the chosen (?:creature )?(?:type|color)\b/g, ' @chosen');
}
// "As long as you control your commander, …" / "… as long as it's attacking" → { l: the statement, cond: the words }, with no `cond` when it
// has none, or null when the table can't tell whether it is so.
function splitCond(l) {
  const a = l.match(/^as long as ([^,]+), (.+)$/), z = !a && l.match(/^(.+?),? as long as (.+)$/);
  if (!a && !z) return /\bas long as\b/.test(l) ? null : { l };
  let cond = a ? a[1] : z[2], st = a ? a[2] : z[1];
  if (/^~ /.test(st)) cond = cond.replace(/^it(?:'s| is) (?=attacking|blocking|tapped|untapped)/, '~ is ').replace(/^it has /, '~ has ');
  if (/^~ /.test(cond)) st = st.replace(/^it /, '~ ');
  return readable(cond) ? { l: st, cond } : null;
}
// "~ gets +2/+2 and other creatures you control get +2/+2 and have trample": a statement for each subject. Not "Skeletons you
// control and other Zombies you control get…", which share one.
function statements(l) {
  for (let at = l.indexOf(' and '); at >= 0; at = l.indexOf(' and ', at + 1)) {
    const left = l.slice(0, at), right = l.slice(at + 5);
    if (/ (?:gets?|has|have) /.test(left) && /^(?!(?:gets?|has|have|gains?|is|are|can't|loses?)\b)(?:(?!\band\b)[a-z~' -])+? (?:gets?|has|have) /.test(right)) return [left, ...statements(right)];
  }
  return [l];
}
// "~ gets +1/+1 for each other Squirrel on the battlefield", "… +X/+X, where X is the number of…" → { l: without it, count: the words }.
const COUNTED = /(?:,? where x is (?:equal to )?(.+?)| for each (.+?))(?= and (?:has|have|can't)\b|$)/;
// "… for each other creature you control with the same name as that creature" (Mirror Box), "… on the battlefield that shares at least one
// creature type with it" (Coat of Arms): counted for each creature that gets it.
const MATES = / for each other creature (you control|on the battlefield) (?:(with the same name as (?:that creature|it))|that shares (?:at least one|a) creature type with it)$/;
const DURING = /^during your turn, | during your turn$/;
function splitCount(l) {
  const x = l.match(MATES);
  if (x) return { l: l.replace(MATES, ''), mates: { by: x[2] ? 'name' : 'type', who: x[1] === 'you control' ? 'you' : 'all' } };
  const m = l.match(COUNTED), words = m && (m[1] || 'the number of ' + m[2]);
  return words && countable(words) ? { l: l.replace(COUNTED, '').replace(/([+-])x\b/g, '$11'), count: words } : null;
}
function splitPer(l) {
  const m = l.match(PER);
  if (!m || m[1] === 'loyalty') return null;
  const per = !m[1] ? 'any' : m[1] === '+1/+1' ? 'plus' : m[1] === '-1/-1' ? 'minus' : /^[a-z]+$/.test(m[1]) ? 'mark' : null;
  if (!per) return null;
  l = l.replace(PER, '').replace(/([+-])x\b/g, '$11');
  return { l, per, on: m[2] === '~' || /^~ /.test(l) ? 'src' : 'each' };
}
function parseBoosts(text, name) {
  const out = [], names = namesOf(name);
  const t = text.replace(/\([^)]*\)/g, '').replace(/"[^"]*"/g, '').replace(/[−–]/g, '-').replace(/[’]/g, "'");
  for (const line of t.split(/\n|(?<=[.!?])\s+/)) {
    const raw = line.trim().replace(/\.$/, '').toLowerCase(), l = selfless(raw, names), turn = DURING.test(l), c = /^(?:when|whenever|at|if) /.test(raw) ? null : splitCond(l.replace(DURING, ''));
    if (c) for (const st of statements(c.l)) boostIn(st, c.cond, turn, out);
  }
  return out.length || out.nums ? out : NO_BOOSTS;
}
// One statement ("other zombies you control get +1/+1"), that holds only while `cond` (none: always).
function boostIn(l, cond, turn, out) {
  const per = splitPer(l), counted = !per && splitCount(l);
  if (per || counted) l = (per || counted).l;
  if (!l || /^(when|whenever|at|if|as|during|until|you may)\b|:|\b(until|as long as|for each|during|unless|where|equal to|number of|instead|(?<!@)chosen|target|if)\b|\bx\b/.test(l)) return;
  const m = l.match(/^(.+?)\s+gets?\s+([+-]\d+)\/([+-]\d+)\b(.*)$/);
  if (!m || !/^(?:and\b.*|,.*)?$/.test(m[4].trim())) return;
  const cnt = { ...(per && { per: per.per, on: per.on }), ...(counted?.count && { count: counted.count }), ...(counted?.mates && { mates: counted.mates }), ...(cond && { cond }), ...(turn && { turn }) };
  if ((per || counted || cond || turn) && m[1] === '~') { out.push({ p: +m[2], t: +m[3], self: true, other: false, who: 'you', filter: null, ...cnt }); return; }
  if (!per && /^(?:equipped|enchanted) creature(?: has .+ and)?$/.test(m[1])) { out.push({ p: +m[2], t: +m[3], attached: true, ...cnt }); return; }
  const subs = m[1].split(/(?<=\bcontrols?) and /).map(parseWho);
  // Who gets it isn't understood: its numbers are still right for the card's own setting (BOOST).
  if (subs.includes(null)) { if (per?.on === 'src' || counted) out.nums ||= { p: +m[2], t: +m[3], ...cnt }; return; }
  for (const x of subs) out.push({ p: +m[2], t: +m[3], ...x, ...cnt });
}
/** `name`: the card's, so "counter on Kangee" is read as "on this creature". */
export function boosts(text, name = '') {
  if (!text) return NO_BOOSTS;
  const key = name + '\0' + text;
  let r = boostCache.get(key);
  if (!r) boostCache.set(key, r = parseBoosts(text, name));
  return r;
}
const limitWords = b => [b.has && ` with ${b.has}`, b.plus && ' with a +1/+1 counter', b.pt && ` with ${{ p: 'power', t: 'toughness', m: 'mana value' }[b.pt.what]} ${b.pt.n} or ${b.pt.op}`, b.plain && ' with no abilities',
  b.chosen && ' of the chosen kind', b.attacking && ' that attack'].filter(Boolean).join('');
const cap = w => w[0].toUpperCase() + w.slice(1);
/** A bonus in words: "+1/+1 to other Zombies you control". */
export function describeBoost(b) {
  const atom = a => a[0] === 'not' ? 'non-' + atom(a[1]) : a[0] === 'commander' ? 'commander' : a[0] === 'sub' ? cap(a[1]) : a[0] === 'token' ? 'tokens' : a[0] === 'nontoken' ? 'nontoken creatures' : a[0] === 'color' ? !a[1] ? 'colorless' : Object.keys(COLOR_LETTER).find(k => COLOR_LETTER[k] === a[1]) : a[1];
  const per = b.n !== undefined ? ` (${b.n} counter${b.n === 1 ? '' : 's'})`
    : b.per ? ` for each ${{ plus: '+1/+1 counter', minus: '−1/−1 counter' }[b.per] || 'counter'} on it` : '';
  const tail = per + (b.count ? /^the number of /.test(b.count) ? ` for each ${b.count.slice(14)}` : ` for each of ${b.count}` : '').replace(/~/g, 'it') + (b.mates ? ` for each other creature with the same ${b.mates.by}` : '') + (b.cond ? ` as long as ${b.cond.replace(/~/g, 'it')}` : '') + (b.turn ? ' during your turn' : '');
  if (b.self) return `${signedPT(b.p, b.t)} to itself${tail}`;
  if (b.attached) return `${signedPT(b.p, b.t)} to the creature it's attached to${tail}`;
  const what = b.filter ? b.filter.map(alt => alt.map(atom).join(' ')).join(' and ') : 'creatures';
  return `${signedPT(b.p, b.t)} to ${b.other ? 'other ' : ''}${what}${b.who === 'you' ? ' you control' : b.who === 'opp' ? ' your opponents control' : ''}${limitWords(b)}${tail}`;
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
// filter } and its limits, see parseWho), { attached: true } (Equipment, Auras) or { self: true }; `turn`: only during its controller's turn; `cond`: only while it is so (as in boosts); `entering` (haste only): "Whenever a creature you control enters, it
// gains haste". As with boosts, conditions it can't read, activated and one-shot text are skipped: the switches cover those.
const GIVEN = new Set(['flying', 'reach', 'menace', 'trample', 'first strike', 'double strike', 'deathtouch', 'lifelink', 'indestructible', 'infect',
  'wither', 'vigilance', 'haste', 'defender']);
const grantCache = new Map();
function parseGrants(text, name) {
  const out = [], names = namesOf(name);
  for (const line of plain(text).split(/\n|(?<=[.!?])\s+/)) {
    let l = line.trim().replace(/\.$/, '').toLowerCase().replace(/ of the chosen (?:creature )?(?:type|color)\b/g, ' @chosen');
    const turn = DURING.test(l);
    if (turn) l = l.replace(DURING, '');
    if (/:|\b(if|unless|may|pay|instead|(?<!@)chosen|target|loses?|during)\b/.test(l)) continue;
    const e = l.match(/^whenever (.+?) enters?(?: the battlefield)?( under your control)?, (?:it|they|that creature|those creatures)\b.*\bgains? (?:.+ )?haste\b/);
    if (e) {
      const h = e[1].replace(/^.+ or another /, 'each ').replace(/^another /, 'each other ').replace(/^one or more (other )?/, 'all $1').replace(/^an? /, 'each ');
      const x = parseWho(h + (e[2] ? ' you control' : ''));
      if (x) out.push({ kw: 'haste', ...x, entering: true });
      continue;
    }
    const c = splitCond(selfless(l, names));
    if (c && !/^(when|whenever|at|until)\b/.test(l)) for (const st of statements(c.l)) grantIn(st, { ...(turn && { turn }), ...(c.cond && { cond: c.cond }) }, out);
  }
  return out;
}
// One statement ("creatures you control have trample and haste") with what limits it (`when`).
function grantIn(l, when, out) {
  const m = l.replace(COUNTED, '').match(/^(.+?) (?:gets? [+-](?:\d+|x)\/[+-](?:\d+|x),? (?:and )?)?(?:has|have) (.+)$/);
  if (!m) return;
  const kws = m[2].split(/,? and |, /).map(x => x.trim().replace(/^(?:has|have) /, '')).filter(x => GIVEN.has(x));
  if (!kws.length) return;
  const who = m[1];
  const subs = /^(?:equipped|enchanted) creature$/.test(who) ? [{ attached: true }] : who === '~' ? [{ self: true, other: false, who: 'you', filter: null }]
    : who.split(/(?<=\bcontrols?) and /).map(parseWho);
  if (!subs.includes(null)) for (const kw of kws) out.push(...subs.map(x => ({ kw, ...x, ...when })));
}
/** `name`: the card's, as in boosts(). */
export function kwGrants(text, name = '') {
  if (!text || !/\b(?:ha(?:s|ve)|gains?)\b/i.test(text)) return NO_BOOSTS;
  const key = name + '\0' + text;
  let r = grantCache.get(key);
  if (!r) grantCache.set(key, r = parseGrants(text, name));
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

/** "This land enters tapped unless you control a Forest", "If you control two or more other lands, this land enters tapped":
 * { words, unless }, or null when its text says nothing of the kind. Whether the words can be read: effects/conditions.js. */
export function entersTappedIf(text, name = '') {
  if (!/enters (?:the battlefield )?tapped/i.test(text || '')) return null;
  const names = namesOf(name);
  for (const line of plain(text).toLowerCase().split(/\n|(?<=\.)\s+/)) {
    const l = selfless(line.trim().replace(/\.$/, ''), names);
    let m = l.match(/^~ enters (?:the battlefield )?tapped (unless|if) (.+)$/);
    if (m) return { words: m[2], unless: m[1] === 'unless' };
    m = l.match(/^if (.+), ~ enters (?:the battlefield )?tapped$/);
    if (m) return { words: m[1], unless: false };
  }
  return null;
}

/* ---------- power and toughness that are counted (the * in a corner) ---------- */
const starCache = new Map();
/** "~'s power and toughness are each equal to the number of creatures you control" → { p, t }: the words to count, `t` with `plus` when it is "that
 * number plus 1". Only what can be counted; {} otherwise. */
export function starValues(text, name = '') {
  if (!/\b(?:power|toughness)\b[^.]* equal to /i.test(text || '')) return NO_STARS;
  const key = name + '\0' + text;
  let r = starCache.get(key);
  if (r) return r;
  r = {};
  for (const line of plain(text).toLowerCase().split(/\n|(?<=\.)\s+/)) {
    const l = selfless(line.trim().replace(/\.$/, ''), namesOf(name)), both = l.match(/^~'s power and toughness are each equal to (.+)$/);
    const one = !both && l.match(/^~'s (power|toughness) is equal to (.+?)(?: and its toughness is equal to that number plus (\d+))?$/), words = (both || one)?.[both ? 1 : 2];
    if (!words || !countable(words)) continue;
    if (both || one[1] === 'power') r.p = words;
    if (both || one[1] === 'toughness' || one[3]) r.t = words;
    if (one?.[3]) r.plus = +one[3];
  }
  starCache.set(key, r);
  return r;
}
const NO_STARS = Object.freeze({});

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
