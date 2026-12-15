// Triggered abilities ("When this creature enters, …"): reading them from card text, and finding which ones an action
// set off by comparing the state before and after it. Pure. What their effects do: effects.js. See docs/ABILITIES.md.
import { parseSubject } from './cardtext.js';
import { combatStrikes } from './combat.js';
import { blockersOf, isArea, seatOf, survivorsTurn, zoneOf } from './game.js';
import { face, hasKw, isFaceDown, isSpellCard, power, reaches, sidesOf } from './rules.js';

/** Every kind of event, with the tag the To do tab shows. */
export const WHENS = { spell: 'Resolves', cast: 'Cast', enters: 'Enters', attacks: 'Attacks', dies: 'Dies', damaged: 'Damaged',
  hits: 'Deals damage', upkeep: 'Upkeep', combat: 'Combat', end: 'End step', tokens: 'Tokens' };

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
const KEYWORDS = [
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
// The table already gives haste from such text (hasteGrants), and doesn't track mana.
const SKIP = /^(?:(?:you may |you )?add \{|(?:it|they|that creature|those creatures) gains? haste(?: until end of turn)?\.?$)/i;

const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clean = t => t.replace(/\s*\([^)]*\)/g, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/−/g, '-');
// The card's own name, and "this creature" and the like, as '~'.
function selfless(t, name) {
  const front = name.split(' // ')[0];
  for (const n of new Set([front, front.split(',')[0]])) if (n) t = t.replace(new RegExp(`(?<![\\w'])${escRe(clean(n))}(?![\\w])`, 'g'), '~');
  return t.replace(/\bthis (?:creature|permanent|enchantment|artifact|vehicle|token|land|aura|equipment|planeswalker)\b/gi, '~');
}
// "another Zombie", "one or more tokens you control", "a creature with defender" → a subject (parseSubject's, plus
// `creature`: only creatures, `kw`, `once`), or null if it isn't understood.
function subject(h) {
  const once = /^one or more /.test(h);
  h = h.replace(/^one or more (other )?/, 'all $1').replace(/^another /, 'each other ').replace(/^an? /, 'each ');
  let kw = null;
  h = h.replace(/ with (defender|flying|trample|infect|deathtouch)$|(?<=creature.*) with (defender|flying|trample|infect|deathtouch)(?= enters)/, (m, a, b) => { kw = a || b; return ''; });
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
// One event, "~ enters or attacks" → [{ when, subj, turn, once }], or null.
function parseEvent(e) {
  for (const [re, r] of FIXED) if (re.test(e)) return [r];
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
// "twice that many"). Not triggers, but to the players it is the same: tokens were made, so these come too. `add`: 'same' (more
// of those tokens) or 'plus' (others).
function moreTokens(line) {
  const m = line.match(/^If (?:an effect would create one or more( creature)? tokens|(?:one or more|a)( creature)? tokens? would be created|you would create one or more( creature)? tokens)( under your control)?, (.+?)\.?$/i);
  if (!m) return null;
  const r = { when: 'tokens', who: m[4] || /^If you/i.test(line) ? 'you' : 'all', ...((m[1] || m[2] || m[3]) && { creature: true }) };
  if (/\btwice that many\b/i.test(m[5])) return { ...r, add: 'same', effect: 'create that many more of those tokens.' };
  const p = m[5].match(/\bthose tokens plus (that many|an additional|a) (.+? tokens?)(?: (?:is|are) created)?(?: instead)?$/i);
  return p && { ...r, add: 'plus', effect: `create ${/^that/i.test(p[1]) ? 'that many' : 'a'} ${p[2]}.` };
}
const entry = (r, effect, line) => ({ when: r.when, subj: r.subj || null, ...(r.turn && { turn: r.turn }), ...(r.once && { once: true }), effect, line });
const isSpellType = type => /\b(?:Instant|Sorcery)\b/.test(type) && !/\b(?:Creature|Artifact|Enchantment|Land|Planeswalker|Battle)\b/.test(type.split(' // ')[0]);

function parseTriggers(text, type, name) {
  const lines = clean(text).split('\n').map(l => l.trim()).filter(Boolean), out = [];
  if (isSpellType(type)) {
    const t = lines.filter(l => !CASTING.test(l)).join('\n');
    return t ? [entry({ when: 'spell' }, t, t)] : [];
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
    if (more) { const { effect, ...r } = more; out.push({ ...entry(r, effect, line), add: r.add, who: r.who, ...(r.creature && { creature: true }) }); continue; }
    if (/^cumulative upkeep/i.test(line)) { out.push(entry({ when: 'upkeep', turn: 'you' }, 'pay its cumulative upkeep or sacrifice it', line)); continue; }
    const items = line.toLowerCase().replace(/\.$/, '').split(/[,;] */);
    if (!items.every(x => KEYWORD_ITEM.test(x))) continue;
    for (const x of items) for (const [kw, when, says] of KEYWORDS) {
      const k = x.match(new RegExp(`^${kw}(?: (\\d+))?$`));
      if (!k) continue;
      const effect = says(+k[1] || 1);
      out.push(entry({ when }, effect, `${x[0].toUpperCase() + x.slice(1)}: ${effect}`));
    }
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
const QUIET = new Set(['TRIGGER', 'TRIGGER_DONE', 'NOTE', 'SEAT', 'SEAT_DECK', 'SEAT_MULLIGAN', 'SEAT_KEEP', 'SEAT_SHUFFLE', 'SHUFFLE', 'LIFE', 'POISON', 'ANTHEM',
  'TAP', 'COUNTER', 'PUMP', 'KW', 'SIDE_KW', 'BOOST', 'LANE', 'ORDER', 'SEAT_MOD', 'SET_OPT', 'AREA_NAME', 'SEAT_TOP', 'REVEAL', 'REVEAL_OK', 'TAKE', 'FLIP', 'COPY', 'ATTACH']);
const onBoards = s => new Set(sidesOf(s).flatMap(zs => zs.battlefield));
const isCreature = (db, c) => { const t = face(db, c).type; return t ? /\bCreature\b/.test(t) : !!c.creature; };
// A token taken off the battlefield is gone from the state: the action says whether it died.
const killed = a => a.t === 'SBA' || a.t === 'END_COMBAT' || (a.t === 'MOVE' && a.to === 'graveyard');

/** The to-do items action `a` (state `prev` → `s`) set off. */
export function newTriggers(prev, s, db, a) {
  if (!prev || !s || !a || prev === s || QUIET.has(a.t)) return [];
  const was = onBoards(prev), now = onBoards(s), items = new Map();
  // `amt`: the damage dealt, or how many cards did it ("that many" in its effect).
  const add = (src, i, t, of, amt = 0) => {
    const key = [src.ref, t.when, i, src.owner || '', !!src.flipped].join('|');
    let it = items.get(key);
    if (!it) items.set(key, it = { ref: src.ref, name: src.name, ...(src.flipped && { flipped: true }), when: t.when, i, ...(src.owner && { owner: src.owner }), srcs: [] });
    if (it.srcs.length < 200) it.srcs.push(src.id);
    if (amt > 0) it.amt = Math.min(99999, (it.amt || 0) + amt);
    if (of.length) it.of = [...new Set([...it.of || [], ...of])].slice(0, 500);
  };
  // Who watches: the cards on a battlefield, as they are now, or as they were (they see what dies with them).
  const watchers = (st, ids) => [...ids].flatMap(id => { const c = st.cards[id], ts = c ? triggersOf(db, c) : NONE; return ts.length ? [{ c, ts }] : []; });
  let nowW = null, wasW = null;
  const watch = old => (old ? wasW ||= watchers(prev, was) : nowW ||= watchers(s, now));
  // `cards` did `when`: their own abilities, then those of the cards watching.
  const fire = (when, cards, old = false, amt = () => 0) => {
    if (!cards.length) return;
    for (const c of cards) triggersOf(db, c).forEach((t, i) => { if (t.when === when && !t.subj) add(c, i, t, [], amt(c)); });
    for (const { c: w, ts } of watch(old)) ts.forEach((t, i) => {
      if (t.when !== when || !t.subj) return;
      const hit = cards.filter(c => (t.subj.self && c.id === w.id) || (seen(w, c, t.subj)));
      if (t.once) { if (hit.length) add(w, i, t, hit.map(c => c.id), hit.reduce((n, c) => n + amt(c), 0) || hit.length); } else for (const c of hit) add(w, i, t, [c.id], amt(c));
    });
  };
  const seen = (w, c, b) => !isFaceDown(db, c) && reaches(db, w, c, face(db, c), b) && (!b.creature || isCreature(db, c))
    && (!b.kw || hasKw(db, c, b.kw)) && !(b.not && new RegExp(`\\b${b.not}\\b`, 'i').test(face(db, c).type || ''));
  const turn = (when, survivors, each = false) => {
    for (const { c, ts } of watch(false)) ts.forEach((t, i) => { if (t.when === when && (each || t.turn === 'each' || !!c.owner === survivors)) add(c, i, t, []); });
  };
  const zoneWas = id => (prev.cards[id] ? zoneOf(prev, id) : null);

  // Cast: the Horde's revealed cards and what goes on the stack; a Survivor's nonland card played from a hand, command zone or area.
  const moved = a.t === 'CAST_REVEALED' ? (prev.zones.reveal || []).filter(id => !(s.zones.reveal || []).includes(id))
    : (s.zones.stack || []).filter(id => !(prev.zones.stack || []).includes(id));
  const played = [...now].filter(id => !was.has(id) && s.cards[id].owner && (['hand', 'command'].includes(zoneWas(id)) || isArea(zoneWas(id))) && !/\bLand\b/.test(face(db, s.cards[id]).type || ''));
  fire('cast', [...moved, ...played].map(id => s.cards[id]).filter(c => c && !c.token && !isFaceDown(db, c)));
  if (a.t === 'RESOLVE_STACK' && !a.countered && prev.zones.stack?.includes(a.id) && !s.zones.stack.includes(a.id)) fire('spell', [prev.cards[a.id]]);
  fire('spell', [...now].filter(id => !was.has(id) && s.cards[id].owner && isSpellCard(db, s.cards[id])).map(id => s.cards[id]));

  fire('enters', [...now].filter(id => !was.has(id)).map(id => s.cards[id]).filter(c => !isSpellCard(db, c)));
  // Tokens made by an effect (not `extra`: those already come from one of these). What doubles them counts for the ones after
  // it too: with two doublers, one token becomes four, and "plus that many" is four more.
  if (a.t === 'CREATE' || a.t === 'CLONE') {
    const made = [...now].filter(id => !prev.cards[id]).map(id => s.cards[id]), n = made.length, ids = made.map(c => c.id);
    const mine = watch(true).filter(({ c: w }) => n && (w.owner || '') === (made[0].owner || '')), every = watch(true);
    const fits = (w, t) => (t.who === 'all' || (w.owner || '') === (made[0].owner || '')) && (!t.creature || isCreature(db, made[0]));
    let k = 1;
    if (n && !a.extra) {
      const each = add0 => every.forEach(({ c: w, ts }) => ts.forEach((t, i) => { if (t.when === 'tokens' && t.add === add0 && fits(w, t)) { add(w, i, t, ids, n * k); if (add0 === 'same') k *= 2; } }));
      each('same'); each('plus');
    }
    for (const { c: w, ts } of mine) ts.forEach((t, i) => { if (t.when === 'tokens' && !t.add) for (let j = t.once ? 1 : n; j > 0; j--) add(w, i, t, ids, t.once ? n : 1); });
  }
  const left = [...was].filter(id => !now.has(id) && (s.cards[id] ? zoneOf(s, id) === 'graveyard' : killed(a))).map(id => prev.cards[id]);
  // Any card's own "put into a graveyard" counts; others watch creatures.
  fireDead(left);
  function fireDead(cards) {
    const cre = cards.filter(c => isCreature(db, c));
    for (const c of cards) if (!cre.includes(c)) triggersOf(db, c).forEach((t, i) => { if (t.when === 'dies' && !t.subj) add(c, i, t, []); });
    fire('dies', cre, true);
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
