// Which cards (and players) words mean: "each other Zombie you control", "all creatures with power 4 or greater".
import { seatOf, survivorsTurn } from '../game.js';
import { parseSubject, singular } from '../cardtext.js';
import { face, kwOn, isFaceDown, power, reaches } from '../rules.js';
import { plural } from './words.js';

/* ---------- groups of permanents: { other, who, filter, not, types, kw, pt, attacking } ---------- */
const BANNED = /\b(named|with|without|that(?!'s|\s+(?:is|are)\b)|which|power|toughness|mana|value|colou?red?|attacking|blocking|tapped|untapped|chosen|target|cards?|graveyards?|spells?|modified|enchanted|equipped|equal|least|most|more|less|dealt|attacked|blocked)\b/;
const KINDS = { permanent: 'permanent', permanents: 'permanent', artifact: 'artifact', artifacts: 'artifact', enchantment: 'enchantment', enchantments: 'enchantment', land: 'land', lands: 'land' };
export function parseGroup(h) {
  h = h.toLowerCase().trim().replace(/^every /, 'each ').replace(/\byou do(?: not|n't) control\b|\byou don't control\b/, 'your opponents control')
    .replace(/\b(?:each opponent|that player|(?:the )?defending player) controls\b/, 'your opponents control').replace(/\bnon-(token|land)\b/g, 'non$1');
  const g = {};
  h = h.replace(/ (?:target opponent|an opponent) controls\b/, ' your opponents control')
    .replace(/ with (flying|defender|trample|infect|deathtouch)(?= |$)/, (m, k) => { g.kw = k; return ''; })
    .replace(/ with (power|toughness) (\d+) or (less|greater)(?= |$)/, (m, what, n, op) => { g.pt = { what: what[0], op, n: +n }; return ''; })
    .replace(/^((?:(?:each|all) )?(?:other )?)attacking /, (m, a) => { g.attacking = true; return a; });
  const ex = h.match(/,? except for (.+)$/);
  if (ex) { g.not = ex[1].split(/,? and |, /).map(w => w.trim().replace(/uses$/, 'us')).map(singular).filter(Boolean); h = h.slice(0, ex.index); }
  for (let m; (m = h.match(/\bnon-?([a-z]+)\s?/)); h = h.replace(m[0], m[1] === 'token' || m[1] === 'land' ? `non${m[1]} ` : ' ')) {
    if (m[1] === 'token' || m[1] === 'land') break;
    (g.not ||= []).push(singular(m[1]));
  }
  if (/\bnonland\b/.test(h)) { g.types = 'nonland'; h = h.replace(/\bnonland\s+/, ''); }
  // "artifact or creature", "artifacts, creatures and enchantments": any of those types. Not with a limit on one of them.
  const mix = h.match(/^((?:each|all) (?:other )?)((?:(?:artifact|creature|enchantment|land|planeswalker)s?(?:,? (?:or|and) |, ))+(?:artifact|creature|enchantment|land|planeswalker)s?)((?: you| your opponents) control)?$/);
  if (mix) { if (g.kw || g.pt || g.types) return null; g.types = mix[2].split(/,? (?:or|and) |, /).map(singular); h = `${mix[1]}creatures${mix[3] || ''}`; }
  else if (/,| (?:or|and) /.test(h) && /\b(?:artifact|enchantment|land|planeswalker)s?\b/.test(h)) return null;
  const noun = !mix && h.match(/\b(permanents?|artifacts?|enchantments?|lands?)\b/);
  if (noun && !/\bcreatures?\b/.test(h)) { g.types = g.types || KINDS[noun[1]]; h = h.replace(noun[1], 'creatures'); }
  else if (g.types && !mix) return null;                      // "nonland creatures" is a different thing
  if (BANNED.test(h) || h.split(' ').length > 9) return null;
  const sub = parseSubject(h);
  if (!sub) return null;
  return { other: sub.other, who: sub.who, filter: sub.filter, ...g };
}
export const isCreature = (db, c) => { const t = face(db, c).type; return t ? /\bCreature\b/.test(t) : !!c.creature; };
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
    if (g.attacking && !c.attacking) continue;
    if (g.kw && !kwOn(s, db, c, g.kw)) continue;
    if (g.pt && !(g.pt.op === 'less' ? power(s, db, c)[g.pt.what] <= g.pt.n : power(s, db, c)[g.pt.what] >= g.pt.n)) continue;
    const f = face(db, c), type = f.type || '';
    const types = g.types || 'creature';
    if (Array.isArray(types) ? !types.some(k => (k === 'creature' ? isCreature(db, c) : new RegExp(`\\b${k}\\b`, 'i').test(type))) : types === 'creature' ? !isCreature(db, c) : types === 'nonland' ? /\bLand\b/.test(type) : types === 'permanent' ? false : !new RegExp(`\\b${types}\\b`, 'i').test(type)) continue;
    if (g.filter && !reaches(db, { id: -1, owner: '' }, c, f, { who: 'all', filter: g.filter })) continue;
    const subs = (type.split('—')[1] || '').toLowerCase().split(/\s+/);
    if (g.not?.some(w => subs.includes(w) || subs.includes(singular(w)))) continue;
    out.push(id);
  }
  return out;
}

const live = (s, ids) => ids.filter(id => s.cards[id]);
export const onBoard = (s, ids) => live(s, ids).filter(id => [s.zones, ...Object.values(s.seats || {}).map(x => x.zones)].some(z => z.battlefield.includes(id)));
// The cards a step's target means now.
export function targets(s, db, item, on) {
  if (on === 'self') return onBoard(s, item.srcs || []);
  if (on === 'of') return onBoard(s, item.of?.length ? item.of : item.srcs || []);
  if (Array.isArray(on)) return live(s, on);
  return select(s, db, item, on);
}
export const kindWord = g => (Array.isArray(g.types) ? 'permanent' : KIND_WORDS[g.types || 'creature']);
const KIND_WORDS = { creature: 'creature', permanent: 'permanent', nonland: 'nonland permanent', artifact: 'artifact', enchantment: 'enchantment', land: 'land' };
export function describe(s, item, on, ids) {
  if (on === 'self') return item.name;
  if (Array.isArray(on)) return ids.length === 1 ? s.cards[ids[0]].name : ids.length ? plural(ids.length, 'card') : 'the chosen card';
  if (on === 'of') return ids.length === 1 && s.cards[ids[0]] ? s.cards[ids[0]].name : plural(ids.length, 'creature');
  return plural(ids.length, kindWord(on));
}
// "That player": whose turn it is ("at the beginning of each player's upkeep, that player…"), else the other side.
// An end step's line is added as the turn passes, so the turn it was about is the one before.
export function thatPlayer(s, item) {
  if (!['upkeep', 'combat', 'end'].includes(item.when)) return 'opp';
  const survivors = survivorsTurn(s) !== (item.when === 'end');
  return survivors === !!item.owner ? 'you' : 'opp';
}

export const sideName = (s, side) => (side ? seatOf(s, side)?.name || 'Survivor' : 'Horde');
