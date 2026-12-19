// Card text → steps. readEffects() reads an effect, readModes() a "choose one —". New wordings: an entry in PATTERNS.
import { PUMP_KW } from '../actions.js';
import { DICE, DICE_MAX } from '../dice.js';
import { abilityByKey, readAbilities } from '../abilities.js';
import { AMT, COLORS, NOT_COUNTERS, NUMW, WORDS, isKw, plain } from './words.js';
import { amount, bonus, neg } from './amounts.js';
import { parseGroup } from './groups.js';

/* ---------- reading the text ---------- */
// Players: "you", "each opponent"… ('opp': the other side; the Survivors are one side; 'that': thatPlayer()).
const PLAYER = /^(you|each opponent|each of your opponents|your opponents|target opponent|an opponent|each other player|the defending player|defending player|that player|that source's controller|each player|target player) /i;
const whoOf = w => (w = w.toLowerCase()) === 'you' ? 'you' : w === 'each player' ? 'each' : w === 'that player' ? 'that' : 'opp';
// Whom a card's controller picks: 'any' player, or one of the opponents ('opp'). Until then the step reads as the other side.
const aimOf = w => (/^(?:target player|any target)/i.test(w) ? 'any' : /^target opponent/i.test(w) ? 'opp' : null);
const everyOne = w => /^(?:each|your opponents)/i.test(w);      // each of them does it, not one
const SELF = /^(?:~|this creature|him|her)$/i, OF = /^(?:it|that creature|that token|that permanent|them|those creatures|those tokens|<them>)$/i;
const PLAYERS = { 'each opponent': 'opp', 'target opponent': 'opp', 'an opponent': 'opp', 'defending player': 'opp', 'the defending player': 'opp', 'that player': 'that',
  'target opponent or planeswalker': 'opp', 'target player or planeswalker': 'opp', 'any target': 'opp', 'each other player': 'opp', 'each player': 'each', you: 'you', 'target player': 'opp' };
// What a step acts on: the card ('self'), the creature that caused it ('of'), or a group.
// "it" after the effect made a token is that token: not the card that caused it.
// After a step on something else, "it" is that (`ctx.it`: 'self', 'of', a group, or null when the table can't say which).
function itIs(t, ctx) {
  if (ctx.made) return null;
  if (ctx.it === undefined || /^<them>$/.test(t)) return 'of';
  const many = /^(?:them|those)\b/i.test(t);
  return ctx.it && (typeof ctx.it === 'object' ? many : !many || ctx.it === 'of') ? ctx.it : null;
}
const onWhat = (t, ctx) => SELF.test(t) ? 'self' : OF.test(t) ? itIs(t, ctx) : /\btarget\b/i.test(t) ? targetOf(t) : parseGroup(t);
// "target creature you control", "up to two target creatures": { pick: which cards qualify, n, upTo }.
function targetOf(t) {
  const m = t.match(new RegExp(`^(up to )?(?:(another|one|two|three|four|five|six|seven|eight)(?: other)? )?target (.+)$`, 'i'));
  if (!m) return null;
  const n = NUMW[m[2]?.toLowerCase()] || 1, on = parseGroup(`${n > 1 ? 'all' : 'each'} ${/^another$/i.test(m[2] || '') ? 'other ' : ''}${m[3]}`);
  return on && { pick: on, n, ...(m[1] && { upTo: true }) };
}
// A step on a target becomes "choose the cards, then do this to them".
const aimed = step => (step.on?.pick ? { do: 'pick', on: step.on.pick, n: step.on.n, ...(step.on.upTo && { upTo: true }), then: { ...step, on: undefined } } : step);
// "sacrifices two permanents", "discards a card": a player chooses among their own.
const own = (act, who, ctx, n, on) => ({ do: 'pick', who, n, ...(ctx.all && who !== 'you' && { each: true }), ...(on ? { on: { ...on, who: 'you' } } : { hand: true }), then: { do: act } });
// "Each player" chooses side by side: the card's own side, then the other.
// "Double the power and toughness of each creature you control": `what`: 'p', 't', 'pt' or 'c' (its +1/+1 counters); `by`: 2, 3.
function doubled(times, what, t, eot, ctx) {
  const on = onWhat(t, ctx), w = what.toLowerCase();
  if (!on || (w !== 'c' && !eot && !ctx.eot)) return null;
  return ok(aimed({ do: 'double', on, by: /^triple/i.test(times) ? 3 : 2, what: w === 'c' ? 'c' : w === 'power' ? 'p' : w === 'toughness' ? 't' : 'pt' }));
}
const bySide = (who, f) => (who === 'each' ? [f('you'), f('opp')] : [f(who)]);
const kwList = w => { const l = w.toLowerCase().split(/,? and |, /).map(x => x.trim()); return l.every(k => PUMP_KW.includes(k)) ? l : null; };

// One token ("two 2/2 black Zombie creature tokens", "a Treasure token", "a token that's a copy of ~").
function tokenPart(part, ctx) {
  let p = part.trim();
  const cp = p.match(new RegExp(`^${AMT} tokens? that(?:'s| is| are) (?:a )?cop(?:y|ies) of ([^,]+)$`, 'i'));
  if (cp) {
    const n = amount(cp[1], ctx), on = /\bexcept\b/i.test(cp[2]) ? null : onWhat(cp[2], ctx);
    return n === undefined || !on ? null : on === 'self' ? { do: 'copy', n } : aimed({ do: 'copy', n, on });
  }
  const m = p.match(new RegExp(`^(a number of|${AMT.slice(1, -1)}) (.+)$`, 'i'));
  if (!m) return null;
  let n, rest = m[2], name = null;
  if (/^a number of$/i.test(m[1])) {
    const eq = rest.match(/^(.+?) equal to (.+)$/i);
    if (!eq) return null;
    n = { x: eq[2].toLowerCase() }; rest = eq[1];
  } else if ((n = amount(m[1], ctx)) === undefined) return null;
  let tapped = false, attacking = false;
  const kw = [];
  for (let again = true; again;) {
    again = false;
    const t = rest.match(/\s+(?:that(?:'s| is| are) |and are )?(tapped and attacking|tapped|attacking)$/i);
    if (t) { tapped ||= /tapped/i.test(t[1]); attacking ||= /attacking/i.test(t[1]); rest = rest.slice(0, t.index); again = true; }
    const nm = rest.match(/\s+named (.+)$/i);
    if (nm) { name = nm[1].trim(); rest = rest.slice(0, nm.index); again = true; }
    const w = rest.match(/\s+(?:with|that has|that have|and has|and have) ((?:<q>|[a-z ]+?)(?: \d+)?(?:(?:,| and) (?:<q>|[a-z ]+?))*)$/i);
    if (w) {
      const ks = w[1].split(/,? and |, /).map(k => k.trim().toLowerCase());
      if (!ks.every(k => k === '<q>' || isKw(k))) return null;
      kw.push(...ks.filter(k => k !== '<q>'));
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
  if (kw.length) step.kw = kw.sort();                      // which of the card's tokens it is (Wurmcoil Engine's two)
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
  [/^~ becomes level (\d+)$/i, m => ok({ do: 'level', n: +m[1] }), false],
  [/^~ becomes an? (?:artifact )?creature until end of turn$/i, () => ok({ do: 'animate' }), false],
  [new RegExp(`^put ${AMT} (\\+1/\\+1|-1/-1|[a-z]+) counters? on (.+)$`, 'i'), (m, ctx) => {
    const v = amount(m[1], ctx), kind = m[2].toLowerCase(), on = onWhat(m[3], ctx);
    if (v === undefined || !on || NOT_COUNTERS.includes(kind)) return null;
    return ok(aimed(kind === '-1/-1' ? { do: 'counters', on, n: neg(v), kind: '' } : kind === '+1/+1' ? { do: 'counters', on, n: v, kind: '' }
      : { do: 'counters', on, n: v, kind: 'generic', word: kind }));
  }, false],
  [new RegExp(`^(.+?) gets? ([+-]\\d+|[+-]x)/([+-]\\d+|[+-]x)(?: and (?:gains?|has|have) (.+?))?( until end of turn)?$`, 'i'), (m, ctx) => {
    if (!m[5] && !ctx.eot) return null;
    const on = onWhat(m[1], ctx), p = bonus(m[2], ctx), t = bonus(m[3], ctx), kw = m[4] ? kwList(m[4]) : [];
    return !on || p === undefined || t === undefined || !kw ? null : ok(aimed({ do: 'pump', on, p, t, kw }));
  }, false],
  [new RegExp(`^(.+?) (?:gains?|have|has) (.+?) and gets? ([+-]\\d+|[+-]x)/([+-]\\d+|[+-]x)( until end of turn)?$`, 'i'), (m, ctx) => {
    if (!m[5] && !ctx.eot) return null;
    const on = onWhat(m[1], ctx), p = bonus(m[3], ctx), t = bonus(m[4], ctx), kw = kwList(m[2]);
    return !on || p === undefined || t === undefined || !kw ? null : ok(aimed({ do: 'pump', on, p, t, kw }));
  }, false],
  [/^(.+?) (?:gains?|have|has) (.+?) until end of turn$/i, (m, ctx) => {
    const on = onWhat(m[1], ctx), kw = kwList(m[2]);
    return !on || !kw ? null : ok(aimed({ do: 'pump', on, p: 0, t: 0, kw }));
  }, false],
  [/^(destroy|exile|tap) (all|each|every) (.+)$/i, (m) => { const on = parseGroup(`${m[2]} ${m[3]}`); return on ? ok({ do: m[1].toLowerCase(), on }) : null; }, false],
  [/^(destroy|exile|tap) ((?:up to )?.*\btarget .+?)( until ~ leaves the battlefield)?$/i, (m, ctx) => {
    const on = targetOf(m[2]);
    if (m[3]) ctx.check = true;                        // it comes back later: the players see to that
    return on && ok(aimed({ do: m[1].toLowerCase(), on }));
  }, false],
  [/^return ((?:up to )?.*\btarget .+?) to (?:their|its) owners?'?s? hands?$/i, (m) => { const on = targetOf(m[1]); return on && ok(aimed({ do: 'bounce', on })); }, false],
  [/^(?:~|it) fights (.*\btarget .+)$/i, (m) => { const on = targetOf(m[1]); return on && ok(aimed({ do: 'fight', on })); }, false],
  [new RegExp(`^(sacrifice|exile)s? (another|${AMT.slice(1)} (.+?)(?: (?:they|you) control)?(?: of (?:their|your) choice)?$`, 'i'), (m, ctx, who) => {
    if (/^exile/i.test(m[1]) && !/ (?:they|you) control/i.test(m[0])) return null;
    const other = /^another$/i.test(m[2]), n = other ? 1 : amount(m[2], ctx), on = parseGroup(`${typeof n === 'number' && n > 1 || n?.x ? 'all' : 'each'} ${other ? 'other ' : ''}${m[3]}`);
    return n === undefined || !on ? null : bySide(who, w => own(/^exile/i.test(m[1]) ? 'exile' : 'sacrifice', w, ctx, n, on));
  }, true],
  [new RegExp(`^discards? ${AMT} cards?$`, 'i'), (m, ctx, who) => { const v = amount(m[1], ctx); return v === undefined ? null : bySide(who, w => own('discard', w, ctx, v)); }, true],
  [new RegExp(`^exiles? ${AMT} cards? from (?:their|your) hand$`, 'i'), (m, ctx, who) => { const v = amount(m[1], ctx); return v === undefined ? null : bySide(who, w => own('exile', w, ctx, v)); }, true],
  [new RegExp(`^exiles? the top (?:${AMT} )?cards? of (?:their|your) library$`, 'i'), (m, ctx, who) => { const v = m[1] ? amount(m[1], ctx) : 1; return v === undefined ? null : ok({ do: 'exiletop', who, n: v }); }, true],
  [/^return (all|each|every) (.+?) to (?:their|its) owners?'? hands?(,? except for .+)?$/i, (m) => { const on = parseGroup(`${m[1]} ${m[2]}${m[3] || ''}`); return on ? ok({ do: 'bounce', on }) : null; }, false],
  [/^sacrifices? (~|this creature|it|that creature|that token)$/i, (m, ctx) => { const on = onWhat(m[1], ctx); return on && ok({ do: 'destroy', on }); }, false],
  // What a delayed or "when you do" trigger is about (<them>: the cards it was made with, see `later`).
  [/^(sacrifice|exile|tap) <them>$/i, (m) => ok({ do: m[1].toLowerCase(), on: 'of' }), false],
  [/^return <them> to (?:their|its) owners?'?s? hands?$/i, () => ok({ do: 'bounce', on: 'of' }), false],
  [/^return <them> to the battlefield( tapped)?(?: under (?:their|its) owners?'?s? control)?$/i, (m) => ok({ do: 'return', on: 'of', ...(m[1] && { tapped: true }) }), false],
  [/^(double|triple) (?:the )?(power and toughness|power|toughness) of (.+?)( until end of turn)?$/i, (m, ctx) => doubled(m[1], m[2], m[3], m[4], ctx), false],
  [/^(double|triple) (.+?)(?:'s|(?<=\bit)s) (power and toughness|power|toughness)( until end of turn)?$/i, (m, ctx) => doubled(m[1], m[3], m[2], m[4], ctx), false],
  [/^(double|triple) the number of \+1\/\+1 counters on (.+)$/i, (m, ctx) => doubled(m[1], 'c', m[2], true, ctx), false],
  // "Roll a d20", "roll two six-sided dice", "flip a coin".
  [new RegExp(`^roll ${AMT} (?:d(\\d+)s?|(${WORDS})-sided (?:die|dice))$`, 'i'), (m, ctx) => rolled(+m[2] || NUMW[m[3].toLowerCase()], amount(m[1], ctx), ctx), false],
  [new RegExp(`^flip ${AMT} coins?$`, 'i'), (m, ctx) => rolled(2, amount(m[1], ctx), ctx, true), false],
  [/^proliferate$/i, () => ok({ do: 'proliferate' }), false],
  [/^[Cc]reate an? ([A-Z][A-Za-z ]+?) Role token attached to (.+)$/, (m, ctx) => { const on = onWhat(m[2], ctx); return on && ok(aimed({ do: 'role', name: m[1], on })); }, false],
  // "Gain control of all creatures with power 4 or greater until end of turn", "Untap all creatures and gain control of them…".
  // What follows about them ("Untap those creatures. They gain haste…") joins this step: see `follow`.
  [/^(untap )?(?:(.+) and )?gain control of (.+?)( until end of turn)?$/i, (m, ctx) => {
    if (!m[1] !== !m[2] || (m[1] && !/^them$|^it$/i.test(m[3]))) return null;
    const on = onWhat(m[2] || m[3], ctx);
    return on && typeof on !== 'string' ? ok(aimed({ do: 'control', on, ...((m[4] || ctx.eot) && { eot: true }), ...(m[1] && { untap: true }) })) : null;
  }, false],
  [/^create (.+)$/i, (m, ctx) => create(m[1], ctx), false],
  [/^(?:they|it) can'?t be regenerated$/i, noop, true],
  [/^(?:it|they|those tokens?|that token|each of them|the tokens?) (?:gains?|has|have) haste(?: until end of turn)?$/i, noop, true],    // the table does haste
  [/^(?:it|they|those tokens?|that token|each of them|the tokens?) (?:gains?|has|have) <q>$/i, noop, true],                        // a token's own ability
];
function rolled(die, dice, ctx, coin) {
  if (!DICE.includes(die) || !(dice >= 1 && dice <= DICE_MAX)) return null;
  ctx.rolled = true;
  return [{ do: 'roll', die, dice, ...(coin && { coin }) }];
}
// After a roll, "if you win the flip, …" and "if the result is 10 or higher, …" are rows of its table. (Heads, 1, wins.)
const WON = /^if you (win|lose) the flip, (.+)$/i, SHOWS = /^if (?:the result is|you roll(?:ed)?) (?:an? )?(\d+)( or (?:higher|greater|more)| or (?:lower|less))?, (.+)$/i;
function rowOf(t) {
  let m = t.match(WON);
  if (m) { const v = /^win$/i.test(m[1]) ? 1 : 2; return { lo: v, hi: v, text: m[2] }; }
  m = t.match(SHOWS);
  return m && { lo: /lower|less/i.test(m[2] || '') ? 1 : +m[1], hi: /higher|greater|more/i.test(m[2] || '') ? 999 : +m[1], text: m[3] };
}
// "~ deals N damage to …": players lose life, creatures take damage.
function dealt(n, to) {
  if (n === undefined) return null;
  const T = to.toLowerCase().trim(), both = T.match(/^(.+?) and each (player|opponent)$/);
  const steps = [];
  if (both) {
    const g = parseGroup(both[1]);
    if (!g) return null;
    steps.push({ do: 'damage', on: g, n }, { do: 'life', who: both[2] === 'player' ? 'each' : 'opp', n: neg(n) });
  } else if (PLAYERS[T]) steps.push({ do: 'life', who: PLAYERS[T], n: neg(n), ...(aimOf(T) && { aim: aimOf(T) }) });
  else if (/\btarget\b/.test(T)) { const on = targetOf(T); if (!on) return null; steps.push(aimed({ do: 'damage', on, n })); }
  else { const g = parseGroup(T); if (!g) return null; steps.push({ do: 'damage', on: g, n }); }
  if (/planeswalker$|^any target$/.test(T)) steps.check = true;
  return steps;
}
// Scry, surveil, investigate, "reveal the top 4": abilities.js reads them; only a clause that is nothing else counts.
const ABILITY_CLAUSE = /^(?:you )?(?:(?:scry|surveil|discover|investigate)\b[\w ]*|reveal the top [\w ]+ of your library|look at the top [\w ]+ of your library|reveal cards from the top of your library until you reveal an? [a-z ]+? cards?)$/i;
function abilities(c, ctx) {
  // "cascade", "scry 2 twice", "discover X three times": done `repeat` times, one after another.
  const times = !/investigate/i.test(c) && c.match(/ (?:twice|(\w+) times)$/i), repeat = times ? times[1] ? amount(times[1], ctx) : 2 : 1;
  if (times) c = c.slice(0, times.index);
  if (typeof repeat !== 'number') return null;
  const again = repeat > 1 && { repeat }, cas = c.match(/^cascade(?: (\d+|x))?$/i);
  if (cas) return [{ do: 'ability', key: 'cascade', n: cas[1] ? amount(cas[1], ctx) : { x: '~\'s mana value' }, ...again }];
  if (!ABILITY_CLAUSE.test(c) || /for each|that many|number of/i.test(c)) return null;
  const hits = readAbilities(c);
  if (hits.length !== 1) return null;
  const a = abilityByKey(hits[0].key);
  return [a.does === 'token' ? { do: 'token', n: hits[0].n ?? 1, name: a.token.name, p: null, t: null } : { do: 'ability', key: a.key, n: hits[0].n ?? (/ x\b/i.test(c) ? amount('x', ctx) : null), ...again }];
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
  if (sm) { who = ctx.who = whoOf(sm[1]); ctx.all = everyOne(sm[1]); c = c.slice(sm[0].length);
    ctx.aim = aimOf(sm[1]) || (who === 'that' ? ctx.aimed : null);         // "target player draws two cards. That player loses 2 life."
    ctx.aimed = ctx.aim || ctx.aimed; }
  for (const [re, build, anyone] of PATTERNS) {
    if (!anyone && who !== 'you') continue;
    const m = c.match(re), steps = m && build(m, ctx, who);
    if (steps) {
      ctx.who = who;
      if (steps.check) ctx.check = true;
      for (const st of steps) if ('on' in st || st.do === 'pick') ctx.it = st.do === 'pick' ? null : st.on;
      if (ctx.each && !steps.some(st => 'on' in st)) ctx.it = parseGroup('each ' + ctx.each) || ctx.it;
      return ctx.aim ? steps.map(st => (st.who === 'opp' || st.who === 'that' ? { ...st, who: 'opp', aim: ctx.aim } : st)) : steps;
    }
  }
  const a = who === 'you' && !e && abilities(c, ctx);
  if (a) { ctx.who = who; return a; }
  if (/\btarget\b|\bchoose\b/i.test(c)) ctx.it = null;         // "it" after this is something the table didn't read
  return null;
}
// Clauses of a sentence: "you lose 1 life and create a Clue token", "…, then proliferate".
const VERB = '(?:you|each|that|they|it|~|creates?|draws?|gains?|loses?|put|mills?|destroy|exiles?|return|tap|sacrifices?|discards?|proliferate|investigate|scry|surveil|reveal|look|deals?|doubles?|triples?|roll|flip)\\b';
const SPLIT = new RegExp(`,? then |, and then |; | and (?=${VERB})|, (?=${VERB})`, 'i');
// After "gain control of…": "Untap those creatures", "They gain haste until end of turn" are about the cards just taken.
const THEM = '(?:it|they|them|(?:that|those) (?:creature|permanent|artifact)s?)';
const UNTAP = new RegExp(`^untap ${THEM}$`, 'i'), GIVEN = new RegExp(`^(until end of turn, )?${THEM} gains? (.+?)( until end of turn)?$`, 'i');
function follow(t, ctx) {
  const last = ctx.steps.at(-1), st = last?.do === 'pick' ? last.then : last;
  if (st?.do !== 'control') return false;
  const both = t.match(/^(untap .+?) and (.+)$/i);
  if (both && UNTAP.test(both[1]) && GIVEN.test(both[2])) return follow(both[1], ctx) && follow(both[2], ctx);
  if (UNTAP.test(t)) { st.untap = true; return true; }
  const m = t.match(GIVEN), kw = m && (m[1] || m[3]) && kwList(m[2]);
  if (kw) st.kw = [...st.kw || [], ...kw];
  return !!kw;
}
// An effect that makes a trigger of its own: "at the beginning of the next end step, …" (603.7), "when you do, …" (603.12). Its
// text is kept for when it triggers. "It", "those tokens" in it: the tokens made here, the cards the step before acted on, or the
// card that caused all this (`them`: which); <it> when that can't be told, so the player sees to it.
const NEXT = { 'the next end step': ['end', 'each'], 'your next end step': ['end', 'you'], 'your next upkeep': ['upkeep', 'you'], "the next turn's upkeep": ['upkeep', 'each'], 'the next upkeep': ['upkeep', 'each'] };
const NEXTS = `at the beginning of (${Object.keys(NEXT).join('|')})`;
const LATER = new RegExp(`^${NEXTS}, (.+)$`, 'i'), LATER_END = new RegExp(`^(.+?),? ${NEXTS}$`, 'i'), DONE = /^when you do, (.+)$/i;
const THOSE = /\b(?:it|them|(?:that|those|the) (?:creature|token|permanent|card)s?)\b/gi;
function later(step, text, ctx) {
  const last = ctx.steps.at(-1), them = ctx.made ? 'made' : last && last.do !== 'delay' ? (last.do === 'pick' || last.on ? 'on' : null) : ctx.check ? null : 'of';
  let about = false;
  text = text.replace(THOSE, () => { about = true; return them ? '<them>' : '<it>'; });
  ctx.steps.push({ ...step, text, ...(about && them && { them }) });
  if (about && !them) ctx.check = true;
}
const delay = w => { const [when, turn] = NEXT[w.toLowerCase()]; return { do: 'delay', when, turn }; };
function sentence(text, ctx) {
  let t = text.replace(/\.$/, '').trim();
  if (!t || follow(t, ctx)) return;
  if (ctx.rolled && /^(?:if|otherwise)\b/i.test(t)) {          // another "if" depends on the roll in a way only the players know: no step
    const row = rowOf(t);
    if (row) ctx.steps.push({ do: 'table', rows: [row] }); else ctx.check = true;
    return;
  }
  let m = t.match(DONE);
  if (m) { later({ do: 'when' }, m[1], ctx); return; }
  m = t.match(LATER);
  if (m) { later(delay(m[1]), m[2], ctx); return; }
  // "For each token you control, create a token that's a copy of that permanent": as they are now, the new ones not among them.
  m = t.match(/^for each ([^,]+), (create .+ of) (?:it|that [a-z]+)$/i);
  const each = m && parseGroup('each ' + m[1]), copy = each && tokenPart(m[2].replace(/^create /i, '') + ' ~', ctx);
  if (copy?.do === 'copy') { ctx.steps.push({ ...copy, on: each }); ctx.made = true; return; }
  if (/\binstead\b|^(?:otherwise|for each|repeat|twice)\b|\bunless\b|\brepeat this process\b/i.test(t)) { ctx.check = true; return; }       // replaces or undoes something: no step of its own
  if (/^(?:until end of turn, )?(?:when|whenever|at) /i.test(t)) { ctx.check = true; return; }          // something for later, not now
  const cond = t.match(/^(?:if|as long as) [^,]+, /i);
  if (cond) { ctx.check = true; t = t.slice(cond[0].length); }
  const tail = t.match(/,? if .+$/i);
  if (tail) { ctx.check = true; t = t.slice(0, tail.index); }
  m = t.match(LATER_END);
  if (m) {                                              // "create a token and sacrifice it at the beginning of…": only the last of them waits
    const parts = m[1].split(SPLIT), end = parts.pop();
    if (parts.length) { if (end.search(THOSE) < 0) { ctx.check = true; return; } parts.forEach(p => sentence(p, ctx)); }
    later(delay(m[2]), end, ctx);
    return;
  }
  const wh = t.match(/,? where x is (?:equal to )?(.+?)(, (?:and )?then .+)?$/i);
  ctx.where = wh ? wh[1].toLowerCase() : null;
  if (wh) t = t.slice(0, wh.index) + (wh[2] || '');
  ctx.who = 'you'; ctx.all = false; ctx.aim = null;
  const it = ctx.it;
  let steps = clause(t, ctx);
  // "Draw cards equal to its power, then discard three cards": the number isn't all the rest of the sentence.
  if (steps?.some(st => SPLIT.test((st.then || st).n?.x || ''))) steps = null;
  if (!steps) { ctx.who = 'you'; ctx.all = false; ctx.aim = null; ctx.it = it; steps = t.split(SPLIT).map(p => clause(p, ctx)); if (steps.includes(null)) ctx.check = true; steps = steps.filter(Boolean).flat(); }
  // "…, where X is …": X is worked out once, before the first of them (resolve.js).
  if (ctx.where && steps.length > 1) { const same = ctx.xs = (ctx.xs || 0) + 1; steps = steps.map(st => ({ ...st, same })); }
  for (const st of steps) { ctx.steps.push(st); if (['token', 'copy'].includes((st.then || st).do)) ctx.made = true; if ('n' in st) ctx.last = st.n; if (st.do === 'roll') ctx.last = { x: 'the result' }; }
}

const cache = new Map();
/** The steps an effect's text makes, and whether the text has more than they cover (a condition, a choice, a target…).
 * `name`: the card's, so "Kangee deals 2 damage" reads as "this creature deals…". */
/** "Choose one —" and its options: { min, max, modes: [{ text, steps, check }], check }, or null when there are none. How many to
 * choose: `min` to `max`. `check`: more than the options (a condition, a cost, "that hasn't been chosen") is up to the players. */
export function readModes(effect, name = '') {
  if (!effect?.includes('•')) return null;
  const key = name + '\0' + effect;
  if (modeCache.has(key)) return modeCache.get(key);
  const [head, ...rest] = effect.split('•'), m = head.match(/\bchoose\b([\s\S]*)$/i), tail = [];
  let r = null;
  if (m) {
    const modes = rest.map(x => {
      const [line, ...more] = x.trim().split('\n');
      tail.push(...more.filter(y => y.trim()));
      return { text: line.trim(), ...parse(line.trim().replace(/^[^—.]{1,40} — /, ''), name) };      // without its name ("Sell Contraband — ")
    });
    const h = m[1].toLowerCase(), all = modes.length, n = h.match(/^ (up to )?(one|two|three|four|five)\b/);
    let min = n ? NUMW[n[2]] : 1, max = n ? min : all;
    if (n?.[1] || !n) min = 0;
    if (/\bone or (?:both|more)\b|\byou may choose (?:both|two|any number)/.test(h)) max = all;
    r = { min: Math.min(min, all), max: Math.min(max, all), modes, check: !/^\s*choose [^.]*$/i.test(head) || /hasn't been|random|\bx\b/.test(h) || tail.length > 0 };
  }
  modeCache.set(key, r);
  return r;
}
const modeCache = new Map();
export function readEffects(effect, name = '') {
  const key = name + '\0' + effect;
  let r = cache.get(key);
  if (!r) cache.set(key, r = parse(effect || '', name));
  return r;
}
function parse(effect, name) {
  // The rows of a die's table ("1—9 | …", "20 | …"), after the text that rolls it.
  const rows = [], t = plain(effect, name).replace(/^\s*(\d+)(?:\s*[—-]\s*(\d+)|(\+))? \| (.+)$/gm, (m, lo, hi, up, text) => { rows.push({ lo: +lo, hi: up ? 999 : +(hi || lo), text }); return ''; });
  const ctx = { steps: [], check: false, short: name.split(',')[0] };
  if (/\bchoose (?:one|two|three|four|any number|up to|one or both)\b|•/i.test(t)) return { steps: [], check: true };
  for (const line of t.split(/\n+|(?<=[.!?])\s+/)) sentence(line, ctx);
  if (rows.length) { if (ctx.rolled) ctx.steps.push({ do: 'table', rows }); else ctx.check = true; }
  let steps = ctx.steps;
  // "Exile it, then return it to the battlefield": a blink isn't an exile (unless it comes back later).
  if (!steps.some(x => x.do === 'delay') && /\breturns? (?:it|them|those cards?|that card|the exiled cards?|each of them)[^.]*\bto the battlefield\b/i.test(t) && steps.some(x => x.do === 'exile' || x.do === 'bounce')) {
    steps = steps.filter(x => x.do !== 'exile' && x.do !== 'bounce'); ctx.check = true;
  }
  return { steps, check: ctx.check };
}
