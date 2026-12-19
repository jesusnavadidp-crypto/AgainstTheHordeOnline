// "That ability triggers an additional time" (Delney, Panharmonicon, Isshin…): reading which triggers a card does that to. Pure.
// Used where triggers are collected (triggers.js `newTriggers`). Two kinds: by whose ability it is (`of`), or by what set it off (`cause`).
import { parseWho } from './cardtext.js';

const clean = t => t.replace(/\s*\([^)]*\)/g, '').replace(/[’‘]/g, "'");
// What happened, at the end of "<cards> entering the battlefield" → the triggers it is about (their `when`).
const CAUSES = [
  [/^(.+) entering or leaving the battlefield$/, ['enters', 'dies']],
  [/^(.+) entering(?: the battlefield)?$/, ['enters']],
  [/^(.+) dying$/, ['dies']],
  [/^(.+) attacking$/, ['attacks']],
  [/^(.+) dealing combat damage to a player$/, ['hits']],
  [/^(.+) being dealt damage$/, ['damaged']],
  [/^you casting(?: or copying)? (.+) spell$/, ['cast'], 'spell'],
  [/^(?:a player|you) drawing a card$/, ['draw']],
  [/^you gaining life$/, ['gain']],
];
/** "a creature you control with power 2 or less", "a land or Bird you control": [group], any of which will do (cardtext.js parseWho;
 *  `creature`: only creatures), or null when it can't be read. */
function groupsOf(h, name) {
  h = h.replace(/ of the chosen (?:creature )?type$/, ' @chosen');
  if (h === 'equipped creature' || h === 'enchanted creature') return [{ attached: true, who: 'all', other: false, filter: null }];
  if (h === '~' || h === name.toLowerCase()) return [{ self: true, who: 'all', other: false, filter: null }];
  const [, what, mine, tail] = h.match(/^(.+?)( you control)?( with .+| @chosen)?$/), out = [];
  for (const alt of what.split(/ or /)) {
    const m = alt.match(/^(?:(another)|an?) (.+)$/) || [null, null, alt];
    // ("each": a group; parseWho takes one kind at a time.)
    const b = parseWho(`each ${m[1] ? 'other ' : ''}${m[2]}${mine || ''}${tail || ''}`);
    if (!b) return null;
    out.push({ ...b, ...(/\bcreature$/.test(m[2]) && { creature: true }) });
  }
  return out;
}
const cache = new Map();
function parse(text, name) {
  const out = [];
  for (const line of clean(text).split('\n')) {
    const m = line.replace(/^(?:[^—"]{1,40} — )/, '').match(/^(?:As long as ([^,]+), )?if (.+?) triggers?(?: while ([^,]+))?, (?:that ability|it) triggers an additional time\.?$/i);
    if (!m) continue;
    const cond = (m[1] || m[3])?.toLowerCase(), what = m[2].toLowerCase(), c = what.match(/^(.+) causes a triggered ability of a permanent you control to$/);
    if (c) {
      for (const [re, whens, spell] of CAUSES) {
        const x = c[1].match(re);
        if (!x) continue;
        const types = spell && x[1].replace(/^an? /, '').split(/ or /), by = x[1] && !spell ? groupsOf(x[1], name) : undefined;
        if (by !== null) out.push({ whens, ...(by && { by }), ...(types && { types }), ...(cond && { cond }) });
        break;
      }
      continue;
    }
    const of = what.match(/^(?:a triggered|an) ability of (.+)$/), by = of && groupsOf(of[1], name);
    if (by) out.push({ of: by, ...(cond && { cond }) });
  }
  return out;
}
/** What a card's text makes trigger again: [{ of: groups } | { whens, by: groups, types }], each with its `cond` ("as long as…"). */
export function readAgain(text, name = '') {
  if (!text || !/an additional time/i.test(text)) return [];
  const key = `${name}\0${text}`;
  if (!cache.has(key)) cache.set(key, parse(text, name));
  return cache.get(key);
}
