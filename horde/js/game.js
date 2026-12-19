// Pure game state + reducer. Every change is a serializable action, so the
// same reducer can later run on a server and be broadcast to all players.
import { rollWords, totalOf } from './dice.js';
import { STACK_MAX, advance, endOfTurn, migrateStack, pass, push, reorder, settle, takes, topOf } from './stack.js';

export const PILES = ['library', 'graveyard', 'exile'];
// Keyword abilities players can switch per side (SIDE_KW: Auto, Active or Inactive) and per card (KW). The last change wins.
export const KW_TOGGLES = ['flying', 'reach', 'menace', 'trample', 'first strike', 'double strike', 'deathtouch', 'lifelink', 'indestructible', 'infect', 'wither',
  'vigilance', 'haste', 'defender'];
/** Whether a switchable ability means anything for a card of this owner. Both sides attack and block, so all do, but the Horde's
 * Lifelink needs a Horde life total (`s`: the game). */
export const kwForSide = (kw, owner, s) => !!owner || kw !== 'lifelink' || s?.hordeLife != null;
/** The creatures blocking attacker `c`, in order: `blockedBy` first, then `blockedAlso` (absent in old states). */
export const blockersOf = c => [c.blockedBy, ...(c.blockedAlso || [])].filter(x => x != null);
/** A bonus as written on a card: "+1/+1", "-2/+0". */
export const signedPT = (p, t) => `${p < 0 ? '-' : '+'}${Math.abs(p)}/${t < 0 ? '-' : '+'}${Math.abs(t)}`;
export const kwName = kw => kw[0].toUpperCase() + kw.slice(1);
// Each Survivor ("seat") has their own zones. Their cards carry `owner: seatId`.
export const SEAT_ZONES = ['library', 'hand', 'battlefield', 'graveyard', 'exile', 'command', 'stack'];
const seatZones = () => Object.fromEntries(SEAT_ZONES.map(z => [z, []]));
/** The zones object a card lives in: its owner's, or the Horde's. */
const own = (o, k) => !!o && Object.hasOwn(o, k);
export const seatOf = (s, id) => (own(s.seats, id) ? s.seats[id] : null);
export const homeOf = (s, c) => (c.owner ? seatOf(s, c.owner)?.zones : s.zones);

/* Drop areas: named piles of cards on a board (the Horde's, or a Survivor's), any number per board.
   Area n is the zone 'area:<n>' in that board's zones; s.areas[n] = { name, side: seat id | null (the Horde) }.
   Ids come from s.nextArea. Cards in an area are controlled by its board (c.owner) and keep their owner
   (c.orig), as cards taken from another side do; any card in an area can be played from it. */
export const AREA_NAME_MAX = 24;
export const isArea = z => typeof z === 'string' && /^area:\d+$/.test(z);
export const areaKey = n => 'area:' + n;
export const areaOf = (s, z) => (isArea(z) && own(s.areas, z.slice(5)) ? s.areas[z.slice(5)] : null);
/** The zones of a board: a seat's, or the Horde's (side null). */
export const boardZones = (s, side) => (side ? seatOf(s, side)?.zones : s.zones);
/** The areas on a board, oldest first: [{ id, name, side, key }]. */
export function areasOf(s, side) {
  return Object.entries(s.areas || {}).filter(([, a]) => (a.side || null) === (side || null))
    .map(([id, a]) => ({ ...a, id: +id, key: areaKey(id) })).sort((a, b) => a.id - b.id);
}
/** A new area's name: "Exile 1", "Exile 2"… for cards exiled or off a library's top, else "Area 1"…
 * (the lowest number not taken on that board). */
export function defaultAreaName(s, side, from) {
  const base = ['exile', 'library'].includes(from) ? 'Exile' : 'Area';
  const taken = new Set(areasOf(s, side).map(a => a.name));
  let n = 1;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}
/** A typed area name, tidied: one line, trimmed, at most AREA_NAME_MAX characters ('' if nothing's left). */
export const cleanAreaName = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, AREA_NAME_MAX).trim();

/* Saved games and rooms outlive code changes: bring an old state up to date (mutates it). */
function migrate(s) {
  s.seats ||= {};                      // games saved before Survivor decks existed
  s.sTurn ||= 1;
  s.areas ||= {};
  s.nextArea ||= 1;
  s.fired ||= null;                    // "triggers only once each turn": what did, this turn
  migrateStack(s);
  s.overkill ??= null;                 // damage past the Horde's last card (null: it isn't beaten by damage)
  for (const o of [s, ...Object.values(s.seats)]) {
    delete o.autoKw;                   // old "apply abilities from card text" switches: text always counts now
    if (o.allKw) {                     // old "every creature has it" switches: Active now
      const v = { ...o.sideKw };
      for (const kw in o.allKw) if (o.allKw[kw] === true && KW_TOGGLES.includes(kw)) v[kw] ??= true;
      if (Object.keys(v).length) o.sideKw = v;
      delete o.allKw;
    }
  }
  // The old "Exiled by you" row of each Survivor becomes an area of that name.
  for (const k in s.seats) {
    const zs = s.seats[k].zones;
    if (!zs || !('stolen' in zs)) continue;
    const ids = zs.stolen;
    delete zs.stolen;
    if (ids?.length) { const n = s.nextArea++; s.areas[n] = { name: 'Exiled by you', side: k }; zs[areaKey(n)] = ids; }
  }
  return s;
}
/** A state ready to draw: an old saved game or room brought up to date (a copy), or the same state. */
export function upgrade(s) {
  if (!s || (s.areas && s.stack && !Object.values(s.seats || {}).some(x => x.zones && 'stolen' in x.zones))) return s;
  return migrate(structuredClone(s));
}

const ZONE_LABEL = {
  library: 'the library', graveyard: 'the graveyard', exile: 'exile', hand: "the Horde's hand",
  battlefield: 'the battlefield', reveal: 'reveal', stack: 'the stack',
};

function mkCard(id, e, owner) {
  return {
    id, ref: e.ref, name: e.name, token: e.type === 'token', creature: !!e.creature, spell: !!e.spell, owner: owner || undefined,
    flashback: !!e.flashback, flashbackExile: e.flashbackExile !== false, cantAttack: !!e.cantAttack,
    tapped: false, counters: 0, attacking: false, blocked: false, enteredTurn: 0, castFromGy: false,
  };
}

export function initState({ deck, entries, opts }) {
  const s = {
    deck, opts,
    cards: {},
    zones: { library: [], reveal: [], stack: [], hand: [], battlefield: [], graveyard: [], exile: [] },
    life: opts.life, poison: 0, hordeLife: opts.hordeLife ? 20 : null,
    turn: 0, phase: 'setup', setupLeft: 3, anthem: 0, lastCast: [],
    revealSeen: 0,              // how many revealed cards the players have pressed Continue on
    seats: {}, sTurn: 1,        // sTurn counts Survivor turns (setup ones included), for summoning sickness
    areas: {}, nextArea: 1,     // drop areas (see areasOf)
    overkill: null,             // see hordeHp
    fired: null, stack: [], pending: [], delayed: [], nextStack: 1,      // abilities and spells waiting to resolve (stack.js)
    log: [], nextId: 1, startSize: entries.length,
  };
  if (opts.haste) s.sideKw = { haste: true };        // the Horde's Haste starts Active (the Abilities tab changes it)
  for (const e of entries) { const id = s.nextId++; s.cards[id] = mkCard(id, e); s.zones.library.push(id); }
  log(s, `Game started: ${deck.name} Horde (${entries.length} cards), Survivors at ${s.life} life.`);
  return s;
}

export function zoneOf(s, id) {
  const c = s.cards[id];
  const zs = c ? homeOf(s, c) : s.zones;
  for (const z in zs || {}) if (zs[z].includes(id)) return z;
  return null;
}
function allZones(s) {
  const out = [s.zones];
  for (const k in s.seats || {}) out.push(s.seats[k].zones);
  return out;
}
function detach(s, id) {
  for (const zs of allZones(s)) for (const z in zs) {
    const i = zs[z].indexOf(id);
    if (i >= 0) { zs[z].splice(i, 1); return z; }
  }
  return null;
}
const seatName = (s, seat) => seatOf(s, seat)?.name || 'A Survivor';
// A reordering is only applied if it is exactly the same set of cards (it may be stale).
const samePerm = (a, b) => Array.isArray(a) && a.length === b.length && [...a].sort((x, y) => x - y).join() === [...b].sort((x, y) => x - y).join();
function seatDraw(s, seat, n) {
  const zs = s.seats[seat].zones;
  const ids = zs.library.splice(0, n);
  zs.hand.push(...ids);
  return ids.length;
}
// A draw that counts ("whenever you draw your second card each turn"): not an opening hand. `drew` and `gained` (times life
// was gained) are this turn's, on each seat and on `s` for the Horde; turnOver clears them.
function turnDraw(s, seat, n) {
  const k = seatDraw(s, seat, n);
  if (k) s.seats[seat].drew = (s.seats[seat].drew || 0) + k;
  return k;
}
export const SURVIVOR_STEPS = ['main1', 'combat', 'main2', 'end'];      // 'end': waiting for someone to discard down to their hand limit
/** Whether it's a Survivors' turn: the three setup turns are full turns too, attacks included. */
export const survivorsTurn = s => s.phase === 'survivors' || s.phase === 'setup';
// Combat is over, or left: nothing attacks or blocks any more, on either side. (A mark to attack doesn't tap; the attack does.)
function clearCombat(s) {
  for (const zs of allZones(s)) for (const id of zs.battlefield) {
    const c = s.cards[id];
    c.attacking = false; c.blocked = false; c.blockedBy = null; c.blocking = null;
    delete c.blockedAlso; delete c.atkTapped; delete c.blockSet;
  }
}
/** Whether someone was put to block since the blocks were last confirmed (BLOCKERS). `blockSet`: confirmed, on a blocker and on an
 * attacker that is blocked (absent in old states). */
export const openBlocks = s => allZones(s).some(zs => zs.battlefield.some(id => { const c = s.cards[id]; return isBlock(c) && !c.blockSet; }));
const isBlock = c => !!c.blocking || !!(c.attacking && c.blocked);
// Attacker `c` is no longer blocked by anyone in particular: its blockers are free (it stays `blocked` as it was).
function freeBlockers(s, c) {
  for (const b of blockersOf(c)) if (s.cards[b] && s.cards[b].blocking === c.id) { s.cards[b].blocking = null; delete s.cards[b].blockSet; }
  c.blockedBy = null; delete c.blockedAlso; delete c.blockSet;
}
// Blocker `bid` stops blocking attacker `aid`; the others keep blocking (the next becomes `blockedBy`). Returns how many are left.
function dropBlocker(s, aid, bid) {
  const a = s.cards[aid];
  if (!a) return 0;
  const rest = blockersOf(a).filter(x => x !== bid);
  a.blockedBy = rest[0] ?? null;
  if (rest.length > 1) a.blockedAlso = rest.slice(1); else delete a.blockedAlso;
  return rest.length;
}
// A turn ends: "until end of turn" bonuses wear off, and what still waited on the stack has passed.
// `next`: the Horde's turn follows the Survivors' at once, so what their end step set off stays for it.
// Life from lifelink: [[card, damage it dealt]]. For a Survivor's creature the shared life, for the Horde's its own, if it has any.
function lifelink(s, gain) {
  const by = new Map();
  for (const [id, n] of gain || []) {
    const c = s.cards[id], seat = c?.owner && seatOf(s, c.owner);
    if (!c || !(n > 0) || (c.owner ? !seat : s.hordeLife == null)) continue;
    if (seat) s.life += n; else s.hordeLife += n;
    (seat || s).gained = ((seat || s).gained || 0) + 1;
    const who = seat ? seat.name : 'The Horde';
    by.set(who, (by.get(who) || 0) + n);
  }
  for (const [who, n] of by) log(s, `${who} ${who === 'You' ? 'gain' : 'gains'} ${n} life (lifelink).`);
}
// What a combat did to the creatures in it (END_COMBAT, SURVIVOR_ATTACK), worked out by the client that knows the cards.
function combatResults(s, a) {
  for (const [id, d] of a.counters || []) if (s.cards[id]) s.cards[id].counters += d;
  lifelink(s, a.gain);                                          // before anything that dies is gone
  const dead = (a.kill || []).filter(id => s.cards[id] && zoneOf(s, id) === 'battlefield');
  if (dead.length) log(s, `Dies in combat: ${names(s, dead)}.`);
  for (const id of dead) put(s, id, 'graveyard');
}
// Card `id` to the side of seat `side` (null: the Horde), keeping whose it is in `orig`.
function changeSides(s, id, side, to = 'battlefield') {
  const c = s.cards[id], was = zoneOf(s, id);
  if (c.orig === undefined) c.orig = c.owner || null;                      // null: the Horde owns it
  c.owner = side || undefined;
  if ((c.orig || null) === (c.owner || null)) c.orig = undefined;           // back with its owner
  if (was !== 'battlefield') { put(s, id, to); return; }
  detach(s, id);                                                            // a change of control
  if (c.blocking) dropBlocker(s, c.blocking, id);
  freeBlockers(s, c);
  c.attacking = false; c.blocked = false; c.blocking = null; c.lane = null; delete c.blockSet;
  homeOf(s, c).battlefield.push(id);
  arrive(s, c);
}
// Cards taken "until end of turn" go back to who had them (`c.back`; null: the Horde).
function giveBack(s) {
  const by = new Map();
  for (const id in s.cards) {
    const c = s.cards[id], to = c.back;
    if (to === undefined) continue;
    delete c.back;
    if (zoneOf(s, c.id) !== 'battlefield' || (to && !seatOf(s, to))) continue;
    changeSides(s, c.id, to);
    by.set(to, [...(by.get(to) || []), c.id]);
  }
  for (const [to, ids] of by) log(s, `${names(s, ids)} ${ids.length > 1 ? 'go' : 'goes'} back to ${to ? seatName(s, to) : 'the Horde'}.`);
}
function turnOver(s, next = false) {
  giveBack(s);
  for (const id in s.cards) { delete s.cards[id].eot; if (s.cards[id].anim === 'eot') calm(s.cards[id]); }
  for (const o of [s, ...Object.values(s.seats || {})]) { delete o.drew; delete o.gained; delete o.cycled; }
  endOfTurn(s, next);
}
// How far a +N/+N set by hand can go (a Survivor's bonus, the Horde's, until end of turn), either way.
export const MOD_MAX = 9999;
const addMod = (v, d) => Math.max(-MOD_MAX, Math.min(MOD_MAX, (v || 0) + (Number.isInteger(d) ? d : 0)));
// Start of a Survivor turn: everyone untaps and draws a card.
function survivorsUpkeep(s) {
  s.sTurn = (s.sTurn || 1) + 1;
  for (const k in s.seats || {}) {
    const zs = s.seats[k].zones;
    for (const id of zs.battlefield) { const c = s.cards[id]; c.tapped = false; c.attacking = false; c.blocking = null; }
    turnDraw(s, k, 1);
  }
  if (Object.keys(s.seats || {}).length) log(s, 'Survivors untap and draw a card.');
}
function log(s, msg) {
  s.log.push({ turn: s.turn, msg });
  if (s.log.length > 400) s.log.shift();
}
// A change to a total by hand (+/− or a typed value): one log line per run of changes in a row,
// so clicking − ten times reads "Survivors' life 20 → 10." rather than ten lines.
function logTotal(s, kind, label, was, now) {
  const last = s.log.at(-1);
  if (last?.total === kind && last.turn === s.turn) { was = last.from; s.log.pop(); }
  if (was === now) return;
  log(s, `${label} ${was} → ${now}.`);
  Object.assign(s.log.at(-1), { total: kind, from: was });
}
function names(s, ids) {
  const m = new Map();
  for (const id of ids) { const n = s.cards[id]?.name; if (n) m.set(n, (m.get(n) || 0) + 1); }
  return [...m].map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', ');
}

// A card came under its side's control now: the Horde's turn and the Survivors' turn, for summoning sickness and haste.
const arrive = (s, c) => { c.enteredTurn = s.turn; c.enteredS = s.sTurn; };

// Zones a card is played or cast from.
const PLAY_FROM = ['hand', 'command', 'reveal', 'stack'];
const playFrom = z => PLAY_FROM.includes(z) || isArea(z);
// Zones a token stays in (anywhere else it ceases to exist), and where a borrowed card stays borrowed.
const keepsToken = z => ['battlefield', 'reveal', 'stack'].includes(z) || isArea(z);
const staysBorrowed = z => z === 'battlefield' || z === 'stack' || isArea(z);

/** A Vehicle or Spacecraft stops being a creature (c.anim: it is one that isn't printed as one; 'eot': until end of turn). */
function calm(c) { if (c.anim) { c.creature = false; delete c.anim; c.attacking = false; c.blocking = null; } }
/** Move one card. Returns 'vanish' if a token ceased to exist. */
function put(s, id, to, pos) {
  const c = s.cards[id];
  if (!c) return 'vanish';                          // an Aura token already gone with the creature it was on
  const from = detach(s, id);
  if (from !== to) {
    c.loy = 0; c.marks = 0; c.lane = null; delete c.kw; delete c.boost; delete c.chosen; delete c.eot; delete c.level; calm(c);
    // A double-faced card is played or cast on the face its player turned up (a Pathway on its
    // back face is that land); anywhere else it goes back to its front face.
    if (!(playFrom(from) && ['battlefield', 'stack'].includes(to))) c.flipped = false;
  }
  if (to !== 'battlefield') {
    delete c.back;
    // Leaving the battlefield: it falls off what it was attached to, and what was attached to it
    // falls off too (Auras go to the graveyard with it, Equipment stays).
    if (from === 'battlefield' || c.attachedTo) {
      c.attachedTo = null;
      for (const k in s.cards) {
        const o = s.cards[k];
        if (o.attachedTo !== id) continue;
        o.attachedTo = null;
        if (o.aura) put(s, o.id, 'graveyard');
      }
    }
    if (c.blocking) dropBlocker(s, c.blocking, id);                                  // attacker stays blocked
    freeBlockers(s, c);
    if (c.copy) { Object.assign(c, c.copy, { flipped: false }); delete c.copy; }      // a copy is itself again, front side up
    c.tapped = false; c.counters = 0; c.attacking = false; c.blocked = false; c.blocking = null;
    delete c.atkTapped; delete c.blockSet;
  }
  if (c.token && !keepsToken(to) && !s.opts.tokensPersist) {
    delete s.cards[id];
    return 'vanish';
  }
  // A card under someone else's control goes back to its owner once it leaves the battlefield
  // (or an area): to the owner's graveyard, hand, library or exile.
  if (c.orig !== undefined && !staysBorrowed(to)) {
    c.owner = c.orig && seatOf(s, c.orig) ? c.orig : undefined;
    c.orig = undefined;
  }
  const zs = homeOf(s, c);
  if (!zs[to]) to = 'graveyard';                    // e.g. a Survivor card sent to the Horde's stack
  if (to === 'battlefield' && from !== 'battlefield') arrive(s, c);
  if (to === 'library') pos === 'bottom' ? zs.library.push(id) : zs.library.unshift(id);
  else zs[to].push(id);
  return from;
}

// Cards into an area (`n`), or a new area on board `side` (n null; `name` or a default one). The area's
// board takes control of them; they keep their owner. Returns the area's id, or null if nothing moved.
function toArea(s, ids0, n, side, name) {
  if (n != null) { if (!own(s.areas, n)) return null; side = s.areas[n].side || null; }
  const zs = boardZones(s, side);
  if (!zs) return null;
  const ids = [...new Set(ids0 || [])].filter(id => s.cards[id] && (n == null || zoneOf(s, id) !== areaKey(n)));
  if (!ids.length) return null;
  const from = zoneOf(s, ids[0]), label = names(s, ids);
  if (n == null) {
    n = s.nextArea++;
    s.areas[n] = { name: cleanAreaName(name) || defaultAreaName(s, side, from), side };
    zs[areaKey(n)] = [];
  }
  for (const id of ids) {
    const c = s.cards[id];
    if (c.orig === undefined) c.orig = c.owner || null;                      // null: the Horde owns it
    c.owner = side || undefined;
    if ((c.orig || null) === (c.owner || null)) c.orig = undefined;           // with its owner
    put(s, id, areaKey(n));
  }
  log(s, `${label} → ${s.areas[n].name} (${side ? `${seatName(s, side)}'s` : "the Horde's"} area).`);
  return n;
}

// Horde attackers tap, except those the client left out of `tap` (vigilance: the reducer has no
// card text). atkTapped remembers it, so taking one back out of the attack untaps it.
function attackTap(s, ids, tap) {
  for (const id of tap || []) {
    const c = s.cards[id];
    if (!c || c.owner || !ids.includes(id) || !c.attacking || c.tapped) continue;
    c.tapped = true; c.atkTapped = true;
  }
}

/** The Horde's life: the cards in its library; below zero by the damage that was left over when the last one went. */
export const hordeHp = s => s.zones.library.length || -(s.overkill || 0);
export function status(s) {
  if (s.life <= 0) return 'lose';
  if (s.overkill != null) return 'win';             // dealt its last damage, whatever is still on its battlefield
  // Normal Magic: 10 poison loses. The Phyrexian Horde replaces that with exiling cards.
  if (!s.deck.poison && s.poison >= 10) return 'lose';
  const z = s.zones;
  if (z.library.length || z.reveal.length || z.stack.length || z.hand.length || s.stack?.some(x => !x.owner)) return null;
  if (z.battlefield.some(id => { const c = s.cards[id]; return c.creature && !c.cantAttack; })) return null;
  return 'win';
}

// Other tokens made in the same event (`a.plus`, see replace.js): puts them on the battlefield `bf` and returns them in words.
function withThem(s, a, owner, bf) {
  const list = a.plus || [];
  for (const x of list) for (let i = 0; i < x.n; i++) { const id = s.nextId++; arrive(s, s.cards[id] = mkCard(id, { ref: x.ref, name: x.name, type: 'token', creature: x.creature }, owner)); bf.push(id); }
  return list.map((x, i) => `${i === list.length - 1 ? ' and' : ','} ${x.n}× ${x.name}`).join('');
}
// A spell leaves the stack: to its owner's graveyard, or to exile after a flashback. `how`: it was countered or skipped.
function spellDone(s, x, how) {
  const c = s.cards[x.card];
  if (!c) return;
  const fb = c.castFromGy && !how, to = fb && c.flashbackExile ? 'exile' : 'graveyard';
  put(s, c.id, to);
  c.castFromGy = false;
  log(s, how === 'countered' ? `${c.name} was countered.` : how ? `Skipped: ${c.name}.`
    : fb ? `${c.name} resolved (flashback) and ${to === 'exile' ? 'was exiled' : 'went back to the graveyard'}.` : `${c.name} resolved.`);
}

export function reduce(s0, a) {
  let s = migrate(structuredClone(s0));
  const z = s.zones;
  switch (a.t) {
    case 'MOVE': {
      const ids = [...new Set(a.ids || [])].filter(id => s.cards[id]);
      if (!ids.length || isArea(a.to) || a.to === 'stolen') break;      // into an area: AREA
      // A Survivor's hand and library are hidden: don't name cards moving only between them.
      const c0 = s.cards[ids[0]];
      const hiddenMove = c0.owner && ['hand', 'library'].includes(zoneOf(s, ids[0])) && ['hand', 'library'].includes(a.to);
      const label = hiddenMove ? `${ids.length} card${ids.length > 1 ? 's' : ''}` : names(s, ids);
      // `cycle`: discarded to cycle it. How many each player cycled this turn is kept, as for cards drawn.
      const cycled = a.cycle && a.to === 'graveyard' && ids.every(id => zoneOf(s, id) === 'hand');
      if (cycled) for (const id of ids) { const o = seatOf(s, s.cards[id].owner) || s; o.cycled = (o.cycled || 0) + 1; }
      let gone = 0;
      for (const id of ids) if (put(s, id, a.to, a.pos) === 'vanish') gone++;
      const owner = s.cards[ids[0]]?.owner;
      let where = a.to === 'library' ? `the ${a.pos === 'bottom' ? 'bottom' : 'top'} of the library` : ZONE_LABEL[a.to];
      if (!where) where = a.to;
      if (owner) where = a.to === 'library' ? `the ${a.pos === 'bottom' ? 'bottom' : 'top'} of ${seatName(s, owner)}'s library`
        : ['battlefield', 'stack'].includes(a.to) ? ZONE_LABEL[a.to] : `${seatName(s, owner)}'s ${a.to === 'command' ? 'command zone' : a.to}`;
      // `sac`: sacrificed, which other cards may care about (a plain move to the graveyard isn't).
      if (cycled) log(s, `${owner ? seatName(s, owner) : 'The Horde'} cycles ${label}.`);
      else if (a.sac && a.to === 'graveyard') log(s, `${label} ${ids.length > 1 ? 'are' : 'is'} sacrificed.`);
      else log(s, gone === ids.length && ids.length
        ? `${label} left the battlefield (token${gone > 1 ? 's' : ''} cease to exist).`
        : `${label} → ${where}.`);
      break;
    }
    case 'REVEAL': {
      const id = z.library.shift();
      if (id) { z.reveal.push(id); delete s.cards[id].castFromHand; }
      break;
    }
    // Players pressed Continue on the revealed card number `n` (counting from 1). Sent as a number,
    // not "next", so two players pressing at once acknowledge the same card.
    case 'REVEAL_OK': {
      s.revealSeen = Math.min(z.reveal.length, Math.max(s.revealSeen || 0, a.n || 0));
      break;
    }
    case 'DRAW': {
      const ids = z.library.splice(0, a.n || 1);
      z.hand.push(...ids);
      if (ids.length) s.drew = (s.drew || 0) + ids.length;
      if (ids.length) log(s, `Horde draws ${names(s, ids)}.`);
      break;
    }
    case 'GATHER_CASTS': {
      const fromHand = [...z.hand];
      const fromGy = z.graveyard.filter(id => s.cards[id].flashback);
      for (const id of fromHand) { detach(s, id); s.cards[id].castFromHand = true; z.reveal.push(id); }
      for (const id of fromGy) { detach(s, id); s.cards[id].castFromGy = true; z.reveal.push(id); }
      if (fromHand.length) log(s, `Horde casts from hand: ${names(s, fromHand)}.`);
      if (fromGy.length) log(s, `Flashback: Horde casts from its graveyard: ${names(s, fromGy)}.`);
      break;
    }
    case 'CAST_REVEALED': {
      const ids = a.ids ? a.ids.filter(id => z.reveal.includes(id)) : [...z.reveal];
      for (const id of ids) {
        const c = s.cards[id];
        detach(s, id);
        if (c.spell) z.stack.push(id);
        else { z.battlefield.push(id); arrive(s, c); }
      }
      s.lastCast = [...(s.lastCast || []), ...ids];
      // Name flashback casts apart, so the log says which cards came back from the graveyard.
      const fb = ids.filter(id => s.cards[id].castFromGy), fresh = ids.filter(id => !s.cards[id].castFromGy);
      if (ids.length) log(s, `Horde casts ${[fresh.length && names(s, fresh), fb.length && `${names(s, fb)} (flashback, from the graveyard)`].filter(Boolean).join(', ')}.`);
      break;
    }
    case 'START_HORDE_TURN': {
      if (s.phase !== 'horde-ready') break; // two players pressed it at once
      turnOver(s, true);
      s.turn++; s.phase = 'horde'; s.lastCast = [];
      for (const id of z.battlefield) s.cards[id].tapped = false;
      clearCombat(s);
      log(s, `— Horde turn ${s.turn} —`);
      break;
    }
    case 'PHASE': if (a.from && s.phase !== a.from) break; s.phase = a.phase; break;
    case 'STEP': {
      // The Survivors' turn: main 1, combat, main 2. `from` stops two players pressing at once from skipping a step.
      // Once they have attacked ('blocks', DECLARE_ATTACK) only the damage goes on.
      if (!survivorsTurn(s) || s.step === 'blocks' || !SURVIVOR_STEPS.includes(a.step) || (s.step || 'main1') !== a.from) break;
      if (a.from === 'combat' && a.step !== 'combat') clearCombat(s);
      s.step = a.step;
      break;
    }
    case 'BEGIN_COMBAT': {
      if (s.phase === 'combat') break;
      for (const id of a.ids) if (s.cards[id]) s.cards[id].attacking = true;
      attackTap(s, a.ids, a.tap);
      s.phase = 'combat';
      log(s, a.ids.length ? `Horde attacks with ${names(s, a.ids)}.` : 'Horde has no creatures able to attack.');
      break;
    }
    case 'ATTACK': {
      for (const id of a.ids || []) {
        const c = s.cards[id];
        if (!c) continue;
        freeBlockers(s, c);
        c.attacking = !!a.v; c.blocked = false;
        if (!a.v && c.atkTapped) { c.tapped = false; delete c.atkTapped; }       // taken back out: it untaps again
      }
      if (a.v) attackTap(s, a.ids || [], a.tap);
      if (a.v && survivorsTurn(s) && s.step !== 'blocks' && (a.ids || []).some(id => s.cards[id]?.owner)) s.step = 'combat';
      const joined = (a.ids || []).filter(id => s.cards[id] && !s.cards[id].owner);
      if (a.v && s.phase === 'combat' && joined.length) log(s, `${names(s, joined)} join${joined.length > 1 ? '' : 's'} the attack.`);
      break;
    }
    case 'BLOCK': {
      for (const id of a.ids) {
        const c = s.cards[id];
        if (!c || (c.owner && !(c.attacking && s.step === 'blocks'))) continue;       // a Survivor's: once they have attacked
        const set = c.blocked && c.blockSet, kept = blockersOf(c).filter(i => s.cards[i]?.blockSet);
        const was = blockersOf(c), asked = a.v && a.by != null ? [...new Set([a.by, ...(a.also || [])])] : [];
        // A tapped creature can't block (one that already blocks may tap later).
        const able = asked.filter(i => !s.cards[i]?.tapped || was.includes(i));
        if (asked.length && !able.length) continue;
        freeBlockers(s, c);                                                             // free the old blockers
        c.blocked = a.v;
        // `by` blocks, and `also` (more blockers, e.g. against Menace) with it.
        const bs = able.map(i => s.cards[i]).filter(b => b && b.id !== id && !b.owner !== !c.owner && zoneOf(s, b.id) === 'battlefield');
        if (set && a.v) c.blockSet = true;                                              // already confirmed: only the new ones are news
        for (const b of bs) {
          const old = b.blocking && b.blocking !== id ? s.cards[b.blocking] : null;
          if (old && !dropBlocker(s, old.id, b.id)) { old.blocked = false; delete old.blockSet; }
          b.blocking = id;
          if (kept.includes(b.id)) b.blockSet = true; else delete b.blockSet;
        }
        if (bs.length) {
          c.blockedBy = bs[0].id;
          if (bs.length > 1) c.blockedAlso = bs.slice(1).map(b => b.id);
          log(s, `${bs.map(b => `${b.name} (${b.owner ? seatName(s, b.owner) : 'Horde'})`).join(' and ')} block${bs.length > 1 ? '' : 's'} ${c.name}.`);
        }
      }
      break;
    }
    // The blocks are final, on either side's attack: what they set off triggers now. Blocks changed later are confirmed again.
    case 'BLOCKERS':
      for (const zs of allZones(s)) for (const id of zs.battlefield) if (isBlock(s.cards[id])) s.cards[id].blockSet = true;
      break;
    case 'END_COMBAT': {
      if (s.phase !== 'combat') break;
      // Results of blocks, worked out by the client that knows the cards' power and toughness:
      // counters: [[id, delta]] (infect / wither), kill: [ids] that die.
      combatResults(s, a);
      s.life -= Math.max(0, a.damage || 0);
      const pz = Math.max(0, a.poison || 0);
      if (pz) {
        s.poison += pz;
        log(s, `Survivors get ${pz} poison counter${pz > 1 ? 's' : ''} (total ${s.poison}).` +
          (s.deck.poison ? ` Each Survivor exiles the top ${pz} card${pz > 1 ? 's' : ''} of their library face down.` : ''));
      }
      clearCombat(s);
      turnOver(s);
      s.phase = 'survivors'; s.step = 'main1';
      log(s, `Survivors take ${a.damage} combat damage (life ${s.life}).`);
      survivorsUpkeep(s);
      break;
    }
    case 'END_SURVIVOR_TURN': {
      if (!survivorsTurn(s)) break;
      if (a.setupLeft !== undefined && a.setupLeft !== s.setupLeft) break; // a second press of the same button
      clearCombat(s);
      turnOver(s);
      if (s.phase === 'setup') {
        s.setupLeft--;
        log(s, `Survivors end setup turn ${3 - s.setupLeft}.`);
        if (s.setupLeft > 0) { s.step = 'main1'; survivorsUpkeep(s); break; }
      } else log(s, 'Survivors end their turn.');
      s.phase = 'horde-ready'; delete s.step;
      break;
    }
    // `seat`: whose effect it is (the life is shared, but "whenever you gain life" isn't). Without it: every Survivor.
    case 'LIFE': {
      const was = s.life; s.life += a.d;
      if (a.d > 0) for (const k in s.seats) if (a.seat === undefined || a.seat === k) s.seats[k].gained = (s.seats[k].gained || 0) + 1;
      logTotal(s, 'life', "Survivors' life", was, s.life);
      break;
    }
    case 'POISON': { const was = s.poison; s.poison = Math.max(0, s.poison + a.d); logTotal(s, 'poison', 'Poison', was, s.poison); break; }
    case 'HORDE_LIFE': {
      if (s.hordeLife === null) break;
      const was = s.hordeLife;
      s.hordeLife = Math.max(0, s.hordeLife + a.d);
      if (a.d > 0) s.gained = (s.gained || 0) + 1;
      logTotal(s, 'hordeLife', 'Horde life', was, s.hordeLife);
      break;
    }
    case 'MILL': {
      const ids = z.library.slice(0, a.n);
      const label = names(s, ids);
      for (const id of ids) put(s, id, 'graveyard');
      if (ids.length) log(s, `Horde mills ${ids.length}: ${label}.`);
      break;
    }
    // Cards off the top of a library, sent where the player chose, in one step (cascade, scry, "reveal until").
    case 'DIG': {
      const sd = a.seat ? seatOf(s, a.seat) : null;
      if (a.seat && !sd) break;
      const zs = sd ? sd.zones : z;
      const piles = a.piles;
      const flat = piles.flatMap(p => p.ids), total = flat.length;
      const seen = zs.library.slice(0, total);                      // stale or wrong ids change nothing
      if (new Set(flat).size !== total || seen.length !== total || !flat.every(id => seen.includes(id))) break;
      // The text first: moved cards may cease to exist. Hidden cards (a library, a Survivor's hand) are only counted.
      const hidden = p => !a.open && (p.to === 'library' || (sd && p.to === 'hand'));
      const where = p => p.to === 'library' ? `the ${p.pos} of ${sd ? `${sd.name}'s` : 'the'} library`
        : p.to === 'hand' && sd ? `${sd.name}'s hand` : ZONE_LABEL[p.to];
      const moves = piles.map(p => `${hidden(p) ? `${p.ids.length} card${p.ids.length > 1 ? 's' : ''}` : names(s, p.ids)} → ${where(p)}`);
      log(s, `${a.title || 'Library'} (${sd ? `${seatName(s, a.seat)}'s` : "the Horde's"} library): ${a.open ? `revealed ${names(s, seen)}. ` : ''}${moves.join('; ')}.`);
      // Cards for put() stay in the library until it takes them; library and hand are placed by hand (put() would
      // make a Horde token cease to exist).
      const handed = [];
      for (const p of piles) for (const id of p.ids) {
        if (p.to === 'library') continue;
        if (p.to === 'hand') handed.push(id); else put(s, id, p.to);
      }
      const ours = new Set(flat);
      const rest = zs.library.filter(id => !ours.has(id));
      zs.hand.push(...handed);
      const up = piles.filter(p => p.to === 'library' && p.pos === 'top').flatMap(p => p.ids);
      const down = piles.filter(p => p.to === 'library' && p.pos === 'bottom').flatMap(p => p.ids);
      zs.library = [...up, ...rest, ...down];
      break;
    }
    case 'DAMAGE_HORDE': {
      let n = a.n;
      if (s.hordeLife !== null && s.hordeLife > 0) {
        const absorbed = Math.min(s.hordeLife, n);
        s.hordeLife -= absorbed; n -= absorbed;
        log(s, `Horde takes ${absorbed} damage (life ${s.hordeLife}).`);
      }
      if (n > 0) {
        const ids = z.library.slice(0, n);
        const label = names(s, ids);
        for (const id of ids) put(s, id, 'graveyard');
        log(s, ids.length ? `Horde takes ${n} damage and mills ${ids.length}: ${label}.` : `Horde takes ${n} damage (library already empty).`);
        if (!z.library.length) {
          if (s.overkill == null) log(s, 'The Horde has no life left: the Survivors win.');
          s.overkill = (s.overkill || 0) + n - ids.length;
        }
      }
      break;
    }
    case 'TAP': for (const id of a.ids) if (s.cards[id]) { s.cards[id].tapped = a.v; delete s.cards[id].atkTapped; } break;
    case 'COUNTER': {
      // kind: '+1/+1' counters (default), 'loyalty' (planeswalkers) or 'generic' (any card).
      for (const id of a.ids) {
        const c = s.cards[id];
        if (!c) continue;
        if (a.kind === 'loyalty') c.loy = (c.loy || 0) + a.d;
        else if (a.kind === 'generic') c.marks = Math.max(0, (c.marks || 0) + a.d);
        else c.counters += a.d;
      }
      break;
    }
    case 'SBA': {
      // Creatures with 0 or less toughness die. The client works out which (it knows the cards, see rules.js settleBoard).
      const dead = [...new Set(a.ids || [])].filter(id => s.cards[id] && zoneOf(s, id) === 'battlefield');
      if (dead.length) log(s, `${names(s, dead)} ${dead.length > 1 ? 'die' : 'dies'} (0 toughness).`);
      for (const id of dead) put(s, id, 'graveyard');
      break;
    }
    case 'ORDER': {
      // Rearrange a battlefield: put `ids` just before (or after) the card `target`.
      const t = s.cards[a.target];
      if (!t) break;
      const zs = homeOf(s, t), zn = zoneOf(s, t.id);
      if (!zs || !zn) break;
      const ids = [...new Set(a.ids || [])].filter(id => id !== t.id && s.cards[id] && zs[zn].includes(id));
      if (!ids.length) break;
      const list = zs[zn].filter(id => !ids.includes(id));
      list.splice(list.indexOf(t.id) + (a.after ? 1 : 0), 0, ...ids);
      zs[zn] = list;
      break;
    }
    case 'TAKE': {
      // Cards change sides: gain (or give back) control of permanents, or exile cards "for" a
      // Survivor, who may play them. seat: the new controller (none = the Horde).
      const side = a.seat == null ? null : seatOf(s, a.seat) ? a.seat : undefined;
      // An old client's "exile it for me to play": into that Survivor's "Exiled by you" area.
      if (a.to === 'stolen' && side) {
        const old = areasOf(s, side).find(x => x.name === 'Exiled by you');
        toArea(s, a.ids, old ? old.id : null, side, 'Exiled by you');
        break;
      }
      if (side === undefined || a.to !== 'battlefield') break;
      const ids = [...new Set(a.ids || [])].filter(id => s.cards[id] && (s.cards[id].owner || null) !== side);
      if (!ids.length) break;
      const label = names(s, ids);
      for (const id of ids) {
        const c = s.cards[id], had = c.owner || null, kept = c.back;
        delete c.back;                                                            // a new controller, for good…
        changeSides(s, id, side, a.to);
        if (a.eot && zoneOf(s, id) === 'battlefield' && kept !== side) c.back = kept === undefined ? had : kept;      // …or until end of turn
      }
      const who = side ? seatName(s, side) : 'The Horde';
      log(s, `${who} gains control of ${label}${a.eot ? ' until end of turn' : ''}.`);
      break;
    }
    case 'AREA': {
      // Cards into area `area`, or into a new area on a board (seat: that Survivor's; none: the Horde's).
      const side = a.seat == null ? null : seatOf(s, a.seat) ? a.seat : undefined;
      if (a.area == null && side === undefined) break;
      toArea(s, a.ids, a.area ?? null, side, a.name);
      break;
    }
    case 'AREA_NAME': {
      const ar = own(s.areas, a.area) ? s.areas[a.area] : null, name = cleanAreaName(a.name);
      if (!ar || !name || name === ar.name) break;                              // nothing typed: it keeps its name
      log(s, `Area ${ar.name} renamed ${name}.`);
      ar.name = name;
      break;
    }
    case 'LANE': {
      // Which lane of a Survivor's board a card sits in (null: decided by its type).
      for (const id of a.ids || []) if (s.cards[id]) s.cards[id].lane = ['cre', 'oth', 'land'].includes(a.lane) ? a.lane : null;
      break;
    }
    case 'FLIP': {
      // Turn cards over: a double-faced card (`dfc`, the client knows from card data) shows its other
      // face; any other card turns face down, or back up.
      const ids = [...new Set(a.ids || [])].filter(id => s.cards[id]);
      for (const id of ids) s.cards[id].flipped = !s.cards[id].flipped;
      if (ids.length) log(s, `${names(s, ids)} ${a.dfc ? 'transformed' : s.cards[ids[0]].flipped ? 'turned face down' : 'turned face up'}.`);
      break;
    }
    case 'CMD_DEATH': {
      // How many times a commander has died (or left for the command zone).
      const c = s.cards[a.id];
      if (!c?.commander) break;
      c.deaths = Math.max(0, (c.deaths || 0) + a.d);
      log(s, `${c.name} has died ${c.deaths} time${c.deaths === 1 ? '' : 's'}.`);
      break;
    }
    case 'SEAT_KEEP': {
      // Keep the opening hand, putting `ids` (from the hand) on the bottom of the library.
      const seat = seatOf(s, a.seat);
      if (!seat) break;
      const ids = [...new Set(a.ids || [])].filter(id => seat.zones.hand.includes(id));
      for (const id of ids) put(s, id, 'library', 'bottom');
      log(s, `${seat.name} keeps ${seat.zones.hand.length}${ids.length ? ` (${ids.length} on the bottom)` : ''}.`);
      // Their first turn draws a card too, once the opening hand is settled. (Keeping during the Horde's turn: the next one does.)
      if (!seat.kept && survivorsTurn(s) && turnDraw(s, a.seat, 1)) log(s, `${seat.name} draws a card for the turn.`);
      seat.kept = true;
      break;
    }
    case 'CREATE': {
      const owner = a.owner && seatOf(s, a.owner) ? a.owner : undefined;
      const bf = owner ? s.seats[owner].zones.battlefield : z.battlefield;
      // "Tapped and attacking": only while that side attacks. They never attacked by tapping, so no atkTapped.
      const attacking = !!a.attacking && (owner ? survivorsTurn(s) && s.step === 'blocks' : s.phase === 'combat');
      for (let i = 0; i < a.n; i++) {
        const id = s.nextId++;
        const c = s.cards[id] = mkCard(id, { ref: a.ref, name: a.name, type: 'token', creature: a.creature }, owner);
        arrive(s, c);
        c.tapped = !!a.tapped; c.attacking = attacking;
        if (a.flipped) c.flipped = true;                                                             // its other face
        if (s.cards[a.host] && zoneOf(s, a.host) === 'battlefield') { c.attachedTo = a.host; c.aura = true; }       // a Role, made on a creature
        bf.push(id);
      }
      log(s, `Created ${a.n}× ${a.name}${withThem(s, a, owner, bf)} for ${owner ? seatName(s, owner) : 'the Horde'}${attacking ? ', attacking' : a.tapped ? ', tapped' : ''}${a.why ? ` (${a.why})` : ''}.`);
      break;
    }
    case 'CLONE': {
      // Tokens that are copies of a card (`dfc`: it's double-faced, so a copy shows the face up here too).
      const src = s.cards[a.id];
      if (!src || !(a.n >= 1)) break;
      const owner = a.owner && seatOf(s, a.owner) ? a.owner : undefined;
      const bf = owner ? s.seats[owner].zones.battlefield : z.battlefield;
      for (let i = 0; i < a.n; i++) {
        const id = s.nextId++;
        const c = s.cards[id] = mkCard(id, { ref: src.ref, name: src.name, type: 'token', creature: !!src.creature && !src.anim, cantAttack: src.cantAttack }, owner);
        if (a.dfc && src.flipped) c.flipped = true;
        arrive(s, c);
        bf.push(id);
      }
      log(s, `Cloned ${a.n}× ${src.name}${withThem(s, a, owner, bf)} for ${owner ? seatName(s, owner) : 'the Horde'}${a.why ? ` (${a.why})` : ''}.`);
      break;
    }
    case 'COPY': {
      // A permanent becomes a copy of another (`of`), or stops being one (`of` null). It keeps counters, tapped
      // state, control and attachments; its own identity waits in `copy` until it leaves the battlefield.
      const c = s.cards[a.id];
      if (!c || zoneOf(s, a.id) !== 'battlefield') break;
      if (a.of == null) {
        if (!c.copy) break;
        const was = c.name;
        calm(c); Object.assign(c, c.copy); delete c.copy;
        log(s, `${was} stops being a copy and is ${c.name} again.`);
        break;
      }
      const t = s.cards[a.of];
      if (!t || t.id === c.id || zoneOf(s, t.id) !== 'battlefield') break;
      calm(c);
      if (!c.copy) c.copy = { ref: c.ref, name: c.name, creature: !!c.creature, spell: !!c.spell, cantAttack: !!c.cantAttack, flipped: !!c.flipped };
      const was = c.name;
      Object.assign(c, { ref: t.ref, name: t.name, creature: !!t.creature && !t.anim, cantAttack: !!t.cantAttack, flipped: !!(a.dfc && t.flipped) });
      log(s, `${was} becomes a copy of ${t.name}.`);
      break;
    }

    /* ----- Survivor seats ----- */
    case 'SEAT': {
      if (typeof a.seat !== 'string') break;
      if (!own(s.seats, a.seat)) s.seats[a.seat] = { id: a.seat, name: a.name, deckName: null, zones: seatZones() };
      else s.seats[a.seat].name = a.name;
      break;
    }
    case 'SEAT_DECK': {
      // Replaces this seat's cards with a new deck. `order` is a shuffled list of indexes into
      // the main-deck entries (sent by the client so every copy shuffles the same way).
      if (typeof a.seat !== 'string') break;
      if (!own(s.seats, a.seat)) s.seats[a.seat] = { id: a.seat, name: a.name || 'Survivor', deckName: null, zones: seatZones() };
      const seat = s.seats[a.seat];
      if (a.name) seat.name = a.name;
      for (const zn of [...SEAT_ZONES, ...Object.keys(seat.zones).filter(isArea)]) {
        for (const id of [...seat.zones[zn] || []]) {                       // a copy: put() takes cards out of it
          const c = s.cards[id];
          if (c?.orig !== undefined) put(s, id, 'graveyard');                    // borrowed cards go home
          else delete s.cards[id];
        }
        seat.zones[zn] = [];
      }
      const main = [];
      for (const e of a.entries || []) {
        const id = s.nextId++;
        s.cards[id] = mkCard(id, e, a.seat);
        if (e.section === 'commander') s.cards[id].commander = true;
        if (e.section === 'commander') seat.zones.command.push(id); else main.push(id);
      }
      seat.zones.library = samePerm(a.order, main.map((_, i) => i)) ? a.order.map(i => main[i]) : main;
      seat.deckName = a.deckName || 'Deck';
      seat.topUp = false;                                                // a new deck: no "top card revealed" yet
      delete seat.mod;                                                    // a new deck starts at +0/+0
      seat.mull = 0; seat.kept = false; seat.freeMull = !!a.freeMull;   // opening hand: keep or mulligan
      const drew = seatDraw(s, a.seat, a.hand ?? 7);
      log(s, `${seat.name} brings ${seat.deckName} (${main.length} cards${seat.zones.command.length ? ', commander: ' + names(s, seat.zones.command) : ''}) and draws ${drew}.`);
      break;
    }
    case 'SEAT_DRAW': {
      if (!seatOf(s, a.seat)) break;
      const n = turnDraw(s, a.seat, a.n || 1);
      if (n) log(s, `${seatName(s, a.seat)} draws ${n} card${n > 1 ? 's' : ''}.`);
      break;
    }
    case 'SEAT_SHUFFLE': {
      const seat = seatOf(s, a.seat);
      if (!seat || !samePerm(a.order, seat.zones.library)) break;
      seat.zones.library = [...a.order];
      log(s, `${seat.name} shuffles their library.`);
      break;
    }
    case 'SEAT_TOP': {
      // "Play with the top card of your library revealed": the library pile shows its top card to everyone.
      const seat = seatOf(s, a.seat);
      if (!seat || typeof a.on !== 'boolean' || !!seat.topUp === a.on) break;
      seat.topUp = a.on;
      log(s, a.on ? `${seat.name} plays with the top card of their library revealed.` : `${seat.name} stops revealing the top card of their library.`);
      break;
    }
    case 'SEAT_MULLIGAN': {
      // Hand goes back, the library is shuffled (`order` = the whole library after that), draw `n`.
      const seat = seatOf(s, a.seat);
      if (!seat) break;
      const lib = [...seat.zones.library, ...seat.zones.hand];
      if (!samePerm(a.order, lib)) break;
      seat.zones.hand = [];
      seat.zones.library = [...a.order];
      seatDraw(s, a.seat, a.n ?? 7);
      seat.mull = (seat.mull || 0) + 1; seat.kept = false;
      log(s, `${seat.name} mulligans (${seat.mull}).`);
      break;
    }
    case 'UNTAP_ALL': {
      const seat = seatOf(s, a.seat);
      if (!seat) break;
      for (const id of seat.zones.battlefield) s.cards[id].tapped = false;
      log(s, `${seat.name} untaps everything.`);
      break;
    }
    case 'DECLARE_ATTACK': {
      // The Survivors' creatures attack the Horde: they tap (except vigilance, decided by the client), and the Horde may block.
      // SURVIVOR_ATTACK then deals the damage.
      const ids = (a.ids || []).filter(id => s.cards[id]?.owner && zoneOf(s, id) === 'battlefield');
      if (!survivorsTurn(s) || s.step === 'blocks' || !ids.length) break;
      clearCombat(s);
      for (const id of ids) { s.cards[id].attacking = true; if (a.tap?.includes(id)) s.cards[id].tapped = true; }
      s.step = 'blocks';
      log(s, `Survivors attack the Horde with ${names(s, ids)}.`);
      break;
    }
    case 'SURVIVOR_ATTACK': {
      // The damage of the Survivors' attack, which mills the Horde (or hits Horde life first), and the results of the Horde's
      // blocks (as in END_COMBAT). Not declared before (DECLARE_ATTACK): it is now, and nothing blocked.
      const declared = s.step === 'blocks' && survivorsTurn(s);
      const ids = (a.ids || []).filter(id => s.cards[id]?.owner && zoneOf(s, id) === 'battlefield');
      for (const id of a.tap || []) if (s.cards[id]?.owner) s.cards[id].tapped = true;
      if (ids.length && !declared) log(s, `Survivors attack the Horde with ${names(s, ids)} for ${a.damage}.`);
      else if (declared && !(a.damage > 0)) log(s, 'The attack deals no damage to the Horde.');
      combatResults(s, a);
      if (survivorsTurn(s)) { clearCombat(s); s.step = 'main2'; } else for (const id of ids) if (s.cards[id]) s.cards[id].attacking = false;
      return reduce(s, { t: 'DAMAGE_HORDE', n: Math.max(0, a.damage | 0) });
    }
    case 'GY_TO_LIBRARY': {
      // Cards picked at random by the client go from a graveyard into that library, which is then
      // shuffled: `order` is the whole library afterwards (so every copy shuffles the same way).
      const ids = [...new Set(a.ids || [])].filter(id => s.cards[id] && zoneOf(s, id) === 'graveyard');
      if (!ids.length) break;
      const zs = homeOf(s, s.cards[ids[0]]);
      if (ids.some(id => homeOf(s, s.cards[id]) !== zs)) break;
      const label = names(s, ids), owner = s.cards[ids[0]].owner;
      for (const id of ids) put(s, id, 'library', 'bottom');
      if (samePerm(a.order, zs.library)) zs.library = [...a.order];
      log(s, `${label} shuffled from ${owner ? seatName(s, owner) + "'s" : 'the Horde\'s'} graveyard into the library.`);
      break;
    }
    case 'ATTACH': {
      // An Aura or Equipment (`id`) attached to a permanent (`host`), or unattached (host: null).
      const c = s.cards[a.id];
      if (!c) break;
      if (a.host == null) {
        if (c.attachedTo) { c.attachedTo = null; log(s, `${c.name} is no longer attached.`); }
        break;
      }
      const h = s.cards[a.host];
      if (!h || h.id === c.id || zoneOf(s, c.id) !== 'battlefield' || zoneOf(s, h.id) !== 'battlefield') break;
      if (h.attachedTo) break;                                                                       // no chains
      for (const k in s.cards) if (s.cards[k].attachedTo === c.id) s.cards[k].attachedTo = null;
      c.attachedTo = h.id;
      c.aura = !!a.aura;
      log(s, `${c.name} attached to ${h.name}.`);
      break;
    }
    case 'SET_OPT': {
      if (a.k === 'triggers') {                            // whether a side's triggered abilities go on the stack by themselves
        const o = a.seat ? seatOf(s, a.seat) : s.opts;
        if (!o || (o.triggers !== false) === a.v) break;
        o.triggers = a.v;
        log(s, `${a.seat ? `${o.name}'s` : "The Horde's"} triggered abilities ${a.v ? 'go on the stack by themselves' : 'are done by hand'}.`);
        break;
      }
      if (a.k === 'replace') {                              // "twice that many tokens" and the like, by themselves (replace.js)
        s.opts.replace = a.v;
        log(s, a.v ? 'Cards that change what tokens are made apply by themselves.' : 'Cards that change what tokens are made are applied by hand.');
        break;
      }
      if (a.k === 'auto') {                                 // what needs no choice resolves by itself (ui/stack.js)
        s.opts.auto = a.v;
        log(s, a.v ? 'The stack resolves by itself when there is nothing to choose.' : 'The stack waits for a player each time.');
        break;
      }
      if (a.k !== 'tokensPersist') break;
      s.opts[a.k] = !!a.v;
      log(s, a.v ? 'Destroyed tokens now go to the graveyard.' : 'Destroyed tokens now cease to exist.');
      break;
    }
    case 'SHUFFLE': {
      // Only accept a reordering of the current library (it may have changed while the shuffle was in flight).
      if (!samePerm(a.order, z.library)) break;
      z.library = [...a.order]; log(s, 'Horde library shuffled.');
      break;
    }
    case 'KW': {
      // Switch a keyword on (true) or off (false) on cards, overriding their side and text, or unset it (null).
      if (!KW_TOGGLES.includes(a.kw)) break;
      const ids = [...new Set(a.ids || [])].filter(id => s.cards[id]);
      if (!ids.length) break;
      for (const id of ids) {
        const c = s.cards[id];
        if (typeof a.on === 'boolean') c.kw = { ...c.kw, [a.kw]: a.on };
        else if (c.kw) { delete c.kw[a.kw]; if (!Object.keys(c.kw).length) delete c.kw; }
      }
      log(s, `${names(s, ids)}: ${kwName(a.kw)} ${a.on === true ? 'on' : a.on === false ? 'off' : 'back to its side\'s setting'}.`);
      break;
    }
    case 'HAND_LIMIT': {
      // A Survivor's own setting: no maximum hand size (an emblem or a resolved spell the table can't see), or back to the cards' text.
      const seat = seatOf(s, a.seat);
      if (!seat || !!seat.noHandLimit === a.on) break;
      if (a.on) seat.noHandLimit = true; else delete seat.noHandLimit;
      log(s, `${seat.name} ${a.on ? 'has no maximum hand size' : 'has a maximum hand size again'}.`);
      break;
    }
    case 'SIDE_KW': {
      // A side's setting for one keyword (a seat, or the Horde without one): true (Active: every creature on
      // that side has it), false (Inactive: none has it) or null (Auto: each card follows its text). Stored as
      // sideKw: { vigilance: true, defender: false }; Auto is no entry. It's a standing rule, so creatures
      // entering later are covered too. The last change wins: card switches for it on that side's cards go.
      const seat = a.seat === undefined ? null : seatOf(s, a.seat);
      if (a.seat !== undefined && !seat) break;
      if (!KW_TOGGLES.includes(a.kw) || !(a.v === null || typeof a.v === 'boolean')) break;
      const o = seat || s, v = { ...o.sideKw };
      if (a.v === null) delete v[a.kw]; else v[a.kw] = a.v;
      if (Object.keys(v).length) o.sideKw = v; else delete o.sideKw;
      for (const id of seat ? seat.zones.battlefield : z.battlefield) {
        const c = s.cards[id];
        if (!c?.kw || typeof c.kw[a.kw] !== 'boolean') continue;
        delete c.kw[a.kw]; if (!Object.keys(c.kw).length) delete c.kw;
      }
      // Not "Name: …": in a room the log already puts the player's name in front of their own line.
      const who = seat ? `${seat.name}'s` : "The Horde's", what = kwName(a.kw);
      log(s, a.v === null ? `${who} ${what} follows card text again.` : `${who} creatures all ${a.v ? 'have' : 'lack'} ${what}.`);
      break;
    }
    case 'SEAT_MOD': {
      // A Survivor's standing +N/+N for all their creatures (seat.mod = { p, t }; no entry: +0/+0). Deltas, so
      // two players' clicks add up; the totals stay within ±MOD_MAX.
      const seat = seatOf(s, a.seat);
      if (!seat) break;
      const was = { p: seat.mod?.p || 0, t: seat.mod?.t || 0 }, now = { p: addMod(was.p, a.dp), t: addMod(was.t, a.dt) };
      if (now.p || now.t) seat.mod = now; else delete seat.mod;
      logTotal(s, 'mod:' + a.seat, `${seat.name}'s creature bonus`, signedPT(was.p, was.t), signedPT(now.p, now.t));
      break;
    }
    case 'BOOST': {
      // What a battlefield card gives besides (or instead of) what its text says: 'all' (+N/+N to all its side's
      // creatures), 'other' (to the others), 'none' (nothing), or null (back to its text). Cleared when it changes zone.
      if (![null, 'all', 'other', 'none'].includes(a.mode)) break;
      const ids = [...new Set(a.ids || [])].filter(id => s.cards[id]);
      if (!ids.length) break;
      for (const id of ids) { if (a.mode) s.cards[id].boost = a.mode; else delete s.cards[id].boost; }
      log(s, `${names(s, ids)}: ${a.mode === 'all' ? 'gives its bonus to all its side\'s creatures' : a.mode === 'other' ? 'gives its bonus to the other creatures on its side' : a.mode === 'none' ? 'gives no bonus' : 'gives the bonus its text says'}.`);
      break;
    }
    case 'CHOOSE': {
      // The creature type or color chosen for a card ("as this enters, choose a creature type"); null: none. Cleared when it changes zone.
      const ids = [...new Set(a.ids || [])].filter(id => s.cards[id] && zoneOf(s, id) === 'battlefield' && (s.cards[id].chosen || null) !== a.word);
      if (!ids.length) break;
      for (const id of ids) { if (a.word) s.cards[id].chosen = a.word; else delete s.cards[id].chosen; }
      log(s, `${names(s, ids)}: ${a.word ? `${a.word[0].toUpperCase()}${a.word.slice(1)} is chosen` : 'nothing is chosen'}.`);
      break;
    }
    case 'LEVEL': {
      // A Class's level (c.level; 1 when there is none).
      const ids = [...new Set(a.ids || [])].filter(id => s.cards[id] && zoneOf(s, id) === 'battlefield' && (s.cards[id].level || 1) !== a.n);
      if (!ids.length) break;
      for (const id of ids) { if (a.n > 1) s.cards[id].level = a.n; else delete s.cards[id].level; }
      log(s, `${names(s, ids)}: level ${a.n}.`);
      break;
    }
    case 'ANIMATE': {
      // A card that isn't printed as a creature becomes one: a crewed Vehicle (`eot`), a Spacecraft with enough counters. Or stops.
      const ids = [...new Set(a.ids || [])].filter(id => { const c = s.cards[id]; return c && zoneOf(s, id) === 'battlefield' && (a.v ? !c.creature || (c.anim === 'eot' && !a.eot) : c.anim); });
      if (!ids.length) break;
      for (const id of ids) { const c = s.cards[id]; if (a.v) { c.creature = true; c.anim = a.eot ? 'eot' : true; } else calm(c); }
      log(s, `${names(s, ids)} ${a.v ? 'becomes a creature' : 'stops being a creature'}${a.v && a.eot ? ' until end of turn' : ''}.`);
      break;
    }
    case 'PUMP': {
      // +N/+N and keywords until end of turn (c.eot), on top of what the card has had this turn.
      const ids = [...new Set(a.ids || [])].filter(id => s.cards[id] && zoneOf(s, id) === 'battlefield');
      const dp = a.dp || 0, dt = a.dt || 0, kw = a.kw || [];
      if (!ids.length || (!dp && !dt && !kw.length)) break;
      for (const id of ids) {
        const c = s.cards[id], was = c.eot;
        c.eot = { p: addMod(was?.p, dp), t: addMod(was?.t, dt), kw: [...new Set([...was?.kw || [], ...kw])].sort() };
        if (!c.eot.p && !c.eot.t && !c.eot.kw.length) delete c.eot;
      }
      log(s, `${names(s, ids)}: ${[(dp || dt) && signedPT(dp, dt), ...kw].filter(Boolean).join(', ')} until end of turn.`);
      break;
    }
    /* ----- the stack (stack.js) ----- */
    case 'STACK_PUSH': push(s, a.items || [], a.side); break;
    case 'STACK_STEP': {
      // One step of what is resolving, with everything it does, in one action: it happens once, and whole.
      if (!takes(s, a)) break;
      advance(s, a);
      const from = s.nextId;
      for (const x of a.acts || []) s = reduce(s, x);
      const on = (a.acts || []).flatMap(x => x.ids || []);
      const made = Object.keys(s.cards).map(Number).filter(id => id >= from), top = topOf(s);
      if (made.length && top?.id === a.id) top.made = [...top.made || [], ...made];
      // For a trigger its next steps make: whether this one did something, and to which cards.
      const roll = (a.acts || []).findLast(x => x.t === 'ROLL');
      if (roll && top?.id === a.id) top.roll = totalOf(roll);                 // "equal to the result"
      if (top?.id === a.id) { top.did = !!a.acts?.length; if (on.length) top.on = [...new Set(on)]; }
      return s;
    }
    case 'STACK_POP': {
      // Resolved: only the top one. Countered or skipped: any.
      const items = s.stack.filter(x => (a.ids || []).includes(x.id) && (a.how || x === topOf(s)));
      s.stack = s.stack.filter(x => !items.includes(x));
      if (items.length) for (const x of s.stack) delete x.passed;          // everyone may respond again to what is next
      for (const x of items) if (x.kind === 'spell') spellDone(s, x, a.how);
      const skipped = items.filter(x => x.kind !== 'spell');
      if (a.how && skipped.length) log(s, `${a.how === 'countered' ? 'Countered' : 'Skipped'}: ${[...new Set(skipped.map(x => x.name))].join(', ')}.`);
      break;
    }
    // Dice: the client rolled them. The last roll stays in the state, numbered, so every table shows it once (ui/dice.js).
    case 'ROLL': {
      s.roll = { n: (s.roll?.n || 0) + 1, die: a.die, rolls: [...a.rolls], ...(a.coin && { coin: true }), ...(a.seat && { seat: a.seat }) };
      const who = a.seat ? seatName(s, a.seat) : 'The Horde';
      log(s, `${who} ${rollWords(s.roll, who === 'You')}.`);
      break;
    }
    case 'STACK_PASS': pass(s, a); break;
    case 'STACK_ORDER': reorder(s, a.ids || []); break;
    // "At the beginning of the next end step, …": kept until then (triggers.js finds them, STACK_PUSH takes them off).
    case 'DELAY': for (const x of a.items || []) if (s.delayed.length < STACK_MAX) s.delayed.push({ ...x, id: s.nextStack++ });
      break;
    case 'ANTHEM': s.anthem = addMod(0, a.d !== undefined ? s.anthem + a.d : a.v); break;
    case 'NOTE': log(s, a.msg); break;
  }
  if (z.library.length && s.overkill != null) s.overkill = null;         // cards put back into its library: it lives on
  // Cards seen on the reveal can't outnumber the cards there (it empties when they're cast).
  if (s.revealSeen > z.reveal.length) s.revealSeen = z.reveal.length;
  // An area that lost its last card is gone.
  for (const n in s.areas) {
    const zs = boardZones(s, s.areas[n].side);
    if (zs?.[areaKey(n)]?.length) continue;
    delete s.areas[n];
    if (zs) delete zs[areaKey(n)];
  }
  settle(s);
  return s;
}

/** The deck a seat brought, rebuilt from the cards it owns (wherever they are now, whoever controls
 * them; not tokens), as SEAT_DECK entries in the order they were loaded. */
export function seatEntries(s, seat) {
  return Object.values(s.cards)
    .filter(c => !c.token && (c.orig !== undefined ? c.orig : c.owner) === seat)
    .sort((a, b) => a.id - b.id)
    .map(c => { const o = c.copy || c; return { ref: o.ref, name: o.name, type: 'card', creature: !!o.creature && !o.anim, spell: !!o.spell, section: c.commander ? 'commander' : 'main' }; });
}

/** A rematch: the seats of `old` sit down at the fresh game `s` (from initState), each with the deck it
 * had, reshuffled (`orders[seat]`: a shuffled list of main-deck indexes, as in SEAT_DECK) and a new hand. */
export function reseat(s, old, orders = {}) {
  for (const seat of Object.values(old.seats || {})) {
    if (!seat.deckName) { s = reduce(s, { t: 'SEAT', seat: seat.id, name: seat.name }); continue; }
    s = reduce(s, { t: 'SEAT_DECK', seat: seat.id, name: seat.name, deckName: seat.deckName, entries: seatEntries(old, seat.id),
      order: orders[seat.id], hand: 7, freeMull: !!seat.freeMull });
  }
  return s;
}

/** A Survivor creature that came under its owner's control this turn (no haste check here). */
export function survivorSick(s, c) { return !!c.creature && (c.enteredS ?? 0) >= (s.sTurn || 1); }
