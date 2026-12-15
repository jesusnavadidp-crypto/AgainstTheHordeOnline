// Triggered abilities ("When this creature enters, …"): reading them from card text, and finding which ones an action
// set off by comparing the state before and after it. Pure. What their effects do: effects.js. See docs/ABILITIES.md.
import { parseSubject } from './cardtext.js';
import { combatStrikes } from './combat.js';
import { KW_TOGGLES, blockersOf, isArea, seatOf, survivorsTurn, zoneOf } from './game.js';
import { face, isFaceDown, isSpellCard, kwOn, power, reaches, sidesOf } from './rules.js';

/** Every kind of event, with the tag the To do tab shows. */
export const WHENS = { spell: 'Resolves', cast: 'Cast', enters: 'Enters', attacks: 'Attacks', dies: 'Dies', damaged: 'Damaged',
  hits: 'Deals damage', upkeep: 'Upkeep', combat: 'Combat', end: 'End step', tokens: 'Tokens',
  gain: 'Life gained', draw: 'Card drawn', sacrifice: 'Sacrificed', counter: 'Counters' };

/* ---------- reading card text ---------- */
// What a subject does, at the end of "Whenever <subject> …" ('~' is the card itself).
const VERBS = [
  [/ enters?(?: the battlefield)?( under your control)?$/, 'enters'],
  [/ attacks?( you(?: or a planeswalker you control)?)?(?: or blocks?)?$/, 'attacks'],
  [/ (?:dies?|(?:is|are) put into a graveyard from (?:anywhere|the battlefield)|leaves the battlefield)$/, 'dies'],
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
// `says(n, k)` with a 4th item true: printed k times on a line, it is one entry that says so ("Cascade, cascade").
const KEYWORDS = [
  ['cascade', 'cast', (n, k) => (k > 1 ? `cascade ${some(k, 'time')}` : 'cascade'), true],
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
const CASTING = /^(?:flashback|convoke|devoid|buyback|cycling|storm|kicker|multikicker|overload|surge|foretell|suspend|cascade|delve|affinity|escape|rebound|split second|replicate|retrace|jump-start|madness|aftermath|spectacle|improvise|a deck can have|this spell costs|you may cast this spell)\b/i;
// The table already gives haste from such text (kwGrants), and doesn't track mana.
const SKIP = /^(?:(?:you may |you )?add \{|(?:it|they|that creature|those creatures) gains? haste(?: until end of turn)?\.?$)/i;

const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clean = t => t.replace(/\s*\([^)]*\)/g, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/−/g, '-');
// The card's own name, and "this creature" and the like, as '~'.
function selfless(t, name) {
  const front = name.split(' // ')[0];
  for (const n of new Set([front, front.split(',')[0]])) if (n) t = t.replace(new RegExp(`(?<![\\w'])${escRe(clean(n))}(?![\\w])`, 'g'), '~');
  return t.replace(/\bthis (?:creature|permanent|enchantment|artifact|vehicle|token|land|aura|equipment|planeswalker)\b/gi, '~');
}
// "… with haste": any keyword the table knows (kwOn: by text, from another card or switched on).
const WITH_KW = new RegExp(` with (${KW_TOGGLES.join('|')})(?:$|(?= enters))`);
// "another Zombie", "one or more tokens you control", "a creature with defender" → a subject (parseSubject's, plus
// `creature`: only creatures, `kw`, `once`), or null if it isn't understood.
function subject(h) {
  const once = /^one or more /.test(h);
  h = h.replace(/^one or more (other )?/, 'all $1').replace(/^another /, 'each other ').replace(/^an? /, 'each ');
  h = h.replace(/^all ((?:other )?(?:[a-z]+ )*?(?:artifact|enchantment|planeswalker))s\b/, 'each $1');            // a card type, not a creature type
  let kw = null;
  h = h.replace(WITH_KW, (m, a) => { kw = a; return ''; });
  const thing = h.replace(/^(?:each|all) (?:other )?/, '').replace(/ (?:you control|an opponent controls|your opponents control)$/, '');
  const any = /^permanents?$/.test(thing), land = /^lands?$/.test(thing);
  if (any || land) h = h.replace(/\b(?:permanent|land)s?\b/, 'creature');
  const s = parseSubject(h);
  if (!s) return null;
  if (land) s.filter = [[['type', 'land']]];
  return { ...s, ...(/\bcreatures?\b/.test(thing) && { creature: true }), ...(kw && { kw }), ...(once && { once }) };
}
// "a red spell", "a creature spell with infect", "an instant or sorcery spell" (after "you cast", "an opponent casts").
function spellSubject(who, h) {
  const m = h.match(/^an? (?:([a-z ]+?) )?spell(?: with (infect|flying|defender))?$/);
  if (!m) return null;
  const s = { other: true, who, filter: null, ...(m[2] && { kw: m[2] }) };
  if (!m[1]) return s;
  if (m[1] === 'noncreature') return { ...s, not: 'creature' };
  const types = m[1].split(' or ');
  if (types.every(t => /^(?:instant|sorcery|creature|artifact|enchantment|planeswalker)$/.test(t))) return { ...s, filter: types.map(t => [['type', t]]) };
  const p = parseSubject(`each ${m[1]} creature`);
  return p && { ...s, filter: p.filter };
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
  if (e === 'you create or sacrifice a token') return [...parseEvent('you create a token'), ...playerEvent('you sacrifice a token')];
  m = e.match(/^(you|an opponent|a player) sacrifices? (.+?)( during your turn)?$/);
  if (m) { const r = sacSubject(m[2], WHO[m[1]]); return r && [{ when: 'sacrifice', ...r, ...(m[3] && { by: { during: 'you' } }) }]; }
  m = e.match(/^(?:(you) put )?(one or more|an?) (\+1\/\+1 )?counters? (?:(?:is|are) put )?on (.+)$/);
  if (m && !m[1] === / (?:is|are) put on /.test(e)) {
    const by = tidyBy({ each: m[2] !== 'one or more', any: !m[3] });
    let h = m[4];
    if (h === '~') return [{ when: 'counter', subj: null, by }];
    const self = h.startsWith('~ or ');
    if (self) h = h.slice(5);
    const s = subject(h);
    if (!s) return null;
    const { once, ...subj } = s;
    // Nobody is asked who puts a counter on: "you put" is taken as "on yours".
    return [{ when: 'counter', subj: { ...subj, ...(m[1] && subj.who === 'all' && { who: 'you' }), ...(self && { self }) }, by, ...(once && { once }) }];
  }
  return null;
}
// One event, "~ enters or attacks" → [{ when, subj, turn, once }], or null.
function parseEvent(e) {
  for (const [re, r] of FIXED) if (re.test(e)) return [r];
  const p = playerEvent(e);
  if (p) return p;
  const c = e.match(/^(you|an opponent|a player) casts? (.+)$/);
  if (c) { const subj = spellSubject(c[1] === 'you' ? 'you' : c[1] === 'an opponent' ? 'opp' : 'all', c[2]); return subj && [{ when: 'cast', subj }]; }
  // Two events of one card: "~ enters or attacks", "~ enters and whenever you cast a spell with…" (the half it knows).
  const two = e.match(/^(.+?) (enters|attacks|dies) or (attacks|dies)$/);
  if (two) { const a = parseEvent(`${two[1]} ${two[2]}`), b = parseEvent(`${two[1]} ${two[3]}`); return a && b && [...a, ...b]; }
  const half = e.split(/ and when(?:ever)? /);
  if (half.length === 2) { const r = half.flatMap(x => parseEvent(x) || []); return r.length ? r : null; }
  for (const [re, when] of VERBS) {
    const m = e.match(re);
    if (!m) continue;
    let h = e.slice(0, m.index) + (when === 'enters' && m[1] ? ' you control' : '');
    if (h === '~') return m[1] ? null : [{ when, subj: null }];
    const self = h.startsWith('~ or ');
    if (self) h = h.slice(5);
    const subj = subject(h);
    if (!subj) return null;
    const { once, ...rest } = subj;
    if (when === 'attacks' && m[1]) rest.who = 'opp';                      // "attacks you"
    return [{ when, subj: { ...rest, ...(self && { self }) }, ...(once && { once }) }];
  }
  return null;
}
// "If one or more tokens would be created under your control, those tokens plus that many Squirrels are created instead" (and
// "twice that many"; "If you would create one or more Treasure tokens, instead create those tokens plus an additional Treasure
// token"). Not triggers, but to the players it is the same: tokens were made, so these come too. `add`: 'same' (more of those
// tokens, `mult` times as many in all) or 'plus' (others). `kind`: only tokens of this type ("creature", "treasure").
function moreTokens(line) {
  const one = line.match(/^If you would create an? ([a-z]+) token, instead create an? \1 token and an? (.+?) token\.?$/i);       // Bilbo
  if (one) return [{ when: 'tokens', who: 'you', kind: one[1].toLowerCase(), add: 'plus', effect: `create that many ${one[2]} tokens.` }];
  const each = line.match(/^If you would create an? (\w+), (\w+), or (\w+) token, instead create one of each\.?$/i);             // Academy Manufactor
  if (each) return each.slice(1).map((k, i, all) => ({ when: 'tokens', who: 'you', kind: k.toLowerCase(), add: 'plus',
    effect: `create ${all.filter(x => x !== k).map(x => `that many ${x} tokens`).join(' and ')}.` }));
  const m = line.match(/^If (?:an effect would create one or more( [a-z]+)? tokens|(?:one or more|a)( [a-z]+)? tokens? would be created|you would create one or more( [a-z]+)? tokens)( under your control)?, (.+?)\.?$/i);
  if (!m) return null;
  const kind = (m[1] || m[2] || m[3] || '').trim().toLowerCase();
  const r = { when: 'tokens', who: m[4] || /^If you/i.test(line) ? 'you' : 'all', ...(kind && { kind }) };
  const x = m[5].match(/\b(twice|three times) that many of those tokens\b/i);
  if (x) return [{ ...r, add: 'same', mult: /^twice/i.test(x[1]) ? 2 : 3, effect: 'create that many more of those tokens.' }];
  const p = m[5].match(/\bthose tokens plus (that many|an additional|an?) (.+? tokens?(?: with [a-z ]+?)?)(?: (?:is|are) created)?(?: instead)?$/i);
  return p && [{ ...r, add: 'plus', effect: `create ${/^that/i.test(p[1]) ? 'that many' : 'a'} ${p[2]}.` }];
}
// `cap`: at most once each turn.
const CAP = /\s*\bThis ability triggers only once each turn\.?/i;
const entry = (r, effect, line) => ({ when: r.when, subj: r.subj || null, ...(r.turn && { turn: r.turn }), ...(r.once && { once: true }), ...(r.min && { min: r.min }), ...(r.by && { by: r.by }),
  ...(CAP.test(effect) && { cap: true }), effect: effect.replace(CAP, ''), line });
const isSpellType = type => /\b(?:Instant|Sorcery)\b/.test(type) && !/\b(?:Creature|Artifact|Enchantment|Land|Planeswalker|Battle)\b/.test(type.split(' // ')[0]);

// A line of keywords ("Trample, annihilator 2"): those that are triggers.
function keywordEntries(line) {
  const items = line.toLowerCase().replace(/\.$/, '').split(/[,;] */), out = [];
  if (!items.every(x => KEYWORD_ITEM.test(x))) return out;
  items.forEach((x, at) => { for (const [kw, when, says, together] of KEYWORDS) {
    const k = x.match(new RegExp(`^${kw}(?: (\\d+))?$`));
    if (!k || (together && items.indexOf(x) < at)) continue;
    const effect = says(+k[1] || 1, items.filter(y => y === x).length);
    out.push(entry({ when }, effect, together ? line : `${x[0].toUpperCase() + x.slice(1)}: ${effect}`));
  } });
  return out;
}
function parseTriggers(text, type, name) {
  const lines = clean(text).split('\n').map(l => l.trim()).filter(Boolean), out = [];
  if (isSpellType(type)) {
    const t = lines.filter(l => !CASTING.test(l)).join('\n');
    return [...(t ? [entry({ when: 'spell' }, t, t)] : []), ...lines.flatMap(l => keywordEntries(l).filter(x => x.when === 'cast'))];
  }
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    while (/[—:]$/.test(line.split('\n').at(-1)) || lines[i + 1]?.startsWith('•')) { if (!lines[i + 1]?.startsWith('•')) break; line += '\n' + lines[++i]; }   // its modes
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
    const more = moreTokens(line);
    if (more) { for (const { effect, ...r } of more) out.push({ ...entry(r, effect, line), add: r.add, who: r.who, ...(r.mult && { mult: r.mult }), ...(r.kind && { kind: r.kind }) }); continue; }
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
/** The ability a to-do item is about, or null (its card data isn't loaded, or changed). */
export const triggerOf = (db, item) => triggersOf(db, item)[item.i] || null;

/* ---------- which ones an action set off ---------- */
// Actions that move whole decks around, or change nothing a card reacts to.
const QUIET = new Set(['TRIGGER', 'TRIGGER_DONE', 'NOTE', 'SEAT', 'SEAT_DECK', 'SEAT_MULLIGAN', 'SEAT_SHUFFLE', 'SHUFFLE', 'POISON', 'ANTHEM',
  'TAP', 'PUMP', 'KW', 'SIDE_KW', 'BOOST', 'LANE', 'ORDER', 'SEAT_MOD', 'SET_OPT', 'AREA_NAME', 'SEAT_TOP', 'REVEAL', 'REVEAL_OK', 'TAKE', 'FLIP', 'COPY', 'ATTACH']);
const onBoards = s => new Set(sidesOf(s).flatMap(zs => zs.battlefield));
const isCreature = (db, c) => { const t = face(db, c).type; return t ? /\bCreature\b/.test(t) : !!c.creature; };
// A token taken off the battlefield is gone from the state: the action says whether it died.
const killed = a => a.t === 'SBA' || a.t === 'END_COMBAT' || (a.t === 'MOVE' && a.to === 'graveyard');

// One action can be several events: three triggers that each make a Treasure are one CREATE of 3 with `times: 3`, and what
// watches sees three Treasures made one by one. `parts`: how much of `n` is in each; `events`: the same for a list.
const parts = (n, times = 1) => { const k = Math.max(1, Math.min(times, n)); return Array.from({ length: k }, (_, i) => Math.ceil((n - i) / k)); };
const events = (list, times) => { let at = 0; return list.length ? parts(list.length, times).map(n => list.slice(at, at += n)) : []; };

/** The to-do items action `a` (state `prev` → `s`) set off. */
export function newTriggers(prev, s, db, a) {
  if (!prev || !s || !a || prev === s || QUIET.has(a.t)) return [];
  const was = onBoards(prev), now = onBoards(s), items = new Map();
  // `amt`: the damage dealt, or how many cards did it ("that many" in its effect).
  const turnNow = [prev.turn, prev.sTurn || 1, prev.setupLeft || 0, +survivorsTurn(prev)].join('.');
  const add = (src, i, t, of, amt = 0) => {
    const one = t.effect.includes('•');                       // "choose one": chosen each time, so each time is a line of its own
    const key = [src.ref, t.when, i, src.owner || '', !!src.flipped, ...(one ? [items.size] : [])].join('|');
    let it = items.get(key);
    if (!it) items.set(key, it = { ref: src.ref, name: src.name, ...(src.flipped && { flipped: true }), when: t.when, i, ...(src.owner && { owner: src.owner }), ...(one && { one }), ...(t.cap && { cap: turnNow }), srcs: [] });
    if (t.cap && it.srcs.includes(src.id)) return;          // once each turn (the reducer knows about earlier in the turn)
    if (it.srcs.length < 200) it.srcs.push(src.id);
    if (amt > 0) it.amt = Math.min(99999, (it.amt || 0) + amt);
    if (of.length) it.of = [...new Set([...it.of || [], ...of])].slice(0, 500);
  };
  // Who watches: the cards on a battlefield, as they are now, or as they were (they see what dies with them).
  const watchers = (st, ids) => [...ids].flatMap(id => { const c = st.cards[id], ts = c ? triggersOf(db, c) : NONE; return ts.length ? [{ c, ts }] : []; });
  let nowW = null, wasW = null;
  const watch = old => (old ? wasW ||= watchers(prev, was) : nowW ||= watchers(s, now));
  // Whose turn it is now, for "during your turn": `who` did it, `w` is the card that says it.
  const inTurn = (w, by, who, st = s) => !by?.during || survivorsTurn(st) === (by.during === 'you' ? !!w.owner : by.during === 'opp' ? !w.owner : !!who);
  // `cards` did `when`: their own abilities, then those of the cards watching.
  // `blind`: cards that weren't there to see it.
  const fire = (when, cards, old = false, amt = () => 0, blind = []) => {
    if (!cards.length) return;
    for (const c of cards) triggersOf(db, c).forEach((t, i) => { if (t.when === when && !t.subj && inTurn(c, t.by, c.owner)) add(c, i, t, [], amt(c)); });
    for (const { c: w, ts } of watch(old)) ts.forEach((t, i) => {
      if (t.when !== when || !t.subj || !inTurn(w, t.by, w.owner) || blind.includes(w.id)) return;
      const hit = cards.filter(c => (t.subj.self && c.id === w.id) || (seen(w, c, t.subj)));
      if (t.once) { if (hit.length >= (t.min || 1)) add(w, i, t, hit.map(c => c.id), hit.reduce((n, c) => n + amt(c), 0) || hit.length); } else for (const c of hit) add(w, i, t, [c.id], amt(c));
    });
  };
  const seen = (w, c, b) => !isFaceDown(db, c) && reaches(db, w, c, face(db, c), b.self ? { ...b, self: false } : b) && (!b.creature || isCreature(db, c))
    && (!b.kw || kwOn(s, db, c, b.kw)) && !(b.not && new RegExp(`\\b${b.not}\\b`, 'i').test(face(db, c).type || ''));
  const turn = (when, survivors, each = false) => {
    for (const { c, ts } of watch(false)) ts.forEach((t, i) => { if (t.when === when && (each || t.turn === 'each' || !!c.owner === survivors)) add(c, i, t, []); });
  };
  const zoneWas = id => (prev.cards[id] ? zoneOf(prev, id) : null);

  // Cast: the Horde's revealed cards and what goes on the stack; a Survivor's nonland card played from a hand, command zone or area.
  const moved = a.t === 'CAST_REVEALED' ? (prev.zones.reveal || []).filter(id => !(s.zones.reveal || []).includes(id))
    : (s.zones.stack || []).filter(id => !(prev.zones.stack || []).includes(id));
  const played = [...now].filter(id => !was.has(id) && s.cards[id].owner && (['hand', 'command'].includes(zoneWas(id)) || isArea(zoneWas(id))) && !/\bLand\b/.test(face(db, s.cards[id]).type || ''));
  // What a cascade or a discover found and played was cast too, so its own cascade triggers.
  if (a.t === 'DIG' && /^(?:Cascade|Discover)\b/.test(a.title || '')) for (const id of now) if (zoneWas(id) === 'library' && !/\bLand\b/.test(face(db, s.cards[id]).type || '')) played.push(id);
  fire('cast', [...moved, ...played].map(id => s.cards[id]).filter(c => c && !c.token && !isFaceDown(db, c)));
  if (a.t === 'RESOLVE_STACK' && !a.countered && prev.zones.stack?.includes(a.id) && !s.zones.stack.includes(a.id)) fire('spell', [prev.cards[a.id]]);
  fire('spell', [...now].filter(id => !was.has(id) && s.cards[id].owner && isSpellCard(db, s.cards[id])).map(id => s.cards[id]));

  const came = [...now].filter(id => !was.has(id)).map(id => s.cards[id]).filter(c => !isSpellCard(db, c));
  events(came, a.times).forEach((cs, i, all) => fire('enters', cs, false, undefined, all.slice(i + 1).flat().map(c => c.id)));
  // Tokens made by an effect (not `extra`: those already come from one of these). What doubles them counts for the ones after
  // it too: with two doublers, one token becomes four, and "plus that many" is four more.
  if (a.t === 'CREATE' || a.t === 'CLONE') {
    const all = [...now].filter(id => !prev.cards[id]).map(id => s.cards[id]), every = watch(true);
    for (const made of events(all, a.times)) {
      const n = made.length, ids = made.map(c => c.id), mine = every.filter(({ c: w }) => (w.owner || '') === (made[0].owner || ''));
      const fits = (w, t) => (t.who === 'all' || (w.owner || '') === (made[0].owner || '')) && (!t.kind || (t.kind === 'creature' ? isCreature(db, made[0]) : new RegExp(`\\b${t.kind}\\b`, 'i').test(face(db, made[0]).type || made[0].name)));
      let k = 1;
      if (!a.extra) {
        const each = add0 => every.forEach(({ c: w, ts }) => ts.forEach((t, i) => { if (t.when === 'tokens' && t.add === add0 && fits(w, t)) { add(w, i, t, ids, n * k * (t.mult ? t.mult - 1 : 1)); if (add0 === 'same') k *= t.mult; } }));
        each('same'); each('plus');
      }
      for (const { c: w, ts } of mine) ts.forEach((t, i) => { if (t.when === 'tokens' && !t.add) for (let j = t.once ? 1 : n; j > 0; j--) add(w, i, t, ids, t.once ? n : 1); });
    }
  }
  const left = [...was].filter(id => !now.has(id) && (s.cards[id] ? zoneOf(s, id) === 'graveyard' : killed(a))).map(id => prev.cards[id]);
  // Any card's own "put into a graveyard" counts; others watch creatures.
  events(left, a.times).forEach((cs, i, all) => fireDead(cs, all.slice(0, i).flat().map(c => c.id)));
  function fireDead(cards, gone) {
    const cre = cards.filter(c => isCreature(db, c));
    for (const c of cards) if (!cre.includes(c)) triggersOf(db, c).forEach((t, i) => { if (t.when === 'dies' && !t.subj) add(c, i, t, []); });
    fire('dies', cre, true, undefined, gone);
  }

  if (a.sac) events((a.ids || []).filter(id => was.has(id) && !now.has(id)).map(id => prev.cards[id]), a.times).forEach((cs, i, all) => fire('sacrifice', cs, true, undefined, all.slice(0, i).flat().map(c => c.id)));
  // Life gained and cards drawn, by each side that did ('' is the Horde).
  const sides = ['', ...Object.keys(s.seats || {})], of = (st, k) => (k ? st.seats?.[k] : st) || {}, newTurn = (s.sTurn || 1) !== (prev.sTurn || 1);
  const byPlayer = (when, k, f, st = s) => { for (const { c: w, ts } of watch(false)) ts.forEach((t, i) => {
    if (t.when === when && (t.by.who === 'all' || (t.by.who === 'you' ? (w.owner || '') === k : !w.owner !== !k)) && inTurn(w, t.by, k, st)) f(w, i, t);
  }); };
  if ((a.t === 'LIFE' || a.t === 'HORDE_LIFE') && a.d > 0) for (const k of sides) {
    const first = !of(prev, k).gained;
    if (of(s, k).gained > (of(prev, k).gained || 0)) byPlayer('gain', k, (w, i, t) => { for (const d of t.by.nth ? first ? [parts(a.d, a.times)[0]] : [] : parts(a.d, a.times)) add(w, i, t, [], d); });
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
      if (t.once) { if (hits > 0) for (const m of parts(hits, a.times)) add(w, i, t, [], m); } else for (let j = hits; j > 0; j--) add(w, i, t, []);
    });
  }
  if (a.t === 'COUNTER' || (a.t === 'END_COMBAT' && a.counters)) {
    const up = (c, o, k) => Math.max(0, (c[k] || 0) - (o?.[k] || 0)), plus = c => Math.max(0, c?.counters || 0), minus = c => Math.max(0, -(c?.counters || 0));
    const put = [...new Set(a.ids || a.counters.map(x => x[0]))].filter(id => now.has(id)).map(id => {
      const c = s.cards[id], o = prev.cards[id], p = Math.max(0, plus(c) - plus(o));
      return { c, p, all: p + Math.max(0, minus(c) - minus(o)) + up(c, o, 'marks') + up(c, o, 'loy') };
    });
    for (const { c: w, ts } of watch(false)) ts.forEach((t, i) => {
      if (t.when !== 'counter') return;
      for (let e = 0, k = a.times || 1; e < k; e++) {
      const hit = put.map(x => { const n = t.by.any ? x.all : x.p; return { c: x.c, n: n ? parts(n, k)[e] || 0 : 0 }; }).filter(x => x.n && (x.c.id === w.id ? !t.subj || t.subj.self || seen(w, x.c, t.subj) : t.subj && seen(w, x.c, t.subj)));
      if (t.once) { if (hit.length) add(w, i, t, hit.map(x => x.c.id), hit.reduce((m, x) => m + x.n, 0)); continue; }
      for (const x of hit) for (let j = t.by.each ? x.n : 1; j > 0; j--) add(w, i, t, t.subj ? [x.c.id] : [], t.by.each ? 1 : x.n);
      }
    });
  }

  if (a.t === 'BEGIN_COMBAT' || a.t === 'ATTACK') {
    if (s.phase === 'combat') fire('attacks', s.zones.battlefield.filter(id => s.cards[id].attacking && !prev.cards[id]?.attacking).map(id => s.cards[id]));
  } else if (a.t === 'SURVIVOR_ATTACK') {
    const att = (a.ids || []).map(id => s.cards[id]).filter(c => c?.owner && now.has(c.id));
    fire('attacks', att);
    fire('hits', att.filter(c => power(s, db, c).p > 0), false, c => power(s, db, c).p);
  } else if (a.t === 'END_COMBAT' && prev.phase === 'combat' && s.phase !== 'combat') {
    const strikes = new Map(combatStrikes(prev, db).map(h => [h.id, h.damage || h.poison]));
    fire('hits', [...strikes.keys()].map(id => prev.cards[id]), false, c => strikes.get(c.id));
    const hurt = new Map(), hit = (c, by) => { const n = power(prev, db, by).p; if (n > 0) hurt.set(c, (hurt.get(c) || 0) + n); };
    for (const id of prev.zones.battlefield) {
      const c = prev.cards[id];
      if (c.attacking && c.blocked) for (const b of blockersOf(c).map(x => prev.cards[x]).filter(x => x && was.has(x.id))) { hit(c, b); hit(b, c); }
    }
    fire('damaged', [...hurt.keys()], true, c => hurt.get(c));
  }

  // Steps of the turn. The turn a step ends in comes before the one that starts.
  if (a.t === 'END_COMBAT' && prev.phase === 'combat' && s.phase !== 'combat') turn('end', false);
  if (a.t === 'END_SURVIVOR_TURN' && (prev.phase !== s.phase || prev.setupLeft !== s.setupLeft)) turn('end', true);
  if (s.turn > prev.turn) turn('upkeep', false);
  if ((s.sTurn || 1) > (prev.sTurn || 1)) turn('upkeep', true);
  if (s.phase === 'combat' && prev.phase !== 'combat') turn('combat', false);
  if (survivorsTurn(s) && s.step === 'combat' && prev.step !== 'combat') turn('combat', true);
  return [...items.values()].filter(x => !x.owner || seatOf(s, x.owner));
}
