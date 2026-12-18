// Activated abilities ("{2}, {T}: Draw a card.", a planeswalker's "+1: …"): reading them from card text, and what paying for one
// does. Pure. How one gets on the stack: ui/activate.js. The table doesn't track mana: that part of a cost is only shown.
import { AMT, NUMW, plain } from './effects/words.js';
import { readEffects } from './effects/read.js';

const ROW = /^\d+(?:\s*[—–-]\s*\d+|\+)? \|/;
/** A text's lines, each with those that belong to it: the options of a "choose one —", the rows of a die's table ("1—9 | …"). */
export function joinLines(lines) {
  const out = [];
  for (const l of lines) if (out.length && (l.startsWith('•') || ROW.test(l))) out[out.length - 1] += '\n' + l; else out.push(l);
  return out;
}

const ABILITY = /^(?:[A-Z][^:"•{]{0,40} — )?([^:"•]+): ([\s\S]+)$/, LOYALTY = /^([+-]?(?:\d+|X)): ([\s\S]+)$/;
const VERB = '(?:sacrifice|discard|pay|tap|untap|remove|exile|return|put|mill|reveal)\\b';
const COST = new RegExp(`\\{|^${VERB}`, 'i'), PARTS = new RegExp(`, (?=\\{|${VERB})`, 'i');
// Limits on when: up to the players. They say nothing about what the ability does.
const LIMITS = /(?:^|(?<=[.)]))\s*(?:Activate (?:this ability )?(?:only|no more than)|Spend this mana only)\b[^.]*\.?/gi;
const AS_SORCERY = /activate only as a sorcery|activate (?:this ability )?only (?:any time you could cast a sorcery|during your turn)/i;

/** A cost, part by part: { mana, tap, untap, life, self: 'sacrifice' | 'exile' | 'hand', counters: { n, kind }, choose, other }. `choose`: sentences
 *  the ability starts with when it resolves, as the player picks the cards ("Discard a card"). `other`: text only the player can pay. */
export function readCost(cost, name = '') {
  const r = { mana: '', choose: [], other: [] };
  for (const part of cost.split(PARTS).map(x => x.trim())) {
    const p = plain(part, name).trim();
    let m;
    if (/^\{T\}$/i.test(p)) r.tap = true;
    else if (/^\{Q\}$/i.test(p)) r.untap = true;
    else if (/^(?:\{[^}]+\})+$/.test(p)) r.mana += p;
    else if ((m = p.match(/^pay (\d+) life$/i))) r.life = +m[1];
    else if (/^(?:sacrifice|exile) ~$/i.test(p)) r.self = p.split(' ')[0].toLowerCase();
    else if (/^return ~ to its owner's hand$/i.test(p)) r.self = 'hand';
    else if ((m = p.match(new RegExp(`^remove ${AMT} (?:(\\+1/\\+1|-1/-1|[a-z]+) )?counters? from (?:~|it)$`, 'i'))) && (+m[1] || NUMW[m[1].toLowerCase()]) && !r.counters)
      r.counters = { n: +m[1] || NUMW[m[1].toLowerCase()], kind: m[2] === '+1/+1' ? 'plus' : m[2] === '-1/-1' ? 'minus' : 'generic' };
    else {
      const e = readEffects(p, name);
      if (e.steps.length && !e.check) r.choose.push(part); else r.other.push(part);
    }
  }
  return r;
}

function parse(text, type, name) {
  const out = [], clean = text.replace(/\s*\([^)]*\)/g, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/−/g, '-');
  for (const line of joinLines(clean.split('\n').map(l => l.trim()).filter(Boolean))) {
    const loy = /\bPlaneswalker\b/.test(type) && line.match(LOYALTY), m = loy || line.match(ABILITY);
    if (!m || /^(?:when|whenever|at) /i.test(line) || (!loy && !COST.test(m[1]))) continue;
    // From a hand or a graveyard, not from the battlefield.
    if (/\bdiscard ~|~ from your (?:hand|graveyard)/i.test(plain(m[1], name))) continue;
    const effect = m[2].replace(LIMITS, '').trim();
    if (!effect) continue;
    const pay = loy ? { mana: '', choose: [], other: /X/.test(m[1]) ? [`${m[1]} loyalty`] : [], ...(+m[1] && { counters: { n: -m[1], kind: 'loyalty' } }) } : readCost(m[1], name);
    const mana = !loy && /^add\b/i.test(effect), first = pay.choose.map(c => `${c[0].toUpperCase()}${c.slice(1)}.`);
    out.push({ cost: m[1], effect, line, mana, pay, ...((loy || AS_SORCERY.test(line)) && { sorcery: true }),
      resolves: [...first, ...(mana ? [] : [effect])].join(' ') });
  }
  return out;
}
const NONE = Object.freeze([]), cache = new Map();
/** The activated abilities of a permanent's text, in order: [{ cost, effect, line, mana, sorcery, pay, resolves }]. `mana`: it only makes
 *  mana, so it never uses the stack. `pay`: readCost's. `resolves`: what it does on the stack, the costs a player chooses for first. */
export function readActivated(text, type = '', name = '') {
  if (!text || !text.includes(':') || (/\b(?:Instant|Sorcery)\b/.test(type) && !/\b(?:Creature|Artifact|Enchantment|Land|Planeswalker)\b/.test(type))) return NONE;
  const key = `${name}\0${type}\0${text}`;
  let r = cache.get(key);
  if (!r) { r = parse(text, type, name); cache.set(key, r = r.length ? r : NONE); }
  return r;
}

/** Whether the menu offers it: not mana that tapping the card already stands for. */
export const worthOffering = a => !a.mana || !!(a.pay.life || a.pay.self || a.pay.counters || a.pay.choose.length);
/** A cost, short: "2G, tap, sacrifice this token". */
export const costText = cost => (/^[+-]?(?:\d+|X)$/.test(cost) ? cost.replace('-', '−') : cost.replace(/\{T\}/g, 'tap').replace(/\{Q\}/g, 'untap').replace(/\}\{(?=[^}]*\/)/g, '} {').replace(/\{([^}]+)\}/g, '$1')
  .replace(/, ([A-Z])(?=[a-z])/g, (m, x) => ', ' + x.toLowerCase()));

const has = { plus: c => c.counters || 0, minus: c => -(c.counters || 0), generic: c => c.marks || 0 };
/** Why card `c` can't pay, in words, or null. `loyalty`: what a planeswalker has now. */
export function cantPay(c, pay, loyalty = 0) {
  if (pay.tap && c.tapped) return `${c.name} is already tapped.`;
  if (pay.untap && !c.tapped) return `${c.name} isn't tapped.`;
  const k = pay.counters;
  if (k?.n > 0 && (k.kind === 'loyalty' ? loyalty : has[k.kind](c)) < k.n) return `${c.name} doesn't have enough ${k.kind === 'loyalty' ? 'loyalty' : 'counters'}.`;
  return null;
}
/** What paying does, as ordinary actions. Leaving the battlefield comes last: what it had is gone then. */
export function payment(c, pay) {
  const ids = [c.id], out = [], k = pay.counters;
  if (pay.tap || pay.untap) out.push({ t: 'TAP', ids, v: !!pay.tap });
  if (pay.life) out.push(c.owner ? { t: 'LIFE', d: -pay.life, seat: c.owner } : { t: 'DAMAGE_HORDE', n: pay.life });
  if (k) out.push({ t: 'COUNTER', ids, d: k.kind === 'minus' ? k.n : -k.n, ...(['loyalty', 'generic'].includes(k.kind) && { kind: k.kind }) });
  if (pay.self) out.push({ t: 'MOVE', ids, to: { sacrifice: 'graveyard', exile: 'exile', hand: 'hand' }[pay.self], ...(pay.self === 'sacrifice' && { sac: true }) });
  return out;
}
