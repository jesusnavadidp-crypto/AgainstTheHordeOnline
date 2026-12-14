// Every action the game understands, and the checks a room server runs on each one before
// it reaches the reducer (a malformed action could corrupt or hang a room).
// Adding an action: handle it in game.js `reduce`, list it here, add its field checks below,
// and add a test in test/game.test.js. test/actions.test.js fails if this list and the
// reducer disagree.
import { KW_TOGGLES, areaOf, areaKey } from './game.js';

export const ACTIONS = new Set(['MOVE', 'REVEAL', 'REVEAL_OK', 'DRAW', 'GATHER_CASTS', 'CAST_REVEALED', 'RESOLVE_STACK', 'START_HORDE_TURN', 'PHASE', 'STEP',
  'BEGIN_COMBAT', 'ATTACK', 'BLOCK', 'END_COMBAT', 'END_SURVIVOR_TURN', 'LIFE', 'POISON', 'HORDE_LIFE', 'MILL', 'DAMAGE_HORDE',
  'TAP', 'COUNTER', 'SBA', 'CREATE', 'SHUFFLE', 'ANTHEM', 'NOTE',
  'SEAT', 'SEAT_DECK', 'SEAT_DRAW', 'SEAT_SHUFFLE', 'SEAT_TOP', 'SEAT_MULLIGAN', 'UNTAP_ALL', 'SURVIVOR_ATTACK', 'GY_TO_LIBRARY', 'SET_OPT', 'ATTACH', 'FLIP', 'CMD_DEATH', 'SEAT_KEEP', 'LANE', 'ORDER', 'TAKE', 'KW', 'SIDE_KW', 'AREA', 'AREA_NAME', 'CLONE', 'COPY', 'SEAT_MOD', 'BOOST']);
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const num = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e6;
const str = (v, max = 500) => typeof v === 'string' && v.length <= max;
const idList = (v) => Array.isArray(v) && v.length <= 5000 && v.every(x => int(x, 0, 1e7));
const SECTIONS = new Set(['commander', 'main', 'side', 'maybe']);
const entry = (e) => e && typeof e === 'object' && str(e.ref, 64) && str(e.name, 200) && (e.section === undefined || SECTIONS.has(e.section))
  && (e.type === undefined || str(e.type, 20));
export function validAction(a) {
  if (!a || typeof a !== 'object' || !ACTIONS.has(a.t)) return false;
  for (const k of ['d', 'damage', 'poison']) if (k in a && !num(a[k])) return false;
  if ('v' in a && !num(a.v) && typeof a.v !== 'boolean' && !(a.t === 'SIDE_KW' && a.v === null)) return false;   // TAP/BLOCK/ATTACK use booleans; SIDE_KW null is Auto
  for (const k of ['ids', 'order', 'kill', 'tap', 'also']) if (k in a && !idList(a[k])) return false;
  if ('n' in a && !int(a.n, 0, 500)) return false;
  for (const k of ['id', 'by', 'host', 'target', 'of']) if (k in a && a[k] !== null && !int(a[k], 0, 1e7)) return false;
  if ('also' in a && !(a.t === 'BLOCK' && a.by != null && a.also.length <= 20)) return false;      // further blockers, only with `by`
  if ('hand' in a && !int(a.hand, 0, 30)) return false;
  if ('aura' in a && typeof a.aura !== 'boolean') return false;
  if ('after' in a && typeof a.after !== 'boolean') return false;
  if ('dfc' in a && typeof a.dfc !== 'boolean') return false;
  if (a.t === 'STEP' && !(['main1', 'combat', 'main2'].includes(a.step) && ['main1', 'combat', 'main2'].includes(a.from))) return false;
  if (a.t === 'CLONE' && !(int(a.id, 0, 1e7) && int(a.n, 1, 100))) return false;
  if (a.t === 'COPY' && !(int(a.id, 0, 1e7) && 'of' in a)) return false;
  if (a.t === 'ORDER' && !int(a.target, 0, 1e7)) return false;
  if (['ATTACH', 'CMD_DEATH'].includes(a.t) && !int(a.id, 0, 1e7)) return false;
  if ('lane' in a && a.lane !== null && !['cre', 'oth', 'land'].includes(a.lane)) return false;
  if ('freeMull' in a && typeof a.freeMull !== 'boolean') return false;
  if ('kind' in a && !['loyalty', 'generic'].includes(a.kind)) return false;
  if (a.t === 'CMD_DEATH' && !int(Math.abs(a.d), 1, 10)) return false;
  if (a.t === 'SET_OPT' && !(a.k === 'tokensPersist' && typeof a.v === 'boolean')) return false;
  if (a.t === 'KW' && !(KW_TOGGLES.includes(a.kw) && (a.on === null || typeof a.on === 'boolean'))) return false;
  if (a.t === 'SEAT_TOP' && typeof a.on !== 'boolean') return false;
  if (a.t === 'REVEAL_OK' && !int(a.n, 1, 500)) return false;
  if (a.t === 'SIDE_KW' && !((a.v === null || typeof a.v === 'boolean') && KW_TOGGLES.includes(a.kw))) return false;   // v null: Auto
  if (a.t === 'SEAT_MOD' && typeof a.seat !== 'string') return false;
  for (const k of ['dp', 'dt']) if (k in a && !(a.t === 'SEAT_MOD' && int(a[k], -99, 99))) return false;
  if (a.t === 'BOOST' && ![null, 'all', 'other', 'none'].includes(a.mode)) return false;
  if ('area' in a && !(a.t === 'AREA' && a.area === null) && !int(a.area, 1, 1e7)) return false;
  if (a.t === 'AREA_NAME' && !(int(a.area, 1, 1e7) && str(a.name, 200))) return false;
  if ('setupLeft' in a && !int(a.setupLeft, 0, 3)) return false;
  for (const k of ['to', 'pos', 'phase', 'from', 'ref', 'name', 'msg', 'deckName']) if (k in a && !str(a[k])) return false;
  // Seat ids are client ids (UUIDs, or 'local'): never anything like __proto__.
  for (const k of ['seat', 'owner']) if (k in a && a[k] !== undefined && !(typeof a[k] === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(a[k]))) return false;
  if (['END_COMBAT', 'SURVIVOR_ATTACK'].includes(a.t) && !(num(a.damage) && a.damage >= 0)) return false;
  if (['MOVE', 'TAP', 'COUNTER', 'SBA', 'BLOCK', 'ATTACK', 'BEGIN_COMBAT', 'FLIP', 'LANE', 'ORDER', 'TAKE', 'KW', 'AREA', 'BOOST'].includes(a.t) && !Array.isArray(a.ids)) return false;
  if ('entries' in a && !(Array.isArray(a.entries) && a.entries.length <= 400 && a.entries.every(entry))) return false;
  if ('counters' in a && !(Array.isArray(a.counters) && a.counters.length <= 200 && a.counters.every(x => Array.isArray(x) && int(x[0], 0, 1e7) && num(x[1])))) return false;
  return true;
}

// Actions that change one Survivor's seat: a player may only send them for their own seat.
export const SEAT_ACTIONS = new Set(['SEAT', 'SEAT_DECK', 'SEAT_DRAW', 'SEAT_SHUFFLE', 'SEAT_TOP', 'SEAT_MULLIGAN', 'UNTAP_ALL', 'SEAT_KEEP', 'SEAT_MOD']);

/** Why a room refuses action `a` from player `me` on state `s` (null: it doesn't). A Survivor's areas are
 * theirs: only they put cards into them or rename them; anyone manages the Horde's. */
export function refusal(s, a, me) {
  let side;
  if (a.t === 'AREA') side = a.area != null ? areaOf(s, areaKey(a.area))?.side : a.seat;
  else if (a.t === 'AREA_NAME') side = areaOf(s, areaKey(a.area))?.side;
  else if (a.t === 'TAKE' && a.to === 'stolen') side = a.seat;               // an old client's "exile it for me"
  return side && side !== me ? 'That is another player\'s area' : null;
}
