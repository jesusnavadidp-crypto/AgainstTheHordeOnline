// Replacement effects: "if one or more tokens would be created…, … instead". They change the event itself before it happens, so
// they never use the stack (614.1), and each applies once to an event (614.5). Pure. Only tokens, for now.
import { sidesOf } from './rules.js';
import { face, isFaceDown } from './rules.js';
import { readEffects } from './effects/read.js';
import { pickToken } from './effects/tokens.js';

// "If one or more tokens would be created under your control, those tokens plus that many Squirrels are created instead" (and
// "twice that many"; "If you would create one or more Treasure tokens, instead create those tokens plus an additional Treasure
// token"). `add`: 'same' (more of those
// tokens, `mult` times as many in all) or 'plus' (others). `kind`: only tokens of this type ("creature", "treasure").
export function moreTokens(line) {
  const one = line.match(/^If you would create an? ([a-z]+) token, instead create an? \1 token and an? (.+?) token\.?$/i);       // Bilbo
  if (one) return [{ who: 'you', kind: one[1].toLowerCase(), add: 'plus', effect: `create that many ${one[2]} tokens.` }];
  const each = line.match(/^If you would create an? (\w+), (\w+), or (\w+) token, instead create one of each\.?$/i);             // Academy Manufactor
  if (each) return each.slice(1).map((k, i, all) => ({ who: 'you', kind: k.toLowerCase(), add: 'plus',
    effect: `create ${all.filter(x => x !== k).map(x => `that many ${x} tokens`).join(' and ')}.` }));
  const m = line.match(/^If (?:an effect would create one or more( [a-z]+)? tokens|(?:one or more|a)( [a-z]+)? tokens? would be created|you would create one or more( [a-z]+)? tokens)( under your control)?, (.+?)\.?$/i);
  if (!m) return null;
  const kind = (m[1] || m[2] || m[3] || '').trim().toLowerCase();
  const r = { who: m[4] || /^If you/i.test(line) ? 'you' : 'all', ...(kind && { kind }) };
  const x = m[5].match(/\b(twice|three times) that many of those tokens\b/i);
  if (x) return [{ ...r, add: 'same', mult: /^twice/i.test(x[1]) ? 2 : 3 }];
  const p = m[5].match(/\bthose tokens plus (that many|an additional|an?) (.+? tokens?(?: with [a-z ]+?)?)(?: (?:is|are) created)?(?: instead)?$/i);
  return p && [{ ...r, add: 'plus', effect: `create ${/^that/i.test(p[1]) ? 'that many' : 'a'} ${p[2]}.` }];
}

const cache = new Map();
function rulesOf(db, c) {
  const text = !db[c.ref] || isFaceDown(db, c) ? '' : face(db, c).text || '';
  if (!/\binstead\b/i.test(text)) return [];
  if (!cache.has(text)) cache.set(text, text.replace(/\s*\([^)]*\)/g, '').split('\n').filter(l => !/\bmay\b/i.test(l)).flatMap(l => moreTokens(l.trim()) || []));
  return cache.get(text);
}
const isKind = (d, name, kind) => new RegExp(`\\b${kind}\\b`, 'i').test(d.type || name);
export const makesTokens = a => (a.t === 'CREATE' || a.t === 'CLONE') && !a.why;
/**
 * The CREATE or CLONE `a` as the cards on the table change it: more of them (`n`), others with them (`plus`) and the cards that did it
 * (`why`). { a, missing: [{ ref: the card's, step }] }: tokens whose card data isn't loaded, left out. `found`: token refs by name.
 */
export function replaceTokens(s, db, a, found = {}) {
  if (!makesTokens(a) || !(a.n > 0) || s.opts?.replace === false) return { a, missing: [] };
  const src = a.t === 'CLONE' ? s.cards[a.id] : { ref: a.ref, name: a.name, flipped: a.flipped };
  if (!src) return { a, missing: [] };
  const side = a.owner || '', d = face(db, src), missing = [], why = [];
  const rules = sidesOf(s).flatMap(zs => zs.battlefield).map(id => s.cards[id]).filter(Boolean).flatMap(c => rulesOf(db, c).map(r => ({ ...r, c })))
    .filter(r => (r.who === 'all' || (r.c.owner || '') === side) && (!r.kind || isKind(d, src.name, r.kind)));
  // What multiplies counts for every token, the added ones too: the order the player would choose.
  let n = a.n;
  for (const r of rules) if (r.add === 'same') { n *= r.mult; why.push(r.c.name); }
  const many = n, plus = [];
  for (const r of rules) if (r.add === 'plus') for (const step of readEffects(r.effect, r.c.name).steps) {
    const ref = found[step.name] || pickToken(s, db, { ref: r.c.ref, srcs: [r.c.id] }, step), t = ref && db[ref], k = typeof step.n === 'number' ? step.n : many;
    if (!t) { missing.push({ ref: r.c.ref, step }); continue; }
    why.push(r.c.name);
    const same = plus.find(x => x.ref === ref);
    if (a.t === 'CREATE' && ref === a.ref && !a.tapped && !a.attacking && a.host == null) n += k;
    else if (same) same.n += k; else plus.push({ ref, name: t.name, n: k, creature: /\bCreature\b/.test(t.type || '') });
  }
  if (!why.length) return { a, missing };
  const cap = a.t === 'CLONE' ? 100 : 500;
  return { a: { ...a, n: Math.min(cap, n), ...(plus.length && { plus: plus.map(x => ({ ...x, n: Math.min(500, x.n) })) }), why: [...new Set(why)].join(', ').slice(0, 300) }, missing };
}
