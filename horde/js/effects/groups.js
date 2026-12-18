// Which cards (and players) words mean: "each other Zombie you control", "all creatures with power 4 or greater".
import { seatOf, survivorsTurn } from '../game.js';
import { parseSubject, singular } from '../cardtext.js';
import { face, kwOn, isFaceDown, power, reaches } from '../rules.js';
import { COLOR_OF, plural } from './words.js';

/* ---------- groups of permanents: { other, who, filter, not, types, kw, pt, attacking } ---------- */
const BANNED = /\b(named|with|without|that(?!'s|\s+(?:is|are)\b)|which|power|toughness|mana|value|colou?red?|attacking|blocking|tapped|untapped|chosen|target|cards?|graveyards?|spells?|modified|enchanted|equipped|equal|least|most|more|less|dealt|attacked|blocked|among|colors?|types?|names?|times?|turns?|cast|died|life|attached|paid|spent)\b/;
const KINDS = { permanent: 'permanent', permanents: 'permanent', artifact: 'artifact', artifacts: 'artifact', enchantment: 'enchantment', enchantments: 'enchantment', land: 'land', lands: 'land' };
// Subtypes that aren't creature types: "Treasures you control", "a Mountain or a Forest" are any permanents with that type.
const NOT_CREATURE = new RegExp(`\\b(?:${('plains|islands?|swamps?|mountains?|forests?|gates?|deserts?|caves?|towns?|lairs?|treasures?|clues?|foods?|blood|gold|maps?|junk|powerstones?|shards?|incubators?|lander|landers|'
  + 'equipments?|vehicles?|fortifications?|auras?|sagas?|shrines?|curses?|runes?|roles?|classes|class|rooms?|cases?|backgrounds?|cartouches?')})\\b`);
// "nonblue", "nonartifact", "nonlegendary", "non-Zombie": whether the card is what the word says.
const isA = (f, type, subs, w) => (COLOR_OF[w] ? !!f.colors?.includes(COLOR_OF[w]) : w === 'colorless' ? f.colors?.length === 0 : subs.includes(w) || subs.includes(singular(w)) || type.split('—')[0].toLowerCase().split(/\s+/).includes(w));
const ALL_TOKENS = /^(?:(?:each|all) )?(?:other )?tokens?(?: (?:you|your opponents) control)?$/;
export function parseGroup(h) {
  h = h.toLowerCase().trim().replace(/^every /, 'each ').replace(/\byou do(?: not|n't) control\b|\byou don't control\b/, 'your opponents control')
    .replace(/\b(?:each opponent|that player|(?:the )?defending player) controls\b/, 'your opponents control').replace(/\benchanted player controls\b/, 'your opponents control').replace(/ and\/or /g, ' and ').replace(/\bnon-(token|land)\b/g, 'non$1').replace(/\b(or|and) an? /g, '$1 ');
  const g = {};
  h = h.replace(/ (?:target opponent|an opponent) controls\b/, ' your opponents control')
    .replace(/ with (flying|defender|trample|infect|deathtouch)(?= |$)/, (m, k) => { g.kw = k; return ''; })
    .replace(/ with (power|toughness) (\d+) or (less|greater)(?= |$)/, (m, what, n, op) => { g.pt = { what: what[0], op, n: +n }; return ''; })
    .replace(/ with (?:a|one or more) \+1\/\+1 counters? on (?:it|them)(?= |$)/, () => { g.plus = true; return ''; })
    .replace(/^((?:(?:each|all) )?(?:other )?)attacking (?!or\b)/, (m, a) => { g.attacking = true; return a; })
    .replace(/^((?:(?:each|all) )?(?:other )?)(un)?tapped (?!or\b)/, (m, a, un) => { g.tapped = !un; return a; })
    .replace(/\bcommander creature\b/, 'commander');
  const ex = h.match(/,? except for (.+)$/);
  if (ex) { g.not = ex[1].split(/,? and |, /).map(w => w.trim().replace(/uses$/, 'us')).map(singular).filter(Boolean); h = h.slice(0, ex.index); }
  for (let m; (m = h.match(/\bnon-?([a-z]+),?\s?/)); h = h.replace(m[0], m[1] === 'token' || m[1] === 'land' ? `non${m[1]} ` : ' ')) {
    if (m[1] === 'token' || m[1] === 'land') break;
    (g.not ||= []).push(singular(m[1]));
  }
  if (/\bcommanders?\b/.test(h) && !g.types) g.types = 'permanent';          // (whatever it is now)
  if (/\bnonland\b/.test(h)) { g.types = 'nonland'; h = h.replace(/\bnonland\s+/, ''); }
  // "artifact or creature", "artifacts, creatures and enchantments": any of those types. Not with a limit on one of them.
  const mix = h.match(/^((?:each|all) (?:other )?)((?:(?:artifact|creature|enchantment|land|planeswalker)s?(?:,? (?:or|and) |, ))+(?:artifact|creature|enchantment|land|planeswalker)s?)((?: you| your opponents) control)?$/);
  if (mix) { if (g.kw || g.pt || g.types) return null; g.types = mix[2].split(/,? (?:or|and) |, /).map(singular); h = `${mix[1]}creatures${mix[3] || ''}`; }
  else if (/,| (?:or|and) /.test(h) && /\b(?:artifact|enchantment|land|planeswalker)s?\b/.test(h)) return null;
  const noun = !mix && h.match(/\b(permanents?|artifacts?|enchantments?|lands?)\b/);
  if (noun && !/\bcreatures?\b/.test(h)) { g.types = g.types || KINDS[noun[1]]; h = h.replace(noun[1], 'creatures'); }
  else if (g.types && !mix && !/\bcommanders?\b/.test(h)) return null;                      // "nonland creatures" is a different thing
  if (!g.types && (ALL_TOKENS.test(h) || (NOT_CREATURE.test(h) && !/\bcreatures?\b/.test(h)))) g.types = 'permanent';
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
    if (g.plus && !(c.counters > 0)) continue;
    if (g.tapped !== undefined && !!c.tapped !== g.tapped) continue;
    if (g.kw && !kwOn(s, db, c, g.kw)) continue;
    if (g.pt && !(g.pt.op === 'less' ? power(s, db, c)[g.pt.what] <= g.pt.n : power(s, db, c)[g.pt.what] >= g.pt.n)) continue;
    const f = face(db, c), type = f.type || '';
    const types = g.types || 'creature';
    if (Array.isArray(types) ? !types.some(k => (k === 'creature' ? isCreature(db, c) : new RegExp(`\\b${k}\\b`, 'i').test(type))) : types === 'creature' ? !isCreature(db, c) : types === 'nonland' ? /\bLand\b/.test(type) : types === 'permanent' ? false : !new RegExp(`\\b${types}\\b`, 'i').test(type)) continue;
    if (g.filter && !reaches(db, { id: -1, owner: '' }, c, f, { who: 'all', filter: g.filter })) continue;
    const subs = (type.split('—')[1] || '').toLowerCase().split(/\s+/);
    if (g.not?.some(w => isA(f, type, subs, w))) continue;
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

/** Whom "target player" can be ({ aim: 'any' }) or "target opponent" ('opp'), from the item's side: '' is the Horde, else a seat. */
export function aimAt(s, item, aim) {
  const seats = Object.keys(s.seats || {});
  return aim === 'opp' ? (item.owner ? [''] : seats) : seats.length ? ['', ...seats] : [];
}
/** Whom it is aimed at: who the player chose, else the only opponent there is; undefined while several could be. */
export function aimed(s, item, aim) {
  const can = aimAt(s, item, aim), foes = aimAt(s, item, 'opp');
  return can.includes(item.who) ? item.who : foes.length === 1 && can.includes(foes[0]) ? foes[0] : undefined;
}
/** A step's `who` with that in it: 'you', 'opp' (the Horde, or the Survivors while nobody is chosen) or { seat }. */
export function whoIs(s, item, step) {
  if (step.who === 'that') return thatPlayer(s, item);
  const at = step.aim ? aimed(s, item, step.aim) : undefined;
  return at === undefined ? step.who : at === (item.owner || '') ? 'you' : at ? { seat: at } : 'opp';
}
export const sideName = (s, side) => (side ? seatOf(s, side)?.name || 'Survivor' : 'Horde');
