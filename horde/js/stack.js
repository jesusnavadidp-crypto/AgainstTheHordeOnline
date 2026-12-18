// The stack (docs/STACK.md): triggered abilities and spells waiting to resolve, the last one put on first. Pure: the reducer
// (game.js) calls these on its own copy of the state, which they change. No card texts here: what an item does is worked out
// from its card by the browser (effects/line.js).
//   s.stack = [item, …]   the last one is the top
//   s.pending = [item, …] set off while the top one resolves: they go on once it has finished (603.3b, 608.2)
// An item: { id, kind: 'trigger' | 'spell', ref, name, flipped, owner (none: the Horde's), srcs, when, i, of, amt, part, text,
//   card (a spell's), b (put on together with), at, run (the step it is at), vals, picks, modes (what was chosen), made, passed }
import { seatOf, survivorsTurn } from './game.js';

export const STACK_MAX = 500;
export const topOf = s => s.stack?.at(-1) || null;
/** Whether it has started resolving. */
export const started = x => !!x && (x.at > 0 || x.run > 0);

/* ---------- putting things on ---------- */
// One action here can be several moments of the rules: a card is cast before it enters, attackers are declared before they deal
// damage, a turn ends before the next one begins. What triggered in the earlier ones has resolved by then, so it goes on last.
const STAGE = { cast: 0, combat: 1, attacks: 2, blocks: 2, blocked: 2, end: 4, upkeep: 5, main: 7 }, OTHER = 3, NEXT_TURN = 5;
const stage = x => (x.next ? 6 : STAGE[x.when] ?? OTHER);
// Triggers in the order they go on: the side whose turn it is first, then the other; a player's own so that what happened first
// resolves first (the player can change that: reorder). `side`: whose turn it was before the turn passed.
function inOrder(s, items, side) {
  const now = survivorsTurn(s), was = side ? side === 'survivors' : now, seats = Object.keys(s.seats || {});
  const other = x => (!!x.owner === (stage(x) >= NEXT_TURN ? now : was) ? 0 : 1);
  return items.map((x, k) => [x, k]).sort(([x, j], [y, k]) => stage(y) - stage(x) || other(x) - other(y) || seats.indexOf(x.owner) - seats.indexOf(y.owner) || k - j).map(([x]) => x);
}
function place(s, items) {
  if (!items.length) return;
  for (const x of s.stack) delete x.passed;              // something new: everyone may respond again to what is under it
  const b = s.nextStack;
  for (const x of items) if (s.stack.length < STACK_MAX) s.stack.push({ kind: 'trigger', ...x, id: s.nextStack++, b, at: 0 });
}
/** Triggers that happened, in the order they did (STACK_PUSH). */
export function push(s, items, side) {
  const list = [];
  for (let { from, ...x } of items) {
    if (from !== undefined) s.delayed = s.delayed.filter(d => d.id !== from);         // a delayed one, now happening
    if (x.when !== 'activated' && (x.owner ? seatOf(s, x.owner)?.triggers : s.opts?.triggers) === false) continue;       // that side does its own by hand (one a player activated was asked for)
    if (x.cap) {                                        // "only once each turn": not if that card already did, this turn
      if (s.fired?.turn !== x.cap) s.fired = { turn: x.cap, keys: [] };
      const key = [x.srcs[0], x.when, x.i, x.part ?? '-'].join('|');
      if (s.fired.keys.includes(key)) continue;
      s.fired.keys = [...s.fired.keys, key].slice(-1000);
    }
    list.push(x);
  }
  if (started(topOf(s))) s.pending = [...s.pending, ...list].slice(0, STACK_MAX); else place(s, inOrder(s, list, side));
}
const spellItem = c => ({ kind: 'spell', card: c.id, ref: c.ref, name: c.name, ...(c.flipped && { flipped: true }), ...(c.owner && { owner: c.owner }), when: 'spell', i: 0, srcs: [c.id] });
/** After every action: a spell is on the stack exactly while its card is in a stack zone, and what waited for the top one to
 *  finish goes on. Cards revealed or cast together resolve in that order. */
export function settle(s) {
  const cards = [s.zones, ...Object.values(s.seats || {}).map(x => x.zones)].flatMap(z => z.stack || []);
  const there = new Set(cards), has = new Set([...s.stack, ...s.pending].map(x => x.card));
  const gone = x => x.kind === 'spell' && !there.has(x.card);
  if (s.stack.some(gone)) s.stack = s.stack.filter(x => !gone(x));
  if (s.pending.some(gone)) s.pending = s.pending.filter(x => !gone(x));
  for (const x of s.stack) if (x.kind === 'spell' && !s.cards[x.card].flipped === !!x.flipped) { if (x.flipped) delete x.flipped; else x.flipped = true; }
  const fresh = cards.filter(id => !has.has(id)).reverse().map(id => spellItem(s.cards[id]));
  if (started(topOf(s))) { s.pending.push(...fresh); return; }
  const late = s.pending;
  s.pending = [];
  place(s, [...late.filter(x => x.kind === 'spell'), ...fresh]);
  place(s, inOrder(s, late.filter(x => x.kind !== 'spell')));
}

/* ---------- resolving ---------- */
/** STACK_STEP: the top one does its step `a.at` (time `a.run` of a step done several times), if it is at that step. Returns
 *  whether it was: the caller then applies `a.acts`. */
export function takes(s, a) {
  const x = topOf(s);
  return !!x && x.id === a.id && x.at === a.at && (x.run || 0) === (a.run || 0);
}
export function advance(s, a) {
  const x = topOf(s);
  for (const k of ['vals', 'picks']) if (a[k]) x[k] = { ...x[k], ...a[k] };
  if (a.modes) x.modes = [...a.modes];
  if (a.who !== undefined) x.who = a.who;
  delete x.passed;
  if (a.more) x.run = (x.run || 0) + 1; else { x.at++; delete x.run; }
}
/** STACK_PASS: this player lets the top one resolve; `all`: and the rest of this turn's. */
export function pass(s, { id, seat, all }) {
  const x = topOf(s), me = seatOf(s, seat);
  if (!me || x?.id !== id) return;
  x.passed = [...new Set([...x.passed || [], seat])];
  if (all) me.passing = true;
}
/** STACK_ORDER: `ids`, from the bottom up, take each other's places. Only a side's own, put on together and not started. */
export function reorder(s, ids) {
  const items = ids.map(id => s.stack.find(x => x.id === id)), [x0] = items;
  if (!x0 || items.some(x => !x || x.b !== x0.b || (x.owner || '') !== (x0.owner || '') || x.kind !== x0.kind || started(x)) || new Set(ids).size !== ids.length) return;
  const places = items.map(x => s.stack.indexOf(x)).sort((a, b) => a - b);
  places.forEach((p, k) => { s.stack[p] = items[k]; });
}
/** A turn ends: what still waits has passed. `next`: the Horde's turn follows at once, so what the end step set off stays. */
export function endOfTurn(s, next) {
  s.stack = s.stack.filter(x => x.kind === 'spell' || (next && x.when === 'end'));
  s.pending = [];
  for (const k in s.seats || {}) delete s.seats[k].passing;
}

/* ---------- old saved games and rooms ---------- */
/** A state from before the stack: its To do list (`todo`, a line for several triggers) and the Horde's spells. */
export function migrateStack(s) {
  for (const k in s.seats) if (s.seats[k].zones) s.seats[k].zones.stack ||= [];
  if (s.stack) return;
  const lines = s.todo || [];
  s.stack = []; s.pending = []; s.delayed ||= []; s.nextStack = s.nextTodo || 1;
  delete s.todo; delete s.nextTodo;
  settle(s);                                              // the spells, then the triggers above them
  place(s, lines.flatMap(({ id, one, cap, srcs, of, amt, ...x }) => srcs.map((src, k) => ({ ...x, srcs: [src],
    ...(of && { of: of.length === srcs.length ? [of[k]] : of }), ...(amt && { amt: Math.ceil((amt - k) / srcs.length) || 1 }) }))).reverse());
}
