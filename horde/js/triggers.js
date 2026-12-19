// Triggered abilities ("When this creature enters, …"): reading them from card text, and finding which ones an action
// set off by comparing the state before and after it. Pure. What their effects do: effects.js. See docs/ABILITIES.md.
import { parseSubject, parseWho, singular } from './cardtext.js';
import { moreTokens } from './replace.js';
import { joinLines, readActivated } from './activated.js';
import { condition, holds } from './effects/conditions.js';
import { says } from './effects/words.js';
import { combatStrikes, survivorStrikes } from './combat.js';
import { KW_TOGGLES, blockersOf, isArea, seatOf, survivorsTurn, zoneOf } from './game.js';
import { face, isFaceDown, isSpellCard, kwOn, limits, power, printed, reaches, sidesOf } from './rules.js';
import { levelMark } from './levels.js';
import { readAgain } from './again.js';

/** Every kind of event, with the tag the Stack tab shows. */
export const WHENS = { spell: 'Resolves', cast: 'Cast', enters: 'Enters', attacks: 'Attacks', blocks: 'Blocks', blocked: 'Becomes blocked', dies: 'Dies', damaged: 'Damaged',
  hits: 'Deals damage', upkeep: 'Upkeep', combat: 'Combat', end: 'End step', tokens: 'Tokens',
  wounds: 'Deals damage', lose: 'Life lost', discard: 'Discarded', taps: 'Becomes tapped', untaps: 'Becomes untapped', main: 'Main phase', chapter: 'Chapter', level: 'Level up', cycle: 'Cycled',
  gain: 'Life gained', draw: 'Card drawn', sacrifice: 'Sacrificed', counter: 'Counters', activated: 'Activated' };

/* ---------- reading card text ---------- */
// What a subject does, at the end of "Whenever <subject> …" ('~' is the card itself).
const VERBS = [
  [/ enters?(?: the battlefield)?( under your control)?$/, 'enters'],
  [/ attacks?( you(?: or a planeswalker you control)?)?$/, 'attacks'],
  [/ blocks?( a creature)?$/, 'blocks'],                     // `foe`: once for each creature it blocks, or is blocked by
  [/ becomes? blocked(?:( by a creature)| by one or more creatures)?$/, 'blocked'],
  [/ (?:dies?|(?:is|are) put into a graveyard from (?:anywhere|the battlefield)|leaves the battlefield)$/, 'dies'],
  [/ becomes? tapped$/, 'taps'],
  [/ becomes? untapped$/, 'untaps'],
  [/ deals? combat damage to an?(?:other)? creature$/, 'wounds'],              // `of`: the creature hurt
  [/ (?:is|are) dealt damage$/, 'damaged'],
  [/ deals? (?:combat )?damage(?: to (?:a player|an opponent|one or more players))?$/, 'hits'],
];
// Events that aren't "<subject> <verb>".
const FIXED = [
  [/^a source deals damage to ~$/, { when: 'damaged' }],
  [/^you cast this spell$/, { when: 'cast' }],
  [/^you attack$/, { when: 'attacks', subj: { other: false, who: 'you', filter: null, creature: true }, once: true }],
  [/^you create one or more tokens$/, { when: 'tokens', once: true }],
  [/^you create a token$/, { when: 'tokens' }],
  [/^you(?:'re| are) dealt (?:combat )?damage$/, { when: 'lose', by: { who: 'you', combat: true } }],
  [/^you lose life$/, { when: 'lose', by: { who: 'you' } }],
  [/^an opponent loses life$/, { when: 'lose', by: { who: 'opp' } }],
  [/^you discard a card$/, { when: 'discard', by: { who: 'you' } }],
  [/^an opponent discards a card$/, { when: 'discard', by: { who: 'opp' } }],
  [/^~ and at least two other creatures attack$/, { when: 'attacks', min: 3 }],
  [/^one or more creatures attack one of your opponents(?: or a planeswalker they control)?$/, { when: 'attacks', subj: { other: false, who: 'you', filter: null, creature: true }, once: true }],
  [/^your (?:first|precombat) main phase$/, { when: 'main', turn: 'you' }],
  [/^each opponent's upkeep$/, { when: 'upkeep', turn: 'opp' }],
  [/^each opponent's end step$/, { when: 'end', turn: 'opp' }],
  [/^your upkeep$/, { when: 'upkeep', turn: 'you' }],
  [/^each (?:player's )?upkeep$/, { when: 'upkeep', turn: 'each' }],
  [/^your end step$/, { when: 'end', turn: 'you' }],
  [/^(?:the|each) end step$/, { when: 'end', turn: 'each' }],
  [/^combat on your turn$/, { when: 'combat', turn: 'you' }],
  [/^each combat$/, { when: 'combat', turn: 'each' }],
];
// Keyword abilities that are triggers: [keyword, when, the text they stand for (n: its number)].
const WORDS = ['no', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const some = (n, one) => `${WORDS[n] || n} ${one}${n === 1 ? '' : 's'}`;
const KEYWORDS = [
  ['cascade', 'cast', () => 'cascade'],
  ['annihilator', 'attacks', n => `defending player sacrifices ${some(n, 'permanent')} of their choice`],
  ['ingest', 'hits', () => 'that player exiles the top card of their library'],
  ['battle cry', 'attacks', () => 'each other attacking creature gets +1/+0 until end of turn'],
  ['melee', 'attacks', () => 'it gets +1/+1 until end of turn for each opponent you attacked this combat'],
  ['training', 'attacks', () => 'if it attacks with a creature with greater power, put a +1/+1 counter on it'],
  ['mentor', 'attacks', () => 'put a +1/+1 counter on target attacking creature with lesser power'],
  ['mobilize', 'attacks', n => `create ${some(n, '1/1 red Warrior creature token')} that ${n === 1 ? 'is' : 'are'} tapped and attacking. Sacrifice them at the beginning of the next end step`],
  ['afterlife', 'dies', n => `create ${some(n, '1/1 white and black Spirit creature token')} with flying`],
  ['persist', 'dies', () => 'if it had no -1/-1 counters on it, return it to the battlefield with a -1/-1 counter on it'],
  ['undying', 'dies', () => 'if it had no +1/+1 counters on it, return it to the battlefield with a +1/+1 counter on it'],
  ['modular', 'dies', () => 'you may put its +1/+1 counters on target artifact creature'],
];
const KEYWORD_ITEM = /^[a-z][a-z' -]*(?: \d+)?$/;
// Lines of an instant or sorcery that are about casting it, not about what it does.
const CASTING = /^(?:flashback|convoke|devoid|buyback|(?:basic )?[a-z]*cycling|storm|kicker|multikicker|overload|surge|foretell|suspend|cascade|delve|affinity|escape|rebound|split second|replicate|retrace|jump-start|madness|aftermath|spectacle|improvise|a deck can have|this spell costs|you may cast this spell)\b/i;
// The table already gives haste from such text (kwGrants), and doesn't track mana.
const SKIP = /^(?:(?:you may |you )?add \{|(?:it|they|that creature|those creatures) gains? haste(?: until end of turn)?\.?$)/i;

const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clean = t => t.replace(/\s*\([^)]*\)/g, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/−/g, '-');
// The card's own name, and "this creature" and the like, as '~'.
function selfless(t, name) {
  const front = name.split(' // ')[0];
  for (const n of new Set([front, front.split(',')[0]])) if (n) t = t.replace(new RegExp(`(?<![\\w'])${escRe(clean(n))}(?![\\w])`, 'g'), '~');
  // "When Loran enters", for Loran of the Third Path: its first name, only as what does it.
  const first = front.split(' ')[0];
  if (first !== front) t = t.replace(new RegExp(`^${escRe(clean(first))}(?= (?:enters|attacks|dies|blocks|deals|becomes|and|or) ?)`), '~');
  return t.replace(/\bthis (?:creature|permanent|enchantment|artifact|vehicle|token|land|aura|equipment|planeswalker|saga|class|spacecraft|planet|card)\b/gi, '~').replace(/ of the chosen (?:creature )?(?:type|color)\b/g, ' @chosen');
}
// "… with haste": any keyword the table knows (kwOn: by text, from another card or switched on).
const WITH_KW = new RegExp(` with (${KW_TOGGLES.join('|')})(?:$|(?= enters))`);
// "another Zombie", "one or more tokens you control", "a creature with defender" → a subject (parseSubject's, plus
// `creature`: only creatures, `kw`, `once`), or null if it isn't understood.
function subject(h) {
  const once = /^one or more /.test(h);
  h = h.replace(/^one or more (other )?/, 'all $1').replace(/^another /, 'each other ').replace(/^an? /, 'each ');
  h = h.replace(/^all ((?:other )?(?:[a-z]+ )*?(?:artifact|enchantment|planeswalker))s\b/, 'each $1');            // a card type, not a creature type
  if (/^(?:each )?(?:equipped|enchanted) (?:creature|permanent|artifact|land)$/.test(h)) return { other: true, who: 'all', filter: null, attached: true, any: true };
  h = h.replace(/ enchanted player controls$/, ' an opponent controls');
  let kw = null;
  h = h.replace(WITH_KW, (m, a) => { kw = a; return ''; });
  const thing = h.replace(/^(?:each|all) (?:other )?/, '').replace(/ (?:you control|an opponent controls|your opponents control)$/, '');
  const any = /^permanents?$/.test(thing), land = /^lands?$/.test(thing);
  if (any || land) h = h.replace(/\b(?:permanent|land)s?\b/, 'creature');
  // "a creature or planeswalker", "an artifact": any permanent of those types, not only creatures.
  const types = /^(?:(?:creature|artifact|enchantment|planeswalker|land)s?(?:,? or |, |$))+$/.test(thing) && !/^creatures?$/.test(thing) && !land ? thing.split(/,? or |, /).map(singular) : null;
  if (types) h = h.replace(thing, `creature${once ? 's' : ''}`);
  const s = parseWho(h);
  if (!s) return null;
  if (types) return { ...s, filter: types.map(x => [['type', x]]), any: true, ...(kw && { kw }), ...(once && { once }) };
  if (any || land || /^(?:noncreature )?tokens?$/.test(thing)) s.any = true;
  if (land) s.filter = [[['type', 'land']]];
  return { ...s, ...(/\bcreatures?\b/.test(thing) && { creature: true }), ...(kw && { kw }), ...(once && { once }) };
}
// "a red spell", "a creature spell with infect", "an instant or sorcery spell" (after "you cast", "an opponent casts").
function spellSubject(who, h) {
  const m = h.match(/^an? (?:([a-z, ]+?) )?spell(?: with (?:(infect|flying|defender)|mana value (\d+) or (less|greater)))?( @chosen)?$/);
  if (!m) return null;
  const s = { other: true, who, filter: null, ...(m[2] && { kw: m[2] }), ...(m[3] && { pt: { what: 'm', op: m[4], n: +m[3] } }), ...(m[5] && { chosen: true }) };
  if (!m[1]) return s;
  if (m[1] === 'noncreature') return { ...s, not: 'creature' };
  if (m[1] === 'historic') return { ...s, filter: [[['type', 'artifact']], [['super', 'legendary']], [['sub', 'saga', 'saga']]] };
  const types = m[1].split(/,? or |, /);
  if (types.every(t => /^(?:instant|sorcery|creature|artifact|enchantment|planeswalker)$/.test(t))) return { ...s, filter: types.map(t => [['type', t]]) };
  const alts = types.map(t => parseSubject(`each ${t} creature`)?.filter?.[0]);          // ("an Aura, Equipment, or Vehicle spell")
  return alts.every(Boolean) ? { ...s, filter: alts } : null;
}
/* What players do: gain life, draw, sacrifice, put counters. `by` says who and when: { who, nth: [2] ("your second card each
 * turn"), during: 'you' | 'opp' | 'they' (whose turn), notStep (not the turn's own draw), each (once per counter), any (any kind) }. */
const WHO = { you: 'you', 'an opponent': 'opp', 'a player': 'all' };
const NTH = ['first', 'second', 'third', 'fourth', 'fifth'];
const duringOf = t => (/during (?:each of )?your turns?$/.test(t) ? 'you' : /during an opponent's turn$/.test(t) ? 'opp' : /during their turn$/.test(t) ? 'they' : undefined);
const tidyBy = by => Object.fromEntries(Object.entries(by).filter(([, v]) => v));
// "a Clue or Food", "another nontoken permanent", "this artifact or another artifact": what was sacrificed.
function sacSubject(h, who) {
  if (h === '~') return { subj: null };
  const self = h.startsWith('~ or ');
  if (self) h = h.slice(5);
  const m = h.match(/^(one or more other|one or more|another|an?) (.+)$/);
  if (!m) return null;
  const filter = [];
  for (const alt of m[2].split(/,? or (?:an? |another )?/)) {
    const atoms = [], words = alt.replace(/^nontoken /, () => { atoms.push(['nontoken']); return ''; });
    if (/^(?:creature|land|planeswalker)s?$/.test(words)) atoms.push(['type', words.replace(/s$/, '')]);
    else if (!/^permanents?$/.test(words)) {
      const p = parseSubject(`each ${words}`);
      if (!p?.filter || p.filter.length !== 1 || p.who !== 'all') return null;
      atoms.push(...p.filter[0], ...(/\bcreature/.test(words) ? [['type', 'creature']] : []));
    }
    filter.push(atoms);
  }
  return { subj: { other: /other/.test(m[1]), who, filter: filter.some(x => !x.length) ? null : filter, ...(self && { self }) }, ...(/^one or more/.test(m[1]) && { once: true }) };
}
const COUNT = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
function playerEvent(e) {
  // "You attack with two or more creatures", "with one or more Birds": once, if that many attack.
  const w = e.match(/^you attack with ([a-z]+) or more ([a-z ]+)$/), least = w ? COUNT.indexOf(w[1]) + 1 : 0, whom = least && subject(`one or more ${w[2]} you control`);
  if (whom) { const { once, ...subj } = whom; return [{ when: 'attacks', subj, once, ...(least > 1 && { min: least }) }]; }
  let m = e.match(/^(you|an opponent|a player) gains?(?: or loses?)? life( for the first time)?( each turn| during your turn| during each of your turns)?$/);
  if (m) return (!m[2] || m[3]) && [{ when: 'gain', by: tidyBy({ who: WHO[m[1]], nth: m[2] && [1], during: duringOf(e) }) }];
  m = e.match(/^(you|an opponent|a player) draws? (?:(a card)|(one or more cards)|(?:your|their) (\w+)(?: or (\w+))? card)( each turn| during your turn| during an opponent's turn| during their turn| except the first one (?:you|they) draw in each of (?:your|their) draw steps)?$/);
  if (m) {
    const nth = [m[4], m[5]].filter(Boolean).map(w => NTH.indexOf(w) + 1);
    if (nth.includes(0) || (nth.length && (!m[6] || /except/.test(m[6])))) return null;
    return [{ when: 'draw', by: tidyBy({ who: WHO[m[1]], nth: nth.length && nth, during: duringOf(e), notStep: /except/.test(m[6] || '') }), ...(m[3] && { once: true }) }];
  }
  // Cycling is discarding too: "cycle or discard" is one event. `self`: "when you cycle this card", from wherever it went.
  if (e === 'you cycle ~') return [{ when: 'cycle', by: { who: 'you', self: true } }];
  m = e.match(/^(you|an opponent|a player) cycles?( or discards?)? (?:a|another) card( for the first time each turn)?$/);
  if (m) return m[2] && m[3] ? null : [{ when: m[2] ? 'discard' : 'cycle', by: tidyBy({ who: WHO[m[1]], nth: m[3] && [1] }) }];
  if (e === 'you create or sacrifice a token') return [...parseEvent('you create a token'), ...playerEvent('you sacrifice a token')];
  m = e.match(/^(you|an opponent|a player) sacrifices? (.+?)( during your turn)?$/);
  if (m) { const r = sacSubject(m[2], WHO[m[1]]); return r && [{ when: 'sacrifice', ...r, ...(m[3] && { by: { during: 'you' } }) }]; }
  m = e.match(/^(?:(you) put )?(one or more|an?) ([+-]1\/[+-]1 )?counters? (?:(?:is|are) put )?on (.+)$/);
  if (m && !m[1] === / (?:is|are) put on /.test(e)) {
    const minus = m[3]?.startsWith('-'), by = tidyBy({ each: m[2] !== 'one or more', any: !m[3], minus });
    let h = m[4];
    if (h === '~') return [{ when: 'counter', subj: null, by }];
    const self = h.startsWith('~ or ');
    if (self) h = h.slice(5);
    const s = subject(h);
    if (!s) return null;
    const { once, ...subj } = s;
    // Nobody is asked who puts a counter on: "you put" is taken as "on yours".
    return [{ when: 'counter', subj: { ...subj, ...(m[1] && !minus && subj.who === 'all' && { who: 'you' }), ...(self && { self }) }, by, ...(once && { once }) }];
  }
  return null;
}
// One event, "~ enters or attacks" → [{ when, subj, turn, once }], or null.
function parseEvent(e) {
  e = e.replace(/^(an? .+) is put into an opponent's graveyard$/, '$1 an opponent controls dies');
  for (const [re, r] of FIXED) if (re.test(e)) return [r];
  const p = playerEvent(e);
  if (p) return p;
  const c = e.match(/^(you|an opponent|a player) casts? (?:or cop(?:y|ies) )?(.+)$/);             // (the table sees no copies of spells)
  if (c) { const subj = spellSubject(c[1] === 'you' ? 'you' : c[1] === 'an opponent' ? 'opp' : 'all', c[2]); return subj && [{ when: 'cast', subj }]; }
  // Two events of one card: "~ enters or attacks", "~ enters and whenever you cast a spell with…" (the half it knows).
  const two = e.match(/^(.+?) (enters?|attacks?|dies?|blocks?) or (attacks?|dies?|blocks?|becomes? blocked(?: by a creature)?)$/);
  if (two) {
    if (/ by a creature$/.test(two[3])) two[2] += ' a creature';              // "blocks or becomes blocked by a creature"
    const a = parseEvent(`${two[1]} ${two[2]}`), b = parseEvent(`${two[1]} ${two[3]}`); return a && b && [...a, ...b];
  }
  const half = e.split(/ and when(?:ever)? /);
  // "When ~ enters or is put into a graveyard from the battlefield"; what becomes a target isn't seen.
  const other = e.match(/^(.+?) (enters|attacks) or (?:(is put into a graveyard from the battlefield)|becomes the target of a spell(?: or ability)?)$/);
  if (other) { const a = parseEvent(`${other[1]} ${other[2]}`); return a && (other[3] ? [...a, ...parseEvent(`${other[1]} ${other[3]}`)] : a); }
  if (half.length === 2) { const r = half.flatMap(x => parseEvent(x) || []); return r.length ? r : null; }
  for (const [re, when] of VERBS) {
    const m = e.match(re);
    if (!m) continue;
    let h = e.slice(0, m.index) + (when === 'enters' && m[1] ? ' you control' : '');
    const foe = !!m[1] && (when === 'blocks' || when === 'blocked');
    if (h === '~') return foe ? [{ when, subj: null, foe }] : m[1] ? null : [{ when, subj: null }];
    const self = h.startsWith('~ or ');
    if (self) h = h.slice(5);
    const subj = subject(h);
    if (!subj) return null;
    const { once, ...rest } = subj;
    if (when === 'attacks' && m[1]) rest.who = 'opp';                      // "attacks you"
    return [{ when, subj: { ...rest, ...(self && { self }) }, ...(once && { once }), ...(foe && { foe }) }];
  }
  return null;
}
// `cap`: at most once each turn.
const CAP = /\s*\bThis ability triggers only once each turn\.?/i;
const entry = (r, effect, line) => ({ when: r.when, subj: r.subj || null, ...(r.turn && { turn: r.turn }), ...(r.once && { once: true }), ...(r.min && { min: r.min }), ...(r.by && { by: r.by }), ...(r.foe && { foe: true }),
  ...(CAP.test(effect) && { cap: true }), effect: effect.replace(CAP, ''), line });
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const isSpellType = type => /\b(?:Instant|Sorcery)\b/.test(type) && !/\b(?:Creature|Artifact|Enchantment|Land|Planeswalker|Battle)\b/.test(type.split(' // ')[0]);

// A line of keywords ("Trample, annihilator 2"): those that are triggers.
function keywordEntries(line) {
  const items = line.toLowerCase().replace(/\.$/, '').split(/[,;] */), out = [];
  if (!items.every(x => KEYWORD_ITEM.test(x))) return out;
  for (const x of items) for (const [kw, when, says] of KEYWORDS) {       // ("Cascade, cascade": each is an ability of its own)
    const k = x.match(new RegExp(`^${kw}(?: (\\d+))?$`));
    if (!k) continue;
    const effect = says(+k[1] || 1), name = x[0].toUpperCase() + x.slice(1);
    out.push(entry({ when }, effect, effect === x ? name : `${name}: ${effect}`));
  }
  return out;
}
function parseTriggers(text, type, name) {
  const lines = joinLines(clean(text).split('\n').map(l => l.trim()).filter(Boolean)), out = [];      // (with its modes, its die's table)
  if (isSpellType(type)) {
    const own = lines.filter(l => /^When you cycle /i.test(l)), t = lines.filter(l => !CASTING.test(l) && !own.includes(l)).join('\n');
    return [...(t ? [entry({ when: 'spell' }, t, t)] : []), ...own.length ? parseTriggers(own.join('\n'), 'Enchantment', name) : [], ...lines.flatMap(l => keywordEntries(l).filter(x => x.when === 'cast'))];
  }
  for (const line of lines) {
    const lv = line.match(/^When this class becomes level (\d+), ([\s\S]+)$/i);
    if (lv) { out.push({ ...entry({ when: 'level' }, lv[2], line), n: +lv[1] }); continue; }
    const m = line.replace(/^[^—"•\n]{1,40} — (?=When|At )/, '').match(/^(?:When|Whenever|At the beginning of) ([\s\S]+)$/);       // without "Enrage — "
    if (m) {
      // The event ends at the first comma that leaves one it knows ("a Kraken, Leviathan, or Serpent you control attacks, …").
      for (let at = m[1].indexOf(', '); at >= 0; at = m[1].indexOf(', ', at + 1)) {
        const ev = parseEvent(selfless(m[1].slice(0, at), name).toLowerCase()), effect = m[1].slice(at + 2);
        if (!ev) continue;
        if (!SKIP.test(effect)) for (const r of ev) out.push(entry(r, effect, line));
        break;
      }
      continue;
    }
    // A Saga's chapters: "II, III — …". After the last one it is sacrificed, unless it says what becomes of it.
    const ch = /\bSaga\b/.test(type) && line.match(/^([IVX]+(?:, [IVX]+)*) — ([\s\S]+)$/);
    if (ch) {
      const nums = ch[1].split(', ').map(r => ROMAN.indexOf(r) + 1), final = line === lines.filter(l => /^[IVX]+(?:, [IVX]+)* — /.test(l)).at(-1);
      nums.forEach(n => out.push({ ...entry({ when: 'chapter' }, ch[2] + (final && n === nums.at(-1) && !/\bthis saga\b/i.test(ch[2]) ? '\nSacrifice this Saga.' : ''), line), n }));
      continue;
    }
    if (moreTokens(line)) { if (/\bmay\b/i.test(line)) out.push(entry({ when: 'tokens', once: true }, line, line)); continue; }      // the others apply by themselves (replace.js)
    if (/^cumulative upkeep/i.test(line)) { out.push(entry({ when: 'upkeep', turn: 'you' }, 'pay its cumulative upkeep or sacrifice it', line)); continue; }
    out.push(...keywordEntries(line));
  }
  return out;
}
const NONE = Object.freeze([]), cache = new Map();
/** The triggered abilities of a card's text; an instant's or sorcery's whole effect as one entry (see docs/ABILITIES.md). */
export function readTriggers(text, type = '', name = '') {
  if (!text) return NONE;
  const key = `${name}\0${type}\0${text}`;
  let r = cache.get(key);
  if (!r) { r = parseTriggers(text, type, name); cache.set(key, r = r.length ? r : NONE); }
  return r;
}
const triggersOf = (db, c) => { if (!db[c.ref] || isFaceDown(db, c)) return NONE; const f = face(db, c); return readTriggers(f.text, f.type, f.name || c.name); };
/** The ability or spell something on the stack is, or null (its card data isn't loaded, or changed). `text`: one that another made. */
export function triggerOf(db, item) {
  if (item.text) return { when: item.when, subj: null, effect: item.text, line: says(item.text, item.name) };
  if (item.when === 'activated') {
    const f = db[item.ref] && !isFaceDown(db, item) ? face(db, item) : {}, a = readActivated(f.text, f.type, f.name || item.name)[item.i];
    return a ? { when: 'activated', subj: null, effect: a.resolves, line: a.line } : null;
  }
  const ts = triggersOf(db, item);
  return (item.when === 'spell' ? ts.find(t => t.when === 'spell') : ts[item.i]) || null;
}

/* ---------- which ones an action set off ---------- */
// Actions that move whole decks around, or change nothing a card reacts to.
const QUIET = new Set(['ROLL', 'STACK_PUSH', 'STACK_POP', 'STACK_ORDER', 'STACK_STEP', 'DELAY', 'NOTE', 'SEAT', 'SEAT_DECK', 'SEAT_MULLIGAN', 'SEAT_SHUFFLE', 'SHUFFLE', 'POISON', 'ANTHEM',
  'PUMP', 'ANIMATE', 'KW', 'SIDE_KW', 'BOOST', 'CHOOSE', 'LANE', 'ORDER', 'SEAT_MOD', 'SET_OPT', 'AREA_NAME', 'SEAT_TOP', 'REVEAL', 'REVEAL_OK', 'TAKE', 'FLIP', 'COPY', 'ATTACH']);
const onBoards = s => new Set(sidesOf(s).flatMap(zs => zs.battlefield));
const isCreature = (db, c) => { const t = face(db, c).type; return t ? /\bCreature\b/.test(t) : !!c.creature; };
// A token taken off the battlefield is gone from the state: the action says whether it died.
const killed = a => a.t === 'SBA' || a.t === 'END_COMBAT' || a.t === 'SURVIVOR_ATTACK' || (a.t === 'MOVE' && a.to === 'graveyard');

/** What action `a` (state `prev` → `s`) set off: an item for each time, in the order it happened (docs/ABILITIES.md). */
export function newTriggers(prev, s, db, a) {
  if (!prev || !s || !a || prev === s || QUIET.has(a.t)) return [];
  const was = onBoards(prev), now = onBoards(s), items = [];
  // `amt`: the damage dealt, or how many cards did it ("that many" in its effect).
  const turnNow = [prev.turn, prev.sTurn || 1, prev.setupLeft || 0, +survivorsTurn(prev)].join('.');
  const add = (src, i, t, of, amt = 0) => {
    if (t.cap && items.some(x => x.srcs[0] === src.id && x.when === t.when && x.i === i)) return;          // once each turn (the reducer knows about earlier in the turn)
    const it = { ref: src.ref, name: src.name, ...(src.flipped && { flipped: true }), when: t.when, i, ...(src.owner && { owner: src.owner }), ...(t.cap && { cap: turnNow }), srcs: [src.id], ...levelMark(printed(db, src), src),
      ...(of.length && { of: of.slice(0, 500) }), ...(amt > 0 && { amt: Math.min(99999, amt) }) };
    const cond = condition(t.effect, src.name);
    if (!cond || holds(s, db, it, cond.words) !== false) items.push(it);
  };
  // Who watches: the cards on a battlefield, as they are now, or as they were (they see what dies with them).
  const watchers = (st, ids) => [...ids].flatMap(id => { const c = st.cards[id], ts = c ? triggersOf(db, c) : NONE; return ts.length ? [{ c, ts }] : []; });
  let nowW = null, wasW = null;
  const watch = old => (old ? wasW ||= watchers(prev, was) : nowW ||= watchers(s, now));
  // Whose turn it is now, for "during your turn": `who` did it, `w` is the card that says it.
  const inTurn = (w, by, who, st = s) => !by?.during || survivorsTurn(st) === (by.during === 'you' ? !!w.owner : by.during === 'opp' ? !w.owner : !!who);
  // `cards` did `when`: their own abilities, then those of the cards watching.
  const fire = (when, cards, old = false, amt = () => 0) => {
    if (!cards.length) return;
    for (const c of cards) triggersOf(db, c).forEach((t, i) => { if (t.when === when && !t.subj && !(t.min > cards.filter(x => (x.owner || '') === (c.owner || '')).length) && inTurn(c, t.by, c.owner)) add(c, i, t, [], amt(c)); });
    for (const { c: w, ts } of watch(old)) ts.forEach((t, i) => {
      if (t.when !== when || !t.subj || !inTurn(w, t.by, w.owner)) return;
      const hit = cards.filter(c => (t.subj.self && c.id === w.id) || (seen(w, c, t.subj) && (when !== 'dies' || t.subj.any || isCreature(db, c))));
      if (t.once) { if (hit.length >= (t.min || 1)) add(w, i, t, hit.map(c => c.id), hit.reduce((n, c) => n + amt(c), 0) || hit.length); } else for (const c of hit) add(w, i, t, [c.id], amt(c));
    });
  };
  // (An Equipment falls off what died; it was on it before.)
  const on = (w, c) => w.attachedTo === c.id || prev.cards[w.id]?.attachedTo === c.id;
  const seen = (w, c, b) => !isFaceDown(db, c) && (!b.attached || on(w, c)) && limits(s.cards[c.id] ? s : prev, db, w, c, face(db, c), b) && reaches(db, w, c, face(db, c), b.self ? { ...b, self: false } : b) && (!b.creature || isCreature(db, c))
    && (!b.kw || kwOn(s, db, c, b.kw)) && !(b.not && new RegExp(`\\b${b.not}\\b`, 'i').test(face(db, c).type || ''));
  const turn = (when, survivors, each = false) => {
    for (const { c, ts } of watch(false)) ts.forEach((t, i) => { if (t.when === when && (each || t.turn === 'each' || (!!c.owner === survivors) === (t.turn !== 'opp'))) add(c, i, t, []); });
    // "At the beginning of the next end step": made earlier by another effect, once.
    for (const { id, turn: whose, ...x } of prev.delayed || []) if (x.when === when && (each || whose === 'each' || !!x.owner === survivors)) items.push({ ...x, from: id });
  };
  const zoneWas = id => (prev.cards[id] ? zoneOf(prev, id) : null);

  // Cast: the Horde's revealed cards and what goes on the stack; a Survivor's nonland card played from a hand, command zone or area.
  const stacks = st => sidesOf(st).flatMap(zs => zs.stack || []), moved = a.t === 'CAST_REVEALED' ? (prev.zones.reveal || []).filter(id => !(s.zones.reveal || []).includes(id))
    : stacks(s).filter(id => !stacks(prev).includes(id));
  const played = [...now].filter(id => !was.has(id) && s.cards[id].owner && (['hand', 'command'].includes(zoneWas(id)) || isArea(zoneWas(id))) && !/\bLand\b/.test(face(db, s.cards[id]).type || ''));
  // What a cascade or a discover found and played was cast too, so its own cascade triggers.
  if (a.t === 'DIG' && /^(?:Cascade|Discover)\b/.test(a.title || '')) for (const id of now) if (zoneWas(id) === 'library' && !/\bLand\b/.test(face(db, s.cards[id]).type || '')) played.push(id);
  fire('cast', [...moved, ...played].map(id => s.cards[id]).filter(c => c && !c.token && !isFaceDown(db, c)));

  const came = [...now].filter(id => !was.has(id)).map(id => s.cards[id]).filter(c => !isSpellCard(db, c));
  fire('enters', came);
  // Tokens made by one effect, the ones a replacement added among them.
  if (a.t === 'CREATE' || a.t === 'CLONE') {
    const made = [...now].filter(id => !prev.cards[id]).map(id => s.cards[id]), ids = made.map(c => c.id);
    for (const { c: w, ts } of made.length ? watch(true) : []) if ((w.owner || '') === (made[0].owner || '')) ts.forEach((t, i) => {
      if (t.when === 'tokens') for (let j = t.once ? 1 : made.length; j > 0; j--) add(w, i, t, t.once ? ids : [ids[ids.length - j]], t.once ? ids.length : 1);
    });
  }
  const left = [...was].filter(id => !now.has(id) && (s.cards[id] ? zoneOf(s, id) === 'graveyard' : killed(a))).map(id => prev.cards[id]);
  // Any card's own "put into a graveyard" counts; others watch creatures, unless they say otherwise (`any`).
  fire('dies', left, true);

  if (a.sac) fire('sacrifice', (a.ids || []).filter(id => was.has(id) && !now.has(id)).map(id => prev.cards[id]), true);
  // Life gained and cards drawn, by each side that did ('' is the Horde).
  const sides = ['', ...Object.keys(s.seats || {})], of = (st, k) => (k ? st.seats?.[k] : st) || {}, newTurn = (s.sTurn || 1) !== (prev.sTurn || 1);
  const byPlayer = (when, k, f, st = s) => { for (const { c: w, ts } of watch(false)) ts.forEach((t, i) => {
    if (t.when === when && (t.by.who === 'all' || (t.by.who === 'you' ? (w.owner || '') === k : !w.owner !== !k)) && inTurn(w, t.by, k, st)) f(w, i, t);
  }); };
  if ((a.t === 'LIFE' || a.t === 'HORDE_LIFE') && a.d > 0) for (const k of sides) {
    const first = !of(prev, k).gained;
    if (of(s, k).gained > (of(prev, k).gained || 0)) byPlayer('gain', k, (w, i, t) => { if (!t.by.nth || first) add(w, i, t, [], a.d); });
  }
  // Lifelink: each creature's damage is a gain of its own, in the turn the combat was in.
  if (a.gain && prev !== s) {
    const times = {};
    for (const [id, n] of a.gain) {
      const c = prev.cards[id], k = c?.owner || '';
      if (!c || !(n > 0) || (!k && prev.hordeLife == null)) continue;
      const first = !((of(prev, k).gained || 0) + (times[k] || 0));
      times[k] = (times[k] || 0) + 1;
      byPlayer('gain', k, (w, i, t) => { if (!t.by.nth || first) add(w, i, t, [], n); }, prev);
    }
  }
  for (const k of sides) {
    const had = newTurn ? 0 : of(prev, k).drew || 0, n = (of(s, k).drew || 0) - had, step = newTurn || a.t === 'SEAT_KEEP' ? 1 : 0;
    if (n > 0) byPlayer('draw', k, (w, i, t) => {
      const hits = t.by.nth ? t.by.nth.filter(x => x > had && x <= had + n).length : n - (t.by.notStep ? step : 0);
      const from = items.length;
      if (t.once) { if (hits > 0) add(w, i, t, [], hits); } else for (let j = hits; j > 0; j--) add(w, i, t, []);
      if (newTurn) for (const x of items.slice(from)) x.next = true;             // after that turn's upkeep (stack.js)
    });
  }
  // Life lost and damage taken, by the Horde or by the Survivors (their life is shared). A Horde without a life total loses cards instead.
  const fight = ['END_COMBAT', 'SURVIVOR_ATTACK'].includes(a.t), dmg = a.t === 'DAMAGE_HORDE' ? a.n ?? 1 : a.t === 'SURVIVOR_ATTACK' ? a.damage : 0;
  for (const [horde, n] of [[true, prev.hordeLife != null ? prev.hordeLife - (s.hordeLife ?? 0) : prev.zones.library.length ? dmg : 0], [false, prev.life > 0 ? prev.life - s.life : 0]]) if (n > 0)
    for (const { c: w, ts } of watch(false)) ts.forEach((t, i) => { if (t.when === 'lose' && (t.by.who === 'you') === (!w.owner === horde) && (!t.by.combat || fight)) add(w, i, t, [], n); });
  if (a.t === 'MOVE' && a.to === 'graveyard') for (const id of a.ids || []) {
    const c = prev.cards[id], k = c?.owner || '';
    if (c && zoneWas(id) === 'hand' && s.cards[id] && zoneOf(s, id) === 'graveyard') {
      byPlayer('discard', k, (w, i, t) => add(w, i, t, [id]));
      if (!a.cycle) continue;
      triggersOf(db, s.cards[id]).forEach((t, i) => { if (t.when === 'cycle' && t.by.self) add(s.cards[id], i, t, []); });
      byPlayer('cycle', k, (w, i, t) => { if (!t.by.self && !(t.by.nth && of(prev, k).cycled)) add(w, i, t, [id]); });
    }
  }
  // Tapped and untapped, by an attack, a click or a new turn. (What enters tapped doesn't become tapped.)
  const turned = v => [...now].filter(id => was.has(id) && !!prev.cards[id].tapped !== v && !!s.cards[id].tapped === v).map(id => s.cards[id]);
  fire('untaps', turned(false)); fire('taps', turned(true));
  if (a.t === 'LEVEL') for (const id of new Set(a.ids)) if (now.has(id)) triggersOf(db, s.cards[id]).forEach((t, i) => {
    if (t.when === 'level' && t.n > (prev.cards[id]?.level || 1) && t.n <= (s.cards[id].level || 1)) add(s.cards[id], i, t, []);
  });
  if (a.t === 'COUNTER' || (['END_COMBAT', 'SURVIVOR_ATTACK'].includes(a.t) && a.counters)) {
    const up = (c, o, k) => Math.max(0, (c[k] || 0) - (o?.[k] || 0)), plus = c => Math.max(0, c?.counters || 0), minus = c => Math.max(0, -(c?.counters || 0));
    const put = [...new Set(a.ids || a.counters.map(x => x[0]))].filter(id => now.has(id)).map(id => {
      const c = s.cards[id], o = prev.cards[id], p = Math.max(0, plus(c) - plus(o));
      return { c, p, m: Math.max(0, minus(c) - minus(o)), all: p + Math.max(0, minus(c) - minus(o)) + up(c, o, 'marks') + up(c, o, 'loy') };
    });
    // A Saga's lore counters (rules.js `lore` puts them on): each chapter they reach.
    for (const { c } of put) triggersOf(db, c).forEach((t, i) => { if (t.when === 'chapter' && t.n > (prev.cards[c.id]?.marks || 0) && t.n <= (c.marks || 0)) add(c, i, t, []); });
    for (const { c: w, ts } of watch(false)) ts.forEach((t, i) => {
      if (t.when !== 'counter') return;
      const hit = put.map(x => ({ c: x.c, n: t.by.any ? x.all : t.by.minus ? x.m : x.p })).filter(x => x.n && (x.c.id === w.id ? !t.subj || t.subj.self || seen(w, x.c, t.subj) : t.subj && seen(w, x.c, t.subj)));
      if (t.once) { if (hit.length) add(w, i, t, hit.map(x => x.c.id), hit.reduce((m, x) => m + x.n, 0)); return; }
      for (const x of hit) for (let j = t.by.each ? x.n : 1; j > 0; j--) add(w, i, t, t.subj ? [x.c.id] : [], t.by.each ? 1 : x.n);
    });
  }

  // Combat damage: what each attacker dealt to the other side (`list`), and the creatures hurt in the blocks of `attackers`.
  const dealt = (list, attackers) => {
    const strikes = new Map(list.map(h => [h.id, h.damage || h.poison]));
    fire('hits', [...strikes.keys()].map(id => prev.cards[id]), false, c => strikes.get(c.id));
    const hurt = new Map(), hit = (c, by) => {
      const n = power(prev, db, by).p;
      if (n <= 0) return;
      hurt.set(c, (hurt.get(c) || 0) + n);
      triggersOf(db, by).forEach((t, i) => { if (t.when === 'wounds' && !t.subj) add(by, i, t, [c.id], n); });
      for (const { c: w, ts } of watch(true)) ts.forEach((t, i) => { if (t.when === 'wounds' && t.subj && seen(w, by, t.subj)) add(w, i, t, [c.id], n); });
    };
    for (const id of attackers) {
      const c = prev.cards[id];
      if (c.blocked) for (const b of blockersOf(c).map(x => prev.cards[x]).filter(x => x && was.has(x.id))) { hit(c, b); hit(b, c); }
    }
    fire('damaged', [...hurt.keys()], true, c => hurt.get(c));
  };
  // Blocks (`when`): `foes(c)`: the creatures on the other end; `isNew(c)`: not only another blocker more.
  const block = (when, cards, foes, isNew) => {
    const plain = cards.filter(isNew);
    for (const c of cards) triggersOf(db, c).forEach((t, i) => {
      if (t.when !== when || t.subj) return;
      if (t.foe) for (const f of foes(c)) add(c, i, t, [f]); else if (isNew(c)) add(c, i, t, []);
    });
    for (const { c: w, ts } of watch(false)) ts.forEach((t, i) => {
      if (t.when !== when || !t.subj) return;
      const hit = (t.foe ? cards : plain).filter(c => (t.subj.self && c.id === w.id) || seen(w, c, t.subj));
      if (t.once) { if (hit.length) add(w, i, t, hit.map(c => c.id), hit.length); } else for (const c of hit) for (let j = t.foe ? foes(c).length : 1; j > 0; j--) add(w, i, t, [c.id]);
    });
  };
  if (a.t === 'BEGIN_COMBAT' || a.t === 'ATTACK') {
    if (s.phase === 'combat') fire('attacks', s.zones.battlefield.filter(id => s.cards[id].attacking && !prev.cards[id]?.attacking).map(id => s.cards[id]));
  } else if (a.t === 'DECLARE_ATTACK') {
    if (prev.step !== 'blocks' && s.step === 'blocks') fire('attacks', (a.ids || []).map(id => s.cards[id]).filter(c => c?.attacking));
  } else if (a.t === 'SURVIVOR_ATTACK') {
    const ids = (a.ids || []).filter(id => prev.cards[id]?.owner && was.has(id));
    if (prev.step !== 'blocks') fire('attacks', ids.map(id => s.cards[id] || prev.cards[id]));                // attacked and dealt its damage at once
    dealt(survivorStrikes(prev, db, ids), ids);
  } else if (a.t === 'BLOCKERS') {
    const fresh = new Set([...now].filter(id => s.cards[id].blockSet && !prev.cards[id]?.blockSet)), on = [...now].map(id => s.cards[id]);
    const by = new Map(on.filter(c => c.attacking).map(c => [c.id, blockersOf(c).filter(id => fresh.has(id))]));
    block('blocks', on.filter(c => c.blocking && fresh.has(c.id)), c => [c.blocking], () => true);
    block('blocked', on.filter(c => c.attacking && (fresh.has(c.id) || by.get(c.id).length)), c => by.get(c.id), c => fresh.has(c.id));
  } else if (a.t === 'END_COMBAT' && prev.phase === 'combat' && s.phase !== 'combat') {
    dealt(combatStrikes(prev, db), prev.zones.battlefield.filter(id => prev.cards[id].attacking));
  }

  // Steps of the turn. The turn a step ends in comes before the one that starts.
  if (a.t === 'END_COMBAT' && prev.phase === 'combat' && s.phase !== 'combat') turn('end', false);
  if (a.t === 'END_SURVIVOR_TURN' && (prev.phase !== s.phase || prev.setupLeft !== s.setupLeft)) turn('end', true);
  if (s.turn > prev.turn) turn('upkeep', false);
  if ((s.sTurn || 1) > (prev.sTurn || 1)) turn('upkeep', true);
  if ((s.sTurn || 1) > (prev.sTurn || 1)) turn('main', true);
  if (s.phase === 'main' && prev.phase !== 'main') turn('main', false);
  if (s.phase === 'combat' && prev.phase !== 'combat') turn('combat', false);
  if (survivorsTurn(s) && s.step === 'combat' && prev.step !== 'combat') turn('combat', true);
  const out = items.filter(x => !x.owner || seatOf(s, x.owner));

  // "That ability triggers an additional time" (again.js): once more for each card that says so. Those that left with what set it off
  // still count for that (603.10). Not for what an earlier effect left for later (`from`): that is no permanent's ability.
  const more = ids => [...ids].flatMap(id => { const c = s.cards[id] && now.has(id) ? s.cards[id] : prev.cards[id], f = c && !isFaceDown(db, c) && face(db, c); return f ? readAgain(f.text, f.name || c.name).map(r => ({ c, r })) : []; });
  const here = out.length ? more(now) : [], gone = out.some(x => x.when === 'dies' || x.when === 'sacrifice') ? more([...was].filter(id => !now.has(id))) : [];
  if (!here.length && !gone.length) return out;
  const card = id => (now.has(id) ? s.cards[id] : was.has(id) ? prev.cards[id] : null), isOne = (w, id, groups) => { const c = card(id); return !!c && groups.some(b => seen(w, c, b)); };
  const again = (x, { c: w, r }) => {
    const src = card(x.srcs[0]);
    if (!src || x.from !== undefined || (w.owner || '') !== (src.owner || '')) return false;
    if (r.cond && holds(s, db, { ref: w.ref, owner: w.owner, srcs: [w.id] }, r.cond) !== true) return false;
    if (r.of) return isOne(w, src.id, r.of);
    // What set it off: the cards it names, or the card itself ("when this creature enters").
    const by = x.of?.length ? x.of : [src.id];
    return r.whens.includes(x.when) && (!r.by || by.some(id => isOne(w, id, r.by))) && (!r.types || by.some(id => r.types.some(t => new RegExp(`\\b${t}\\b`, 'i').test(face(db, s.cards[id] || prev.cards[id]).type || ''))));
  };
  return out.flatMap(x => [x, ...[...here, ...(['dies', 'sacrifice'].includes(x.when) ? gone : [])].filter(d => again(x, d)).map(() => ({ ...x }))]);
}
