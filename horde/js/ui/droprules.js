// Drag and drop: what dropping cards on a place does, as small pure helpers so tests can import them
// (no DOM at load). drag.js turns the press into `ids` and the place under the pointer into a target.
// Every drop reuses existing actions (MOVE, MILL, TAKE, LANE, ORDER, ATTACH, AREA, or playing it like P).
import { areaOf, areasOf, boardZones, isArea, zoneOf } from '../game.js';
import { autoLane } from '../rules.js';

// A press that moves less than this is a click, not a drag.
export const DRAG_PX = 5;

const ZONE_WORD = { hand: 'hand', library: 'library', graveyard: 'graveyard', exile: 'exile', command: 'command zone' };
const PILE_ZONES = Object.keys(ZONE_WORD);
const PRIVATE = ['hand', 'library', 'command'];          // only their player puts cards there

// Who owns a card: its Survivor's seat id, or null for the Horde. A card someone took keeps its owner
// in `orig`, and goes back there when it leaves the battlefield.
export const realOwner = c => (c.orig !== undefined ? c.orig : c.owner) || null;
export const attachable = (db, c) => /\b(Aura|Equipment|Fortification)\b/.test(db[c.ref]?.type || '');

/**
 * The cards a press on a pile picks up: its top `n` (top card first), or null when it can't be dragged
 * (empty, someone else's hand or library). `pile`: 'library' | 'graveyard' | 'exile' | 'area:<n>' (the Horde's) or
 * 'S:<seat>:<zone>' (a Survivor's). `max` is how many it holds; library cards stay `hidden` (face down).
 * An area's top card is its newest.
 */
export function pileSource(s, pile, n, me) {
  let seat = null, zone = pile;
  const m = /^S:([^:]+):(.+)$/.exec(pile);
  if (m) [, seat, zone] = m;
  const list = (seat ? s.seats?.[seat]?.zones : s.zones)?.[zone];
  if (!list?.length || zone === 'hand' || (seat && seat !== me && zone === 'library')) return null;
  const k = Math.max(1, Math.min(Math.floor(n) || 1, list.length));
  return { ids: zone === 'library' ? list.slice(0, k) : list.slice(-k).reverse(), zone, seat, max: list.length, hidden: zone === 'library' };
}

/** A drag's count after a wheel notch or a key: up or down by `d`, or a digit typed, kept to 1…max. */
export function nextCount(n, max, { d = 0, digit } = {}) {
  const v = digit !== undefined ? digit : n + d;
  return Math.max(1, Math.min(max, v || 1));
}

/**
 * What dropping `ids` (the first card leads) on target `t` does, for player `me`:
 *   t = { seat: null (the Horde) | seat id, zone, lane?: 'cre'|'oth'|'land', pos?: 'top'|'bottom', card?: id, after?: bool }
 *   zone 'area:<n>' is that area (whichever board it is on); 'newarea' makes a new area on board t.seat.
 * Returns null when nothing would happen (dropped where it already is), { ok: false, why } when it isn't
 * allowed (`why` says so in plain English), or { ok: true, label, steps, needSeat?, note?, lane? }: `steps` run
 * in order as one undo step, each { a: action } or { cast: ids } (played as P does: the Horde's spells
 * go on the stack). `needSeat`: that seat must sit down first; `note`: a toast after; `lane`: the Survivor lane a card from off the battlefield lands in.
 */
export function dropPlan(s, db, ids, t, me) {
  ids = (ids || []).filter(id => s.cards[id]);
  if (!ids.length || !t) return null;
  const c0 = s.cards[ids[0]], from = zoneOf(s, ids[0]), side = c0.owner || null;
  const tSeat = t.seat || null, zone = t.zone;
  const seatName = id => (id === me ? 'you' : s.seats?.[id]?.name || 'that player');
  const ownerName = id => (id ? (id === me ? 'your' : `${s.seats?.[id]?.name || 'their owner'}'s`) : "the Horde's");
  const needSeat = tSeat && !s.seats?.[tSeat] ? tSeat : undefined;
  const ok = (label, steps, note) => ({ ok: true, label, steps, ...(needSeat ? { needSeat } : {}), ...(note ? { note } : {}) });
  const no = why => ({ ok: false, why });
  if (from === 'reveal') return no('The Horde is revealing this card');
  // The lane its type picks on a Survivor board, and a LANE step when the drop names another one. Only for
  // a card already on the battlefield: one coming from anywhere else always lands in its own lane (the
  // player moves it afterwards), and the plan names that lane for the drag's highlight.
  const auto = autoLane(db, c0);
  const laneTo = (lane, cur) => (lane && lane !== cur ? [{ a: { t: 'LANE', ids, lane: lane === auto ? null : lane } }] : []);

  // Onto a card on the battlefield: attach an Aura or Equipment to it, or put it beside it.
  const host = t.card != null && !ids.includes(t.card) ? s.cards[t.card] : null;
  if (host && zoneOf(s, host.id) === 'battlefield') {
    if (ids.length === 1 && attachable(db, c0) && !host.attachedTo && (['battlefield', 'hand', 'command'].includes(from) || isArea(from)))
      return ok(`Attach to ${host.name}`, [...(from === 'battlefield' ? [] : [{ cast: ids }]),
        { a: { t: 'ATTACH', id: c0.id, host: host.id, aura: /\bAura\b/.test(db[c0.ref]?.type || '') } }]);
    if (from === 'battlefield' && (host.owner || null) === side)
      return ok('Move here', [{ a: { t: 'ORDER', ids, target: host.id, after: !!t.after } },
        ...(host.owner ? laneTo(host.lane || autoLane(db, host), c0.lane || auto) : [])]);
  }

  // Within your own hand: next to the card it's dropped on.
  if (zone === 'hand' && from === 'hand' && side === tSeat)
    return t.card == null || ids.includes(t.card) ? null : ok('Move here', [{ a: { t: 'ORDER', ids, target: t.card, after: !!t.after } }]);

  if (zone === 'battlefield') {
    const lane = tSeat ? t.lane || null : null;
    const fresh = from !== 'battlefield' && tSeat ? { lane: auto } : {};
    // Onto the other side's board: that side takes control (or the card goes back to its owner).
    if (side !== tSeat) {
      const label = from !== 'battlefield' ? (tSeat === me ? 'Onto your battlefield' : `Onto ${ownerName(tSeat)} battlefield`)
        : tSeat === me ? 'Gain control' : tSeat ? `Give to ${seatName(tSeat)}` : 'Give to the Horde';
      return { ...ok(label, [{ a: { t: 'TAKE', ids, seat: tSeat || undefined, to: 'battlefield' } }, ...(from === 'battlefield' ? laneTo(lane, auto) : [])]), ...fresh };
    }
    if (from === 'battlefield') return tSeat && laneTo(lane, c0.lane || auto).length ? ok('Move to this lane', laneTo(lane, c0.lane || auto)) : null;
    return { ...ok(side ? 'Play it' : 'Cast it', [{ cast: ids }]), ...fresh };
  }

  // Onto an area: into it; onto "New area": a new area with these cards. Anyone manages the Horde's areas,
  // only a Survivor their own.
  if (zone === 'newarea' || isArea(zone)) {
    const area = isArea(zone) ? areaOf(s, zone) : null;
    if (isArea(zone) && !area) return null;
    const board = area ? area.side || null : tSeat;
    if (board && board !== me) return no(`Only ${seatName(board)} can put cards into their areas`);
    if (area && ids.every(id => zoneOf(s, id) === zone)) return null;
    return ok(area ? `To ${area.name}` : 'New area', [{ a: { t: 'AREA', ids, ...(area ? { area: +zone.slice(5) } : board ? { seat: board } : {}) } }]);
  }

  if (!PILE_ZONES.includes(zone) || (!tSeat && zone === 'command')) return null;
  const word = ZONE_WORD[zone];
  if (tSeat && tSeat !== me && PRIVATE.includes(zone)) return no(`Only ${seatName(tSeat)} can put cards into their ${word}`);
  const owner = realOwner(c0);
  const move = (label, note) => ok(label, [{ a: { t: 'MOVE', ids, to: zone, ...(zone === 'library' ? { pos: t.pos === 'bottom' ? 'bottom' : 'top' } : {}) } }], note);
  if (owner !== tSeat) {
    // A Horde card into your hand: it goes to a new area of yours, where you may play it (the Horde owns it).
    if (zone === 'hand' && tSeat === me && !owner)
      return ok('To a new area of yours', [{ a: { t: 'AREA', ids, seat: me } }], 'Horde cards you take go to a new area on your board, where you can play them.');
    // Cards always go to their owner's graveyard or exile.
    if (zone === 'graveyard' || zone === 'exile') {
      if (from === zone) return null;
      return move(`To ${ownerName(owner)} ${word}`, `Cards go to their owner's ${word}: this one went to ${ownerName(owner)}.`);
    }
    return no(owner ? `It's ${ownerName(owner)} card: it can only go into ${owner === me ? 'your' : 'their'} ${word}` : `It's a Horde card: it can only go into the Horde's ${word}`);
  }
  if (from === zone && !(zone === 'library' && t.pos === 'bottom')) return null;
  // The Horde's top cards into its graveyard: a mill.
  if (!owner && from === 'library' && zone === 'graveyard' && ids.every((id, i) => s.zones.library[i] === id))
    return ok(ids.length > 1 ? `Mill ${ids.length}` : 'Mill', [{ a: { t: 'MILL', n: ids.length } }]);
  if (zone === 'library') return move(t.pos === 'bottom' ? 'Bottom of the library' : 'Top of the library');
  if (zone === 'hand') return move(tSeat ? 'To your hand' : "To the Horde's hand");
  return move({ graveyard: 'To the graveyard', exile: 'Exile', command: 'To the command zone' }[zone]);
}

/**
 * Where `ids` can be put into an area, grouped by board, for the menus ("Exile the top N to ›", "Move to
 * area ›"): [{ side, head, lines: [{ label, zone, n, plan }] }], each board's areas by name (n: cards in it) then
 * "New area". Boards are those player `me` may change: their own (first, even before they sit down) and the
 * Horde's; offline (hot seat, no room to refuse it) every seat at the table too. Each line's plan is the drop
 * that area or "+ New area" would take (dropPlan), so menus and drag and drop follow the same rules.
 */
export function areaTargets(s, db, ids, me, online) {
  const sides = [me, null, ...(online ? [] : Object.keys(s.seats || {}).filter(id => id !== me))];
  const out = [];
  for (const side of sides) {
    // Offline nobody refuses: each board's drop is judged as its own player would make it.
    const who = online ? me : side || me, lines = [];
    for (const a of areasOf(s, side)) {
      const plan = dropPlan(s, db, ids, { seat: side, zone: a.key }, who);
      if (plan?.ok) lines.push({ label: a.name, zone: a.key, n: boardZones(s, side)?.[a.key]?.length || 0, plan });
    }
    const plan = dropPlan(s, db, ids, { seat: side, zone: 'newarea' }, who);
    if (plan?.ok) lines.push({ label: 'New area', zone: 'newarea', n: null, plan });
    const head = side === me ? 'Your board' : side ? `${s.seats?.[side]?.name || 'Survivor'}'s board` : 'The Horde';
    if (lines.length) out.push({ side, head, lines });
  }
  return out;
}
