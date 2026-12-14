// Finding cards in a library: "from the top, until a land". Pure: no DOM, and no state changes.
import { seatOf } from './game.js';

/** When to stop: { by: 'count', n } | { by: 'type', type } (a STOPS key) | { by: 'mv', max } */
export const STOPS = [
  { key: 'land', label: 'Land' }, { key: 'nonland', label: 'Nonland' }, { key: 'creature', label: 'Creature' },
  { key: 'artifact', label: 'Artifact' }, { key: 'enchantment', label: 'Enchantment' }, { key: 'planeswalker', label: 'Planeswalker' },
  { key: 'instant', label: 'Instant' }, { key: 'sorcery', label: 'Sorcery' }, { key: 'spell', label: 'Instant or sorcery' },
  { key: 'permanent', label: 'Permanent' },
];

/** The ids in a library, top first: a seat's, or the Horde's when `seat` is null. */
export const libraryOf = (s, seat) => (seat ? seatOf(s, seat)?.zones?.library : s.zones?.library) || [];

const PERMANENT_TYPE = /\b(Creature|Artifact|Enchantment|Land|Planeswalker|Battle)\b/;
// What a card is in a library: its front face only. An adventure card ("Creature — Faerie // Instant — Adventure")
// is just its creature half there, but a split card ("Instant // Sorcery") is both halves.
function typesOf(line) {
  const [a, ...rest] = line.split(' // ');
  const halves = rest.length && !PERMANENT_TYPE.test(a) ? [a, ...rest] : [a];
  return halves.map(h => h.split('—')[0]).join(' ');
}
const isType = (t, w) => new RegExp(`\\b${w}\\b`).test(t);

/** Whether a card is what `stop` looks for. Always false for 'count'. Without card data, `c.creature`, `c.spell` and `c.token` stand in. */
export function matches(db, c, stop) {
  if (stop?.by === 'mv') {
    const d = db[c.ref];
    // A token can't be cast, and a land isn't a spell: neither has a cost to compare.
    return !!d && !c.token && !isType(typesOf(d.type || ''), 'Land') && (d.cmc || 0) <= stop.max;
  }
  if (stop?.by !== 'type') return false;
  const d = db[c.ref], t = d ? typesOf(d.type || '') : null;
  switch (stop.type) {
    case 'land': return t ? isType(t, 'Land') : false;
    case 'nonland': return t ? !isType(t, 'Land') : true;
    case 'creature': return t ? isType(t, 'Creature') : !!c.creature;
    case 'artifact': case 'enchantment': case 'planeswalker':
      return t ? isType(t, stop.type[0].toUpperCase() + stop.type.slice(1)) : false;
    case 'instant': return t ? isType(t, 'Instant') : !!c.spell;
    case 'sorcery': return t ? isType(t, 'Sorcery') : !!c.spell;
    case 'spell': return t ? isType(t, 'Instant') || isType(t, 'Sorcery') : !!c.spell;
    case 'permanent': return t ? !isType(t, 'Instant') && !isType(t, 'Sorcery') : !c.spell;
  }
  return false;
}

/** Cards from library index `from` on, up to and including the first match: { ids, hit } (hit null: none, so `ids` is the rest). */
export function scan(s, db, seat, stop, from = 0) {
  const lib = libraryOf(s, seat);
  if (stop.by === 'count') return { ids: lib.slice(from, from + stop.n), hit: null };
  for (let i = from; i < lib.length; i++) {
    if (matches(db, s.cards[lib[i]], stop)) return { ids: lib.slice(from, i + 1), hit: lib[i] };
  }
  return { ids: lib.slice(from), hit: null };
}
