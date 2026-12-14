// What a triggered ability or spell does, read from its effect text, and what that is on the table now. Pure: no DOM,
// randomness or clock. readEffects() turns text into steps (the sentence patterns are one table, PATTERNS, easy to
// extend); planStep() turns a step into ordinary actions; pickToken() finds the card data of a token a step creates.
// A clause it doesn't fully understand sets `check` and adds no step: a wrong step is worse than a missing one.
// The contract is in docs/ABILITIES.md ("effects.js").
import { PUMP_KW } from './actions.js';
import { seatOf, signedPT, survivorsTurn } from './game.js';
import { parseSubject, singular } from './cardtext.js';
import { abilityByKey, readAbilities } from './abilities.js';
import { face, hasKw, isFaceDown, power, reaches } from './rules.js';

const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };
const WORDS = Object.keys(NUMW).filter(w => w !== 'a' && w !== 'an').join('|');
const AMT = `(\\d+|x|an?|${WORDS}|that (?:many|much))`;
const COLORS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: '' };
const COLOR_OF = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const TOKEN_KW = [...PUMP_KW, 'defender', 'prowess', 'flash', 'fear', 'intimidate', 'shadow', 'skulk', 'persist', 'undying', 'changeling'];
const isKw = k => TOKEN_KW.includes(k) || /^[a-z]+walk$/.test(k);
const NOT_COUNTERS = ['loyalty', 'poison', 'energy', 'experience'];
const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ---------- numbers: a number, { x: 'words' } (counted when applied) or null (unknown) ---------- */
// "that many": the size of the step before it, whatever its sign.
const mag = n => (typeof n === 'number' ? Math.abs(n) : n?.x ? { x: n.x.replace(/^-1 times /, '') } : null);
const neg = n => (typeof n === 'number' ? -n : n?.x ? { x: n.x.startsWith('-1 times ') ? n.x.slice(9) : '-1 times ' + n.x } : null);
// A printed amount: undefined when it isn't one this can read. `ctx.each`: "for each …" (one per thing counted).
function amount(w, ctx) {
  w = w.toLowerCase();
  let v;
  if (/^that (many|much)$/.test(w)) { if (ctx.last === undefined) return undefined; v = mag(ctx.last); }
  else if (w === 'x') v = ctx.where ? { x: ctx.where } : null;
  else if (/^\d+$/.test(w)) v = +w;
  else if (NUMW[w]) v = NUMW[w];
  else return undefined;
  if (!ctx.each || v === null || v === 0) return v;
  return typeof v === 'number' ? { x: (v === 1 ? '' : v + ' times ') + 'the number of ' + ctx.each } : undefined;
}
// "+2", "-x", "+x" in a +N/+N bonus.
function bonus(w, ctx) {
  const sign = w[0] === '-' ? -1 : 1, v = amount(w.slice(1), ctx);
  return v === undefined ? undefined : sign < 0 ? neg(v) : v;
}

/* ---------- groups of permanents: { other, who, filter, not, types } ---------- */
const BANNED = /\b(named|with|without|that(?!'s|\s+(?:is|are)\b)|which|power|toughness|mana|value|colou?red?|attacking|blocking|tapped|untapped|chosen|target|equal|least|most|more|less|dealt|attacked|blocked)\b/;
const KINDS = { permanent: 'permanent', permanents: 'permanent', artifact: 'artifact', artifacts: 'artifact', enchantment: 'enchantment', enchantments: 'enchantment', land: 'land', lands: 'land' };
export function parseGroup(h) {
  h = h.toLowerCase().trim().replace(/^every /, 'each ').replace(/\byou do(?: not|n't) control\b|\byou don't control\b/, 'your opponents control')
    .replace(/\b(?:each opponent|that player|(?:the )?defending player) controls\b/, 'your opponents control').replace(/\bnon-(token|land)\b/g, 'non$1');
  const g = {};
  const ex = h.match(/,? except for (.+)$/);
  if (ex) { g.not = ex[1].split(/,? and |, /).map(w => w.trim().replace(/uses$/, 'us')).map(singular).filter(Boolean); h = h.slice(0, ex.index); }
  for (let m; (m = h.match(/\bnon-?([a-z]+)\s?/)); h = h.replace(m[0], m[1] === 'token' || m[1] === 'land' ? `non${m[1]} ` : ' ')) {
    if (m[1] === 'token' || m[1] === 'land') break;
    (g.not ||= []).push(singular(m[1]));
  }
  if (/\bnonland\b/.test(h)) { g.types = 'nonland'; h = h.replace(/\bnonland\s+/, ''); }
  const noun = h.match(/\b(permanents?|artifacts?|enchantments?|lands?)\b/);
  if (noun && !/\bcreatures?\b/.test(h)) { g.types = g.types || KINDS[noun[1]]; h = h.replace(noun[1], 'creatures'); }
  else if (g.types) return null;                      // "nonland creatures" is a different thing
  if (BANNED.test(h) || h.split(' ').length > 9) return null;
  const sub = parseSubject(h);
  if (!sub) return null;
  return { other: sub.other, who: sub.who, filter: sub.filter, ...g };
}
const isCreature = (db, c) => { const t = face(db, c).type; return t ? /\bCreature\b/.test(t) : !!c.creature; };
// The battlefields a group's `who` covers, from the item's side: you, the other side (the Survivors are one side), or both.
function zonesFor(s, item, who) {
  const mine = item.owner ? seatOf(s, item.owner)?.zones : s.zones;
  const others = item.owner ? [s.zones] : Object.values(s.seats || {}).map(x => x.zones);
  return who === 'you' ? [mine] : who === 'opp' ? others : [s.zones, ...Object.values(s.seats || {}).map(x => x.zones)];
}
/** The cards a group names, on a battlefield now. Face-down cards are left out (their text is unknown), unless `down`. */
export function select(s, db, item, g, down = false) {
  const out = [];
  for (const zs of zonesFor(s, item, g.who).filter(Boolean)) for (const id of zs.battlefield) {
    const c = s.cards[id];
    if (!c || (isFaceDown(db, c) && !(down && !g.filter && !g.not))) continue;
    if (g.other && (item.srcs || []).includes(id)) continue;
    const f = face(db, c), type = f.type || '';
    const types = g.types || 'creature';
    if (types === 'creature' ? !isCreature(db, c) : types === 'nonland' ? /\bLand\b/.test(type) : types === 'permanent' ? false : !new RegExp(`\\b${types}\\b`, 'i').test(type)) continue;
    if (g.filter && !reaches(db, { id: -1, owner: '' }, c, f, { who: 'all', filter: g.filter })) continue;
    const subs = (type.split('—')[1] || '').toLowerCase().split(/\s+/);
    if (g.not?.some(w => subs.includes(w) || subs.includes(singular(w)))) continue;
    out.push(id);
  }
  return out;
}

/* ---------- reading the text ---------- */
// Players: "you", "each opponent"… ('opp': the other side; the Survivors are one side; 'that': thatPlayer()).
const PLAYER = /^(you|each opponent|each of your opponents|your opponents|target opponent|an opponent|each other player|the defending player|defending player|that player|each player|target player) /i;
const whoOf = w => (w = w.toLowerCase()) === 'you' ? 'you' : w === 'each player' ? 'each' : w === 'that player' ? 'that' : 'opp';
const SELF = /^(?:~|this creature|him|her)$/i, OF = /^(?:it|that creature|that token|that permanent|them|those creatures|those tokens)$/i;
const PLAYERS = { 'each opponent': 'opp', 'target opponent': 'opp', 'an opponent': 'opp', 'defending player': 'opp', 'the defending player': 'opp', 'that player': 'that',
  'each other player': 'opp', 'each player': 'each', you: 'you', 'target player': 'opp' };
// What a step acts on: the card ('self'), the creature that caused it ('of'), or a group.
// "it" after the effect made a token is that token: not the card that caused it.
const onWhat = (t, ctx) => SELF.test(t) ? 'self' : OF.test(t) ? (ctx.made ? null : 'of') : parseGroup(t);
const kwList = w => { const l = w.toLowerCase().split(/,? and |, /).map(x => x.trim()); return l.every(k => PUMP_KW.includes(k)) ? l : null; };

// One token ("two 2/2 black Zombie creature tokens", "a Treasure token", "a token that's a copy of ~").
function tokenPart(part, ctx) {
  let p = part.trim();
  const cp = p.match(new RegExp(`^${AMT} tokens? that(?:'s| is| are) (?:a )?cop(?:y|ies) of ~$`, 'i'));
  if (cp) { const n = amount(cp[1], ctx); return n === undefined ? null : { do: 'copy', n }; }
  const m = p.match(new RegExp(`^(a number of|${AMT.slice(1, -1)}) (.+)$`, 'i'));
  if (!m) return null;
  let n, rest = m[2], name = null;
  if (/^a number of$/i.test(m[1])) {
    const eq = rest.match(/^(.+?) equal to (.+)$/i);
    if (!eq) return null;
    n = { x: eq[2].toLowerCase() }; rest = eq[1];
  } else if ((n = amount(m[1], ctx)) === undefined) return null;
  let tapped = false, attacking = false;
  for (let again = true; again;) {
    again = false;
    const t = rest.match(/\s+(?:that(?:'s| is| are) |and are )?(tapped and attacking|tapped|attacking)$/i);
    if (t) { tapped ||= /tapped/i.test(t[1]); attacking ||= /attacking/i.test(t[1]); rest = rest.slice(0, t.index); again = true; }
    const nm = rest.match(/\s+named (.+)$/i);
    if (nm) { name = nm[1].trim(); rest = rest.slice(0, nm.index); again = true; }
    const w = rest.match(/\s+(?:with|that has|that have|and has|and have) ((?:<q>|[a-z ]+?)(?:(?:,| and) (?:<q>|[a-z ]+?))*)$/i);
    if (w) {
      if (!w[1].split(/,? and |, /).every(k => k === '<q>' || isKw(k.trim().toLowerCase()))) return null;
      rest = rest.slice(0, w.index); again = true;
    }
  }
  if (!/\stokens?$/i.test(rest)) return null;
  let desc = rest.replace(/\s+tokens?$/i, '');
  if (/^tapped /i.test(desc)) { tapped = true; desc = desc.slice(7); }
  const pt = desc.match(/^(\d+|x)\/(\d+|x) /i);
  if (pt) desc = desc.slice(pt[0].length);
  let colors = null; const nameWords = [];
  for (const w of desc.split(/\s+/)) {
    const lw = w.toLowerCase();
    if (lw in COLORS) colors = (colors || '') + COLORS[lw];
    else if (lw === 'and' && colors !== null && !nameWords.length) continue;
    else if (['creature', 'artifact', 'enchantment', 'legendary', 'snow'].includes(lw)) continue;
    else if (/^(?:[A-Z][A-Za-z'-]*|~)$/.test(w)) nameWords.push(w);      // (a card named like its token: "~")
    else return null;
  }
  name = (name || nameWords.join(' ')).replace(/~/g, ctx.short);
  if (!name) return null;
  if (pt && (pt[1] === 'x' || pt[2] === 'x')) ctx.check = true;      // as big as something counted: the token card can't say
  const step = { do: 'token', n, name, p: pt && /^\d+$/.test(pt[1]) ? +pt[1] : null, t: pt && /^\d+$/.test(pt[2]) ? +pt[2] : null };
  if (colors !== null) step.colors = colors;
  if (tapped) step.tapped = true;
  if (attacking) step.attacking = true;
  return step;
}
function create(rest, ctx) {
  const parts = rest.split(new RegExp(`,? and (?=(?:an? |x |\\d+ |(?:${WORDS}) |that many ))`, 'i'));
  if (parts.length > 1 && ctx.each) return null;
  const steps = parts.map(p => tokenPart(p, ctx));
  return steps.includes(null) ? null : steps;
}

const ok = (...steps) => steps;
const noop = () => [];
// [pattern, builder, anyone]: the pattern is matched against one clause with its subject cut off; the builder returns
// steps (an empty list: understood, nothing to do) or null. `anyone`: the subject may be a player other than "you".
// (m: the match, ctx: the effect so far, who: the subject.) New kinds of text go here.
const PATTERNS = [
  [new RegExp(`^(lose|gain)s? ${AMT} life$`, 'i'), (m, ctx, who) => {
    const v = amount(m[2], ctx);
    return v === undefined ? null : ok({ do: 'life', who, n: /^lose/i.test(m[1]) ? neg(v) : v });
  }, true],
  [/^(lose|gain)s? life equal to (.+)$/i, (m, ctx, who) => ok({ do: 'life', who, n: /^lose/i.test(m[1]) ? { x: '-1 times ' + m[2].toLowerCase() } : { x: m[2].toLowerCase() } }), true],
  [new RegExp(`^(?:~|it) deals? (?:${AMT} damage|damage equal to (.+?)) to (.+)$`, 'i'), (m, ctx) => dealt(m[1] ? amount(m[1], ctx) : { x: m[2].toLowerCase() }, m[3]), false],
  [/^(?:~|it) deals? damage to (.+?) equal to (.+)$/i, (m) => dealt({ x: m[2].toLowerCase() }, m[1]), false],
  [new RegExp(`^gets? ${AMT} poison counters?$`, 'i'), (m, ctx, who) => { const v = amount(m[1], ctx); return v === undefined ? null : ok({ do: 'poison', who, n: v }); }, true],
  [new RegExp(`^draws? ${AMT} cards?$`, 'i'), (m, ctx, who) => { const v = amount(m[1], ctx); return v === undefined ? null : ok({ do: 'draw', who, n: v }); }, true],
  [/^draws? cards equal to (.+)$/i, (m, ctx, who) => ok({ do: 'draw', who, n: { x: m[1].toLowerCase() } }), true],
  [new RegExp(`^mills? ${AMT} cards?$`, 'i'), (m, ctx, who) => { const v = amount(m[1], ctx); return v === undefined ? null : ok({ do: 'mill', who, n: v }); }, true],
  [new RegExp(`^put ${AMT} (\\+1/\\+1|-1/-1|[a-z]+) counters? on (.+)$`, 'i'), (m, ctx) => {
    const v = amount(m[1], ctx), kind = m[2].toLowerCase(), on = onWhat(m[3], ctx);
    if (v === undefined || !on || NOT_COUNTERS.includes(kind)) return null;
    return ok(kind === '-1/-1' ? { do: 'counters', on, n: neg(v), kind: '' } : kind === '+1/+1' ? { do: 'counters', on, n: v, kind: '' }
      : { do: 'counters', on, n: v, kind: 'generic', word: kind });
  }, false],
  [new RegExp(`^(.+?) gets? ([+-]\\d+|[+-]x)/([+-]\\d+|[+-]x)(?: and (?:gains?|has|have) (.+?))?( until end of turn)?$`, 'i'), (m, ctx) => {
    if (!m[5] && !ctx.eot) return null;
    const on = onWhat(m[1], ctx), p = bonus(m[2], ctx), t = bonus(m[3], ctx), kw = m[4] ? kwList(m[4]) : [];
    return !on || p === undefined || t === undefined || !kw ? null : ok({ do: 'pump', on, p, t, kw });
  }, false],
  [new RegExp(`^(.+?) (?:gains?|have|has) (.+?) and gets? ([+-]\\d+|[+-]x)/([+-]\\d+|[+-]x)( until end of turn)?$`, 'i'), (m, ctx) => {
    if (!m[5] && !ctx.eot) return null;
    const on = onWhat(m[1], ctx), p = bonus(m[3], ctx), t = bonus(m[4], ctx), kw = kwList(m[2]);
    return !on || p === undefined || t === undefined || !kw ? null : ok({ do: 'pump', on, p, t, kw });
  }, false],
  [/^(.+?) (?:gains?|have|has) (.+?) until end of turn$/i, (m, ctx) => {
    const on = onWhat(m[1], ctx), kw = kwList(m[2]);
    return !on || !kw ? null : ok({ do: 'pump', on, p: 0, t: 0, kw });
  }, false],
  [/^(destroy|exile|tap) (all|each|every) (.+)$/i, (m) => { const on = parseGroup(`${m[2]} ${m[3]}`); return on ? ok({ do: m[1].toLowerCase(), on }) : null; }, false],
  [/^return (all|each|every) (.+?) to (?:their|its) owners?'? hands?(,? except for .+)?$/i, (m) => { const on = parseGroup(`${m[1]} ${m[2]}${m[3] || ''}`); return on ? ok({ do: 'bounce', on }) : null; }, false],
  [/^sacrifices? (~|this creature|it|that creature|that token)$/i, (m, ctx) => (SELF.test(m[1]) ? ok({ do: 'destroy', on: 'self' }) : ctx.made ? null : ok({ do: 'destroy', on: 'of' })), false],
  [/^proliferate$/i, () => ok({ do: 'proliferate' }), false],
  [/^create (.+)$/i, (m, ctx) => create(m[1], ctx), false],
  [/^(?:they|it) can'?t be regenerated$/i, noop, true],
  [/^(?:it|they|those tokens?|that token|each of them|the tokens?) (?:gains?|has|have) haste(?: until end of turn)?$/i, noop, true],    // the table does haste
  [/^(?:it|they|those tokens?|that token|each of them|the tokens?) (?:gains?|has|have) <q>$/i, noop, true],                        // a token's own ability
];
// "~ deals N damage to …": players lose life, creatures take damage.
function dealt(n, to) {
  if (n === undefined) return null;
  const T = to.toLowerCase().trim(), both = T.match(/^(.+?) and each (player|opponent)$/);
  const steps = [];
  if (both) {
    const g = parseGroup(both[1]);
    if (!g) return null;
    steps.push({ do: 'damage', on: g, n }, { do: 'life', who: both[2] === 'player' ? 'each' : 'opp', n: neg(n) });
  } else if (PLAYERS[T]) steps.push({ do: 'life', who: PLAYERS[T], n: neg(n) });
  else { const g = parseGroup(T); if (!g) return null; steps.push({ do: 'damage', on: g, n }); }
  if (T === 'target player') steps.check = true;
  return steps;
}
// Scry, surveil, investigate, "reveal the top 4": abilities.js reads them; only a clause that is nothing else counts.
const ABILITY_CLAUSE = /^(?:you )?(?:(?:scry|surveil|discover|investigate)\b[\w ]*|reveal the top [\w ]+ of your library|look at the top [\w ]+ of your library|reveal cards from the top of your library until you reveal an? [a-z ]+? cards?)$/i;
function abilities(c) {
  if (!ABILITY_CLAUSE.test(c) || /for each|that many|number of/i.test(c)) return null;
  const hits = readAbilities(c);
  if (hits.length !== 1) return null;
  const a = abilityByKey(hits[0].key);
  return [a.does === 'token' ? { do: 'token', n: hits[0].n ?? 1, name: a.token.name, p: null, t: null } : { do: 'ability', key: a.key, n: hits[0].n }];
}

function clause(c, ctx) {
  c = c.trim().replace(/^(?:then|also|and) /i, '');
  ctx.eot = /^until end of turn,? /i.test(c);
  if (ctx.eot) c = c.replace(/^until end of turn,? /i, '');
  if (/^you may /i.test(c)) { ctx.check = true; c = c.slice(8); }
  const e = c.match(/,? for each (.+)$/i);
  ctx.each = e ? e[1].toLowerCase() : null;
  if (e) c = c.slice(0, e.index);
  let who = ctx.who;
  const sm = c.match(PLAYER);
  if (sm) { who = ctx.who = whoOf(sm[1]); c = c.slice(sm[0].length); if (/^target player$/i.test(sm[1])) ctx.check = true; }
  for (const [re, build, anyone] of PATTERNS) {
    if (!anyone && who !== 'you') continue;
    const m = c.match(re), steps = m && build(m, ctx, who);
    if (steps) {
      ctx.who = who;
      if (steps.check) ctx.check = true;
      return steps;
    }
  }
  const a = who === 'you' && !e && abilities(c);
  if (a) { ctx.who = who; return a; }
  return null;
}
// Clauses of a sentence: "you lose 1 life and create a Clue token", "…, then proliferate".
const VERB = '(?:you|each|that|they|it|~|create|draw|gain|lose|put|mill|destroy|exile|return|tap|sacrifice|proliferate|investigate|scry|surveil|reveal|look|deals?)\\b';
const SPLIT = new RegExp(`,? then |, and then |; | and (?=${VERB})|, (?=${VERB})`, 'i');
function sentence(text, ctx) {
  let t = text.replace(/\.$/, '').trim();
  if (!t) return;
  if (/\binstead\b|^(?:otherwise|for each|repeat|twice)\b|\bunless\b|\brepeat this process\b/i.test(t)) { ctx.check = true; return; }       // replaces or undoes something: no step of its own
  const cond = t.match(/^(?:if|as long as|when|whenever|at) [^,]+, /i);
  if (cond) { ctx.check = true; t = t.slice(cond[0].length); }
  const tail = t.match(/,? if .+$/i);
  if (tail) { ctx.check = true; t = t.slice(0, tail.index); }
  const wh = t.match(/,? where x is (?:equal to )?(.+)$/i);
  ctx.where = wh ? wh[1].toLowerCase() : null;
  if (wh) t = t.slice(0, wh.index);
  ctx.who = 'you';
  let steps = clause(t, ctx);
  if (!steps) { steps = t.split(SPLIT).map(p => clause(p, ctx)); if (steps.includes(null)) ctx.check = true; steps = steps.filter(Boolean).flat(); }
  for (const st of steps) { ctx.steps.push(st); if (st.do === 'token' || st.do === 'copy') ctx.made = true; if ('n' in st) ctx.last = st.n; }
}

const cache = new Map();
/** The steps an effect's text makes, and whether the text has more than they cover (a condition, a choice, a target…).
 * `name`: the card's, so "Kangee deals 2 damage" reads as "this creature deals…". */
export function readEffects(effect, name = '') {
  const key = name + '\0' + effect;
  let r = cache.get(key);
  if (!r) cache.set(key, r = parse(effect || '', name));
  return r;
}
function parse(effect, name) {
  let t = effect.replace(/[’]/g, "'").replace(/[−–]/g, '-').replace(/[“”]/g, '"').replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, '<q>');
  for (const n of new Set([name, name.split(',')[0], name.split(' // ')[0]])) if (n.length > 2) t = t.replace(new RegExp(`\\b${esc(n)}\\b`, 'g'), '~');
  t = t.replace(/\bthis (?:creature|permanent|artifact|enchantment|land|vehicle|token|card|spell|aura|equipment|saga|planeswalker)\b/gi, '~').replace(/~'s\b/g, '~\'s');
  const ctx = { steps: [], check: false, short: name.split(',')[0] };
  if (/\bchoose (?:one|two|three|four|any number|up to|one or both)\b|•/i.test(t)) return { steps: [], check: true };
  for (const line of t.split(/\n+|(?<=[.!?])\s+/)) sentence(line, ctx);
  let steps = ctx.steps;
  // "Exile it, then return it to the battlefield": a blink isn't an exile.
  if (/\breturns? (?:it|them|those cards?|that card|the exiled cards?|each of them)[^.]*\bto the battlefield\b/i.test(t) && steps.some(x => x.do === 'exile' || x.do === 'bounce')) {
    steps = steps.filter(x => x.do !== 'exile' && x.do !== 'bounce'); ctx.check = true;
  }
  return { steps, check: ctx.check };
}

/* ---------- counting ("the number of Zombies you control") ---------- */
const COLOR_WORD = /^(?:your )?devotion to (white|blue|black|red|green)$/;
// The number the words stand for, or null when they aren't something the table counts.
function count(s, db, item, words) {
  let w = words.toLowerCase().trim(), m;
  if ((m = w.match(/^(-?\d+) times (.+)$/))) { const v = count(s, db, item, m[2]); return v === null ? null : +m[1] * v; }
  if ((m = w.match(/^twice (.+)$/))) { const v = count(s, db, item, m[1]); return v === null ? null : 2 * v; }
  if ((m = w.match(/^half (.+?),? rounded (down|up)$/))) { const v = count(s, db, item, m[1]); return v === null ? null : m[2] === 'down' ? Math.floor(v / 2) : Math.ceil(v / 2); }
  const zs = item.owner ? seatOf(s, item.owner)?.zones : s.zones, src = s.cards[item.srcs?.[0]];
  if ((m = w.match(/^the greatest power among (.+)$/))) {
    const g = parseGroup(/^(?:all|each|other)\b/.test(m[1]) ? m[1] : 'each ' + m[1]);
    return g ? Math.max(0, ...select(s, db, item, g).map(id => power(s, db, s.cards[id]).p)) : null;
  }
  w = w.replace(/^the number of /, '');
  if (/^(?:~|~'s|its|this creature's) power$/.test(w)) return src ? power(s, db, src).p : null;
  if (/^(?:~|~'s|its|this creature's) toughness$/.test(w)) return src ? power(s, db, src).t : null;
  if ((m = w.match(COLOR_WORD))) {
    if (!zs) return null;
    return zs.battlefield.reduce((n, id) => n + (s.cards[id] && !isFaceDown(db, s.cards[id]) ? (face(db, s.cards[id]).cost?.match(/\{[^}]*\}/g) || []).filter(x => x.includes(COLOR_OF[m[1]])).length : 0), 0);
  }
  // Only the Survivors have poison counters here.
  if ((m = w.match(/^poison counters? (?:(your opponents have|each opponent has|on each opponent|on target opponent)|you have)$/))) return !!m[1] !== !!item.owner ? s.poison ?? 0 : null;
  if ((m = w.match(/^(?:(\+1\/\+1|-1\/-1|[a-z]+) )?counters? on (?:~|it|this [a-z]+)$/))) {
    if (!src) return null;
    return !m[1] || m[1] === '+1/+1' ? Math.max(0, src.counters || 0) : m[1] === '-1/-1' ? Math.max(0, -(src.counters || 0)) : src.marks || 0;
  }
  if ((m = w.match(/^(?:([a-z ]+?) )?cards? in (?:your|their) (graveyard|hand)$/))) {
    if (!zs) return null;
    const kinds = m[1] ? m[1].split(/ or /) : [];
    return zs[m[2]].filter(id => {
      const type = db[s.cards[id]?.ref]?.type;
      return type !== undefined && kinds.every(k => (k === 'nonland' ? !/\bLand\b/.test(type) : new RegExp(`\\b${k}\\b`, 'i').test(type)));
    }).length;
  }
  if (!/^(?:all|each|other)\b/.test(w)) w = 'each ' + w.replace(/ on the battlefield$/, '');
  const g = parseGroup(w);
  return g ? select(s, db, item, g, true).length : null;
}

/* ---------- planning ---------- */
const sideName = (s, side) => (side ? seatOf(s, side)?.name || 'Survivor' : 'Horde');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Spread `total` over the ids (one share each, an id listed twice gets two), the remainder to the first: [[d, ids]].
function spread(total, ids) {
  if (!ids.length || !total) return [];
  const each = Math.trunc(total / ids.length), extra = total - each * ids.length, by = new Map();
  ids.forEach((id, i) => by.set(id, (by.get(id) || 0) + each + (i === 0 ? extra : 0)));
  const groups = new Map();
  for (const [id, d] of by) if (d) groups.set(d, [...(groups.get(d) || []), id]);
  return [...groups];
}
const live = (s, ids) => ids.filter(id => s.cards[id]);
const onBoard = (s, ids) => live(s, ids).filter(id => [s.zones, ...Object.values(s.seats || {}).map(x => x.zones)].some(z => z.battlefield.includes(id)));

// "That player": whose turn it is ("at the beginning of each player's upkeep, that player…"), else the other side.
// An end step's line is added as the turn passes, so the turn it was about is the one before.
function thatPlayer(s, item) {
  if (!['upkeep', 'combat', 'end'].includes(item.when)) return 'opp';
  const survivors = survivorsTurn(s) !== (item.when === 'end');
  return survivors === !!item.owner ? 'you' : 'opp';
}

/** What a step does now: { label, n, edit, guess, actions, missing }. `n`: the number to use (left out: the printed or counted one,
 * times how many times it triggered). `step.ref`: the token's card, found by the panel when `missing`. */
export function planStep(s, db, item, step, n) {
  if (step.who === 'that') step = { ...step, who: thatPlayer(s, item) };
  const times = item.srcs?.length || 1, owner = item.owner, seat = owner ? seatOf(s, owner) : null;
  const r = { label: '', n: 0, edit: false, guess: false, actions: [], missing: false };
  if (owner && !seat) { r.label = 'Skipped: the player left'; return r; }
  // The number of a step: written, counted from the table, or 1 as a guess.
  const value = spec => {
    if (typeof spec === 'number') return spec;
    const v = spec?.x ? count(s, db, item, spec.x) : null;
    if (v === null || v === undefined) { r.guess = true; return 1; }
    return v;
  };
  const total = (spec, mult = times) => (n ?? value(spec) * mult);
  const sides = who => who === 'you' ? [owner] : who === 'opp' ? (owner ? [undefined] : Object.keys(s.seats || {})) : [undefined, ...Object.keys(s.seats || {})];
  const survivorsHit = who => (who === 'you' ? !!owner : who === 'opp' ? !owner : true);
  const hordeHit = who => (who === 'you' ? !owner : who === 'opp' ? !!owner : true);
  const names = who => who === 'each' ? 'Both sides' : who === 'you' ? sideName(s, owner) : owner ? 'Horde' : 'Survivors';
  const pl = (who, one, many) => (who === 'opp' && !owner) || who === 'each' ? many : one;     // "Survivors lose", "Horde loses"
  const act = r.actions;
  switch (step.do) {
    case 'life': {
      const v = total(step.n, times); r.n = v; r.edit = true;
      const d = v, subject = names(step.who);
      r.label = `${subject} ${d < 0 ? pl(step.who, 'loses', 'lose') : pl(step.who, 'gains', 'gain')} ${Math.abs(d)} life`;
      if (!d) break;
      if (survivorsHit(step.who)) act.push({ t: 'LIFE', d });
      if (hordeHit(step.who)) {
        if (d < 0) act.push({ t: 'DAMAGE_HORDE', n: clamp(-d, 0, 500) });
        else if (s.hordeLife !== null && s.hordeLife !== undefined) act.push({ t: 'HORDE_LIFE', d });
      }
      break;
    }
    case 'poison': {
      const v = total(step.n, times); r.n = v; r.edit = true;
      r.label = `${names(step.who)} ${step.who === 'opp' && !owner ? 'get' : 'gets'} ${plural(v, 'poison counter')}`.replace(/^Survivors gets/, 'Survivors get');
      if (v && survivorsHit(step.who)) act.push({ t: 'POISON', d: v });
      break;
    }
    case 'draw': case 'mill': {
      const v = clamp(total(step.n, times), 0, 500); r.n = v; r.edit = true;
      const verb = step.do === 'draw' ? ['draws', 'draw'] : ['mills', 'mill'];
      r.label = `${names(step.who)} ${pl(step.who, verb[0], verb[1])} ${plural(v, 'card')}`;
      if (!v) break;
      for (const side of sides(step.who)) {
        const zs = side ? seatOf(s, side)?.zones : s.zones;
        if (!zs) continue;
        if (step.do === 'draw') act.push(side ? { t: 'SEAT_DRAW', seat: side, n: v } : { t: 'DRAW', n: v });
        else if (side) { const ids = zs.library.slice(0, v); if (ids.length) act.push({ t: 'MOVE', ids, to: 'graveyard' }); }
        else act.push({ t: 'MILL', n: v });
      }
      break;
    }
    case 'token': case 'copy': {
      const v = clamp(total(step.n, times), 0, step.do === 'copy' ? 100 : 500); r.n = v; r.edit = true;
      if (step.do === 'copy') {
        r.label = `Create ${v} ${v === 1 ? 'copy' : 'copies'} of ${item.name}`;
        const src = item.srcs.find(id => s.cards[id]);
        if (v && src) { const a = { t: 'CLONE', id: src, n: v }; if (db[s.cards[src].ref]?.back) a.dfc = true; if (owner) a.owner = owner; act.push(a); }
        else if (v && db[item.ref]) act.push({ t: 'CREATE', ref: item.ref, name: item.name, n: v, creature: isCreature(db, { ref: item.ref }), ...(owner && { owner }) });   // a token that's gone
        break;
      }
      const ref = step.ref || pickToken(s, db, item, step), d = ref && db[ref];
      r.label = `Create ${v} ${[step.name || 'token', step.p != null && `${step.p}/${step.t}`].filter(Boolean).join(' ')}${step.attacking ? ', tapped and attacking' : step.tapped ? ', tapped' : ''}`;
      if (!d) { r.missing = true; break; }
      if (v) {
        const a = { t: 'CREATE', ref, name: d.name, n: v, creature: /\bCreature\b/.test(d.type || '') };
        if (step.tapped || step.attacking) a.tapped = true;
        if (step.attacking) a.attacking = true;
        if (owner) a.owner = owner;
        act.push(a);
      }
      break;
    }
    case 'counters': {
      const ids = targets(s, db, item, step.on), self = typeof step.on === 'string';
      const v = n ?? value(step.n) * (self ? ids.length || 1 : times); r.n = v; r.edit = true;
      const what = !step.kind ? (v < 0 ? '-1/-1' : '+1/+1') : step.word || '';
      r.label = `Put ${Math.abs(v)} ${what} counter${Math.abs(v) === 1 ? '' : 's'} on ${describe(s, item, step.on, ids)}`.replace('  ', ' ');
      if (!v || !ids.length) break;
      const put = (d, list) => act.push({ t: 'COUNTER', ids: list, d, ...(step.kind ? { kind: step.kind } : {}) });
      if (self) for (const [d, list] of spread(v, ids)) put(d, list); else put(v, ids);
      break;
    }
    case 'pump': {
      const ids = targets(s, db, item, step.on), self = typeof step.on === 'string';
      const mult = self ? ids.length || 1 : times;
      const pv = value(step.p), tv = value(step.t), cnt = step.p?.x || step.t?.x;
      let dp = n !== undefined && step.p?.x ? Math.sign(pv || 1) * Math.abs(n) : pv * mult, dt = n !== undefined && step.t?.x ? Math.sign(tv || 1) * Math.abs(n) : tv * mult;
      dp = clamp(dp, -99, 99); dt = clamp(dt, -99, 99);
      r.n = Math.abs(dp || dt); r.edit = !!cnt || r.guess;
      const bits = [(dp || dt) && signedPT(dp, dt), ...step.kw].filter(Boolean).join(' and ');
      r.label = `${bits ? `Give ${bits} to` : 'Give nothing to'} ${describe(s, item, step.on, ids)} until end of turn`;
      if (!ids.length || (!dp && !dt && !step.kw.length)) break;
      const one = (list, a, b) => act.push({ t: 'PUMP', ids: list, dp: a, dt: b, ...(step.kw.length ? { kw: step.kw } : {}) });
      if (self && (dp || dt) && ids.length > 1) for (const [d, list] of spread(dp, ids)) one(list, d, dt ? Math.round(dt * d / dp) : 0);
      else one(self ? [...new Set(ids)] : ids, dp, dt);
      break;
    }
    case 'destroy': case 'exile': case 'bounce': case 'tap': {
      let ids = targets(s, db, item, step.on);
      if (step.do === 'destroy' && typeof step.on !== 'string') ids = ids.filter(id => !hasKw(db, s.cards[id], 'indestructible'));
      ids = [...new Set(ids)];
      r.n = ids.length;
      const verb = { destroy: typeof step.on === 'string' ? 'Sacrifice' : 'Destroy', exile: 'Exile', bounce: 'Return to hand', tap: 'Tap' }[step.do];
      r.label = `${verb} ${describe(s, item, step.on, ids)}`;
      if (!ids.length) break;
      act.push(step.do === 'tap' ? { t: 'TAP', ids, v: true } : { t: 'MOVE', ids, to: step.do === 'exile' ? 'exile' : step.do === 'bounce' ? 'hand' : 'graveyard' });
      break;
    }
    case 'damage': {
      const v = total(step.n, times); r.n = v; r.edit = true;
      const all = select(s, db, item, step.on).filter(id => !hasKw(db, s.cards[id], 'indestructible'));
      const dies = all.filter(id => power(s, db, s.cards[id]).t <= v);
      r.label = `Deal ${v} damage to ${describe(s, item, step.on, all)}${dies.length ? `: ${dies.length} die` : ''}`;
      if (v > 0 && dies.length) act.push({ t: 'MOVE', ids: dies, to: 'graveyard' });
      break;
    }
    case 'proliferate': {
      const v = n ?? times; r.n = v; r.label = 'Proliferate';
      proliferate(s, db, item, v, act);
      break;
    }
    case 'ability': {
      r.n = n ?? step.n; r.edit = typeof step.n === 'number' || step.n === null;
      if (r.n === null) { r.guess = true; r.n = 1; }
      r.label = abilityByKey(step.key)?.title(r.n) || step.key;
      break;
    }
    default: r.label = 'Check the card';
  }
  return r;
}
// The cards a step's target means now.
function targets(s, db, item, on) {
  if (on === 'self') return onBoard(s, item.srcs || []);
  if (on === 'of') return onBoard(s, item.of?.length ? item.of : item.srcs || []);
  return select(s, db, item, on);
}
const KIND_WORDS = { creature: 'creature', permanent: 'permanent', nonland: 'nonland permanent', artifact: 'artifact', enchantment: 'enchantment', land: 'land' };
function describe(s, item, on, ids) {
  if (on === 'self') return item.name;
  if (on === 'of') return ids.length === 1 && s.cards[ids[0]] ? s.cards[ids[0]].name : plural(ids.length, 'creature');
  return plural(ids.length, KIND_WORDS[on.types || 'creature']);
}
// One more of each counter that helps the one who proliferates: its own +1/+1 and other counters, the other side's -1/-1,
// and the Survivors' poison when the Horde does it.
function proliferate(s, db, item, v, act) {
  if (!v) return;
  const mine = item.owner ? Object.values(s.seats || {}).flatMap(x => x.zones.battlefield) : s.zones.battlefield;
  const theirs = item.owner ? s.zones.battlefield : Object.values(s.seats || {}).flatMap(x => x.zones.battlefield);
  const has = (ids, f) => ids.filter(id => s.cards[id] && f(s.cards[id]));
  const plus = has(mine, c => (c.counters || 0) > 0), marks = has(mine, c => (c.marks || 0) > 0), minus = has(theirs, c => (c.counters || 0) < 0);
  if (plus.length) act.push({ t: 'COUNTER', ids: plus, d: v });
  if (marks.length) act.push({ t: 'COUNTER', ids: marks, d: v, kind: 'generic' });
  if (minus.length) act.push({ t: 'COUNTER', ids: minus, d: -v });
  if (!item.owner && (s.poison || 0) > 0) act.push({ t: 'POISON', d: v });
}

/** The token a step creates, among the card's related ones (`db[ref].parts`): by name, power and toughness (and colors, when
 * both say). A token the Horde's deck or the board already has is preferred, so they stack. null: not found (not loaded). */
export function pickToken(s, db, item, step) {
  const want = (step.name || '').toLowerCase();
  if (!want) return null;
  const same = (a, b) => [...(a || [])].sort().join() === [...(b || [])].sort().join();
  const fits = d => d && d.name?.toLowerCase() === want && (step.p == null || (+d.power === step.p && +d.toughness === step.t))
    && (step.colors == null || !d.colors || same(d.colors, step.colors));
  const pool = [...(s.deck?.tokenRefs || []), ...(s.zones?.battlefield || []).map(id => s.cards[id]?.ref)].filter(r => db[r]);
  const cands = (db[item.ref]?.parts || []).filter(r => fits(db[r]));
  if (!cands.length) return pool.find(r => fits(db[r])) || null;
  const twin = r => pool.find(d => db[d].name === db[r].name && db[d].power === db[r].power && db[d].toughness === db[r].toughness && db[d].type === db[r].type);
  return twin(cands[0]) || cands[0];
}
