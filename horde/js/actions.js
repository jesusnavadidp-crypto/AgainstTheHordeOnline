// Every action the game understands, and the checks a room server runs on each one before
// it reaches the reducer (a malformed action could corrupt or hang a room).
// Adding an action: handle it in game.js `reduce`, add a line to RULES below (and to FIELDS for a field no other
// action has), and test it. test/actions.test.js fails if this list and the reducer disagree.
import { DICE, DICE_MAX } from './dice.js';
import { KW_TOGGLES, MOD_MAX, SURVIVOR_STEPS, areaOf, areaKey } from './game.js';

const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const num = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e9;
const str = (v, max = 500) => typeof v === 'string' && v.length <= max;
const bool = v => typeof v === 'boolean';
const cardId = v => int(v, 0, 1e7);
const idOrNull = v => v === null || cardId(v);
const idList = v => Array.isArray(v) && v.length <= 5000 && v.every(cardId);
// Seat ids are client ids (UUIDs, or 'local'): never anything like __proto__.
const seatId = v => v === undefined || (typeof v === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(v));
// The player something on the stack is aimed at: a seat, or '' for the Horde.
const aimId = v => v === '' || (typeof v === 'string' && seatId(v));
const DIG_TO = ['library', 'hand', 'battlefield', 'stack', 'graveyard', 'exile'];
const plain = o => o && typeof o === 'object' && (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null);
// One pile of a DIG: only these keys, and a `pos` exactly when it goes to the library.
const pile = p => plain(p) && Object.keys(p).every(k => ['ids', 'to', 'pos'].includes(k)) && idList(p.ids) && p.ids.length >= 1
  && DIG_TO.includes(p.to) && (p.to === 'library' ? p.pos === 'top' || p.pos === 'bottom' : p.pos === undefined);
const piles = v => Array.isArray(v) && v.length >= 1 && v.length <= 8 && v.every(pile) && v.reduce((n, p) => n + p.ids.length, 0) <= 5000;
const CAUSES = ['spell', 'cast', 'enters', 'attacks', 'dies', 'damaged', 'hits', 'upkeep', 'combat', 'end', 'tokens', 'gain', 'draw', 'sacrifice', 'counter', 'blocks', 'blocked', 'activated', 'wounds', 'lose', 'discard', 'taps', 'untaps', 'main', 'chapter', 'level', 'cycle'];
// Something for the stack (stack.js, triggers.js): a trigger and what set it off. `text`: one that another made, as its effect is in no card.
// `from`: the delayed one it was; `turn`: whose step a delayed one waits for (DELAY).
const ITEM_KEYS = ['ref', 'name', 'flipped', 'when', 'i', 'owner', 'srcs', 'of', 'amt', 'part', 'cap', 'next', 'text', 'from', 'turn', 'who', 'roll', 'level', 'marks'];
const waiting = x => plain(x) && Object.keys(x).every(k => ITEM_KEYS.includes(k)) && str(x.ref, 64) && str(x.name, 200) && CAUSES.includes(x.when)
  && int(x.i, 0, 50) && seatId(x.owner) && ['flipped', 'next'].every(k => x[k] === undefined || bool(x[k])) && (x.cap === undefined || str(x.cap, 60)) && (x.who === undefined || aimId(x.who)) && idList(x.srcs) && x.srcs.length >= 1 && x.srcs.length <= 200
  && (x.of === undefined || (idList(x.of) && x.of.length <= 500)) && (x.text === undefined || str(x.text, 2000)) && (x.from === undefined || cardId(x.from)) && (x.turn === undefined || ['you', 'each'].includes(x.turn))
  && (x.amt === undefined || int(x.amt, 1, 99999)) && (x.level === undefined || int(x.level, 2, 20)) && (x.marks === undefined || int(x.marks, 1, 9999)) && (x.roll === undefined || int(x.roll, 1, 20 * DICE_MAX)) && (x.part === undefined || x.part === '' || seatId(x.part));
// What a step of it may do, besides what any player may: a spell that says so makes every Survivor draw.
export const STEP_ACTIONS = new Set(['MOVE', 'TAP', 'COUNTER', 'LEVEL', 'ANIMATE', 'TAKE', 'PUMP', 'CREATE', 'CLONE', 'MILL', 'DIG', 'DRAW', 'SEAT_DRAW', 'LIFE', 'POISON', 'HORDE_LIFE', 'DAMAGE_HORDE', 'NOTE', 'STACK_PUSH', 'DELAY', 'ROLL']);
const byStep = f => v => plain(v) && Object.keys(v).length <= 60 && Object.entries(v).every(([k, x]) => /^\d{1,4}$/.test(k) && f(x));
// Keywords a PUMP may give until end of turn.
export const PUMP_KW = ['trample', 'flying', 'haste', 'vigilance', 'menace', 'reach', 'lifelink', 'deathtouch', 'first strike', 'double strike',
  'indestructible', 'infect', 'wither', 'hexproof'];
const SECTIONS = new Set(['commander', 'main', 'side', 'maybe']);
const entry = e => e && typeof e === 'object' && str(e.ref, 64) && str(e.name, 200) && (e.section === undefined || SECTIONS.has(e.section))
  && (e.type === undefined || str(e.type, 20));

// Far enough to go from one end to the other at once.
const modBy = (v, a) => ['SEAT_MOD', 'PUMP'].includes(a.t) && int(v, -2 * MOD_MAX, 2 * MOD_MAX);

// [[card, number]], at most a few per creature in a very big combat.
const pairs = v => Array.isArray(v) && v.length <= 2000 && v.every(x => Array.isArray(x) && cardId(x[0]) && num(x[1]));

// Tokens made with others by the same effect (replace.js).
const plus = v => Array.isArray(v) && v.length >= 1 && v.length <= 20 && v.every(x => plain(x) && Object.keys(x).length === 4 && str(x.ref, 64) && str(x.name, 200) && int(x.n, 1, 500) && bool(x.creature));

// What each field must look like in any action that has it.
const FIELDS = {
  d: num, damage: num, poison: num,
  eot: (v, a) => bool(v) && ['TAKE', 'ANIMATE'].includes(a.t),                                   // until end of turn
  flipped: bool,
  word: v => v === null || (typeof v === 'string' && /^[a-z'-]{1,30}$/.test(v)),        // a creature type or a color
  sac: (v, a) => bool(v) && a.t === 'MOVE' && a.to === 'graveyard',
  cycle: (v, a) => bool(v) && a.t === 'MOVE' && a.to === 'graveyard',
  dp: modBy, dt: modBy,
  v: (v, a) => num(v) || bool(v) || (a.t === 'SIDE_KW' && v === null),          // null: Auto
  n: (v, a) => int(v, 0, a.t === 'DAMAGE_HORDE' ? 1e9 : 500), hand: v => int(v, 0, 30), setupLeft: v => int(v, 0, 3),
  ids: idList, order: idList, kill: idList, tap: idList,
  also: (v, a) => idList(v) && v.length <= 20 && a.t === 'BLOCK' && a.by != null,                // further blockers, only with `by`
  id: idOrNull, by: idOrNull, host: idOrNull, target: idOrNull, of: idOrNull,
  area: (v, a) => int(v, 1, 1e7) || (a.t === 'AREA' && v === null),              // null: a new area
  tapped: bool, attacking: bool, aura: bool, after: bool, dfc: bool, freeMull: bool,
  lane: v => [null, 'cre', 'oth', 'land'].includes(v), kind: v => ['loyalty', 'generic'].includes(v),
  to: v => str(v), pos: v => str(v), phase: v => str(v), from: v => str(v), ref: v => str(v), name: v => str(v), msg: v => str(v), deckName: v => str(v),
  seat: seatId, owner: seatId,
  items: v => Array.isArray(v) && v.length >= 1 && v.length <= 500 && v.every(waiting),
  acts: (v, a) => a.t === 'STACK_STEP' && Array.isArray(v) && v.length <= 200 && v.every(x => STEP_ACTIONS.has(x?.t) && validAction(x)),
  at: v => int(v, 0, 200), run: v => int(v, 0, 200), more: bool, all: bool, side: v => ['horde', 'survivors'].includes(v), how: v => ['countered', 'skipped'].includes(v),
  who: (v, a) => a.t === 'STACK_STEP' && aimId(v),
  vals: byStep(num), picks: byStep(v => idList(v) && v.length <= 500), modes: v => Array.isArray(v) && v.length <= 20 && v.every(k => int(k, 0, 20)),
  plus: (v, a) => ['CREATE', 'CLONE'].includes(a.t) && plus(v), why: v => str(v, 300),
  die: v => DICE.includes(v), rolls: (v, a) => Array.isArray(v) && v.length >= 1 && v.length <= DICE_MAX && v.every(x => int(x, 1, a.die)), coin: (v, a) => bool(v) && a.t === 'ROLL' && a.die === 2,
  piles, title: v => str(v, 60), open: bool,
  entries: v => Array.isArray(v) && v.length <= 400 && v.every(entry),
  counters: pairs, gain: (v, a) => ['END_COMBAT', 'SURVIVOR_ATTACK'].includes(a.t) && pairs(v),
};

// Every action, with what it can't do without (FIELDS has already checked the fields it has).
const any = () => true;
const cards = a => Array.isArray(a.ids);
const hits = a => num(a.damage) && a.damage >= 0;
const RULES = {
  // Cards and piles
  MOVE: cards, TAP: cards, COUNTER: cards, SBA: cards, FLIP: cards, LANE: cards, TAKE: cards, AREA: cards,
  ORDER: a => cards(a) && cardId(a.target),
  AREA_NAME: a => cardId(a.area) && str(a.name, 200),
  ATTACH: a => cardId(a.id), CMD_DEATH: a => cardId(a.id) && int(Math.abs(a.d), 1, 10),
  CREATE: any, CLONE: a => cardId(a.id) && int(a.n, 1, 100), COPY: a => cardId(a.id) && 'of' in a,
  KW: a => cards(a) && KW_TOGGLES.includes(a.kw) && (a.on === null || bool(a.on)),
  BOOST: a => cards(a) && [null, 'all', 'other', 'none'].includes(a.mode),
  CHOOSE: a => cards(a) && 'word' in a, LEVEL: a => cards(a) && int(a.n, 1, 20), ANIMATE: a => cards(a) && bool(a.v),
  PUMP: a => cards(a) && (a.kw === undefined || (Array.isArray(a.kw) && a.kw.length <= 10 && a.kw.every(k => PUMP_KW.includes(k)))),
  GY_TO_LIBRARY: any,
  // The stack: triggered abilities and spells waiting to resolve
  STACK_PUSH: a => Array.isArray(a.items), STACK_STEP: a => cardId(a.id) && int(a.at, 0, 200) && Array.isArray(a.acts), STACK_POP: cards, STACK_PASS: a => cardId(a.id) && typeof a.seat === 'string', STACK_ORDER: cards, DELAY: a => Array.isArray(a.items),
  ROLL: a => 'die' in a && 'rolls' in a,
  // The Horde's turn and combat
  REVEAL: any, REVEAL_OK: a => int(a.n, 1, 500), DRAW: any, GATHER_CASTS: any, CAST_REVEALED: any,
  START_HORDE_TURN: any, PHASE: any, BEGIN_COMBAT: cards, ATTACK: cards, BLOCK: cards, BLOCKERS: any, END_COMBAT: hits,
  MILL: any, DIG: a => Array.isArray(a.piles), DAMAGE_HORDE: any, SHUFFLE: any,
  // The Survivors' turn
  STEP: a => SURVIVOR_STEPS.includes(a.step) && SURVIVOR_STEPS.includes(a.from), DECLARE_ATTACK: cards, SURVIVOR_ATTACK: hits, END_SURVIVOR_TURN: any,
  // Totals and settings
  LIFE: any, POISON: any, HORDE_LIFE: any, ANTHEM: any, NOTE: any,
  SIDE_KW: a => KW_TOGGLES.includes(a.kw) && (a.v === null || bool(a.v)),
  SET_OPT: a => bool(a.v) && (a.seat === undefined ? ['tokensPersist', 'triggers', 'replace', 'auto'] : ['triggers']).includes(a.k),
  // Survivor seats
  SEAT: any, SEAT_DECK: any, SEAT_DRAW: any, SEAT_SHUFFLE: any, SEAT_MULLIGAN: any, SEAT_KEEP: any, UNTAP_ALL: any,
  SEAT_TOP: a => bool(a.on), SEAT_MOD: a => typeof a.seat === 'string',
  HAND_LIMIT: a => typeof a.seat === 'string' && bool(a.on),
};
export const ACTIONS = new Set(Object.keys(RULES));

export function validAction(a) {
  if (!a || typeof a !== 'object' || !ACTIONS.has(a.t)) return false;
  for (const k in FIELDS) if (k in a && !FIELDS[k](a[k], a)) return false;
  return RULES[a.t](a);
}

// Actions that change one Survivor's seat: a player may only send them for their own seat.
export const SEAT_ACTIONS = new Set(['SEAT', 'SEAT_DECK', 'SEAT_DRAW', 'SEAT_SHUFFLE', 'SEAT_TOP', 'SEAT_MULLIGAN', 'UNTAP_ALL', 'SEAT_KEEP', 'SEAT_MOD', 'HAND_LIMIT', 'STACK_PASS']);

/** Why a room refuses action `a` from player `me` on state `s` (null: it doesn't). A Survivor's areas are
 * theirs: only they put cards into them or rename them; anyone manages the Horde's. `here`: the seats of the players who are
 * online (left out: all). What someone who left has on the stack is for the others to deal with. */
export function refusal(s, a, me, here) {
  const theirs = x => { const seat = x?.part || x?.owner; return !!seat && seat !== me && (!here || here.includes(seat)); };
  if (['STACK_STEP', 'STACK_POP', 'STACK_ORDER'].includes(a.t) && (s.stack || []).some(x => (a.ids || [a.id]).includes(x.id) && theirs(x))) return 'That is another player\'s card';
  if (a.t === 'SET_OPT' && a.seat && a.seat !== me) return 'That is another player\'s setting';
  if (a.t === 'DIG' && a.seat && a.seat !== me) return 'That is another player\'s library';
  let side;
  if (a.t === 'AREA') side = a.area != null ? areaOf(s, areaKey(a.area))?.side : a.seat;
  else if (a.t === 'AREA_NAME') side = areaOf(s, areaKey(a.area))?.side;
  else if (a.t === 'TAKE' && a.to === 'stolen') side = a.seat;               // an old client's "exile it for me"
  return side && side !== me ? 'That is another player\'s area' : null;
}
