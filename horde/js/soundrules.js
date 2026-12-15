// Which sounds a change of game state makes, and the sound preferences. Pure, no DOM and no audio, so
// test/soundrules.test.js can run it in Node; ui/sound.js plays what this names.
import { status } from './game.js';

export const MAX_SOUNDS = 3;      // per change: a busy action stays one short phrase, not a burst
export const MASS = 5;            // this many cards at once make the "big" variant of a sound
// Most important first: when a change makes more than MAX_SOUNDS, the later ones are dropped.
export const PRIORITY = ['win', 'lose', 'hitBig', 'hit', 'poison', 'heal', 'turn', 'reveal', 'dieMass', 'die', 'mill', 'exile',
  'enterMass', 'tokenMass', 'enter', 'token', 'shuffle', 'draw', 'counter', 'tap'];

const ZONES = ['battlefield', 'hand', 'graveyard', 'exile', 'library'];
const SHUFFLES = ['SHUFFLE', 'SEAT_SHUFFLE', 'GY_TO_LIBRARY'];

// Where every card is (the Horde's zones and each seat's), and only the zones that make a sound.
function whereIs(s) {
  const at = new Map();
  const add = zs => { for (const z of ZONES) for (const id of zs?.[z] || []) at.set(id, z); };
  add(s.zones);
  for (const k in s.seats || {}) add(s.seats[k].zones);
  for (const zs of [s.zones, ...Object.values(s.seats || {}).map(x => x.zones)]) for (const id of zs?.stack || []) at.set(id, 'stack');
  return at;
}
const sideOf = s => s.phase === 'survivors' || s.phase === 'setup' ? 'S' : 'H';
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));

/**
 * The sounds for a state change, most important first, no duplicates, at most MAX_SOUNDS.
 * `animated`: this action's combat hits were already heard one by one as they landed (fx.js), so its life,
 * poison and mill results stay quiet. With reduced motion nothing animates, so they make the one hit sound.
 * Callers never ask for undo, loading a save, joining or a resync: those aren't changes anyone made.
 */
export function soundsFor(prev, next, action, { animated = false } = {}) {
  if (!prev || !next || prev === next) return [];
  const out = new Set();
  const was = whereIs(prev), now = whereIs(next);
  const quiet = animated && (action?.t === 'END_COMBAT' || action?.t === 'SURVIVOR_ATTACK');

  const entered = [], drawn = [], milled = [], died = [], exiled = [];
  for (const [id, z] of now) {
    const p = was.get(id);
    if (p === z) continue;
    if (z === 'battlefield') entered.push(id);
    else if (!prev.cards[id]) continue;                         // a new card that didn't start on the battlefield
    else if (z === 'hand') drawn.push(id);
    else if (z === 'graveyard') { if (p !== 'stack') (p === 'library' ? milled : died).push(id); }      // a spell that is done didn't die
    else if (z === 'exile') exiled.push(id);
  }
  for (const [id, p] of was) if (p === 'battlefield' && !now.has(id) && !next.cards[id]) died.push(id);   // a token ceased to exist
  if (entered.length) {
    const tokens = entered.every(id => (next.cards[id] || {}).token);
    out.add(entered.length >= MASS ? (tokens ? 'tokenMass' : 'enterMass') : tokens ? 'token' : 'enter');
  }
  if (died.length) out.add(died.length >= MASS ? 'dieMass' : 'die');
  if (milled.length && !quiet) out.add('mill');
  if (exiled.length) out.add('exile');
  if (drawn.length && !entered.length) out.add('draw');

  // The Horde shows a card, big, before it is cast.
  if ((next.zones.reveal || []).some(id => !(prev.zones.reveal || []).includes(id))) out.add('reveal');

  // Light tick for cards that turned sideways (not for untapping: the turn sound covers that).
  if (next.zones.battlefield.concat(...Object.values(next.seats || {}).map(x => x.zones.battlefield || []))
    .some(id => next.cards[id]?.tapped && prev.cards[id] && !prev.cards[id].tapped)) out.add('tap');

  // Counters on cards that were already there.
  const counted = c => (c.counters || 0) + (c.loy || 0) + (c.marks || 0);
  for (const id in next.cards) if (prev.cards[id] && counted(next.cards[id]) !== counted(prev.cards[id])) { out.add('counter'); break; }

  if ([action, ...action?.acts || []].some(a => SHUFFLES.includes(a?.t)) || (!action && ZONES.some(z => {
    const a = prev.zones[z], b = next.zones[z];
    return a.length > 1 && sameSet(a, b) && a.some((x, i) => x !== b[i]);
  }))) out.add('shuffle');

  if (!quiet) {
    const dl = next.life - prev.life, dh = (next.hordeLife ?? 0) - (prev.hordeLife ?? 0);
    const big = Math.max(5, (next.opts?.life || 20) * 0.25);
    if (dl < 0) out.add(-dl >= big ? 'hitBig' : 'hit');
    if (dl > 0) out.add('heal');
    if (prev.hordeLife != null && next.hordeLife != null) { if (dh < 0) out.add(-dh >= big ? 'hitBig' : 'hit'); if (dh > 0) out.add('heal'); }
    if (next.poison > prev.poison) out.add('poison');
  } else if (action.gain?.length) out.add('heal');          // lifelink: no hit that landed has sounded it

  if (next.turn !== prev.turn || next.sTurn !== prev.sTurn || sideOf(next) !== sideOf(prev)) out.add('turn');

  const r0 = safeStatus(prev), r1 = safeStatus(next);
  if (r1 !== r0 && (r1 === 'win' || r1 === 'lose')) out.add(r1);

  return PRIORITY.filter(n => out.has(n)).slice(0, MAX_SOUNDS);
}
function safeStatus(s) { try { return status(s); } catch { return null; } }

/** A saved sound preference (JSON text or an object, anything at all) as { muted, volume 0..1 }. */
export function normalizeSound(raw, fallback = { muted: false, volume: 0.5 }) {
  let o = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch { o = null; } }
  if (!o || typeof o !== 'object') o = {};
  const v = typeof o.volume === 'number' ? o.volume : parseFloat(o.volume);
  return {
    muted: typeof o.muted === 'boolean' ? o.muted : fallback.muted,
    volume: Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback.volume,
  };
}
