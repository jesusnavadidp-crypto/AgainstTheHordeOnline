// Effects about cards in hands, which are private: each Survivor who chooses gets a line of their own.
import { triggerOf } from '../triggers.js';
import { aimAt, thatPlayer } from './groups.js';
import { readEffects } from './read.js';

const hasHand = (s, seat) => !!s.seats?.[seat]?.zones.hand.length;
/** ("Target player discards": who does is chosen first, then it goes to them: steps.js planPick.) The Survivors who choose for a step from their own hand: each gets their own line (splitHands). */
export const handSeats = (s, item, step) => (step.hand && !item.owner && !(step.aim && aimAt(s, item, step.aim).length > 1) && (step.who === 'that' ? thatPlayer(s, item) : step.who) === 'opp' ? Object.keys(s.seats || {}).filter(k => hasHand(s, k)) : []);
/** A line for each Survivor who chooses cards from their own hand ("each opponent discards a card"), with `part`: their seat;
 *  the rest of the effect stays on the line with `part: ''`, or goes if there is none. */
export function splitHands(s, db, items) {
  return items.flatMap(item => {
    const t = triggerOf(db, item);
    if (!t || item.part !== undefined) return [item];
    const { steps, check } = readEffects(t.effect, item.name), seats = [...new Set(steps.flatMap(st => handSeats(s, item, st)))];
    if (!seats.length) return [item];
    const rest = check || steps.some(st => !handSeats(s, item, st).length);
    return [...(rest ? [{ ...item, part: '' }] : []), ...seats.map(part => ({ ...item, part }))];
  });
}
/** The steps a line shows: all of them, or its part of a split one. */
export const stepsOf = (item, steps) => (item.part === undefined ? steps
  : steps.filter(st => (!!st.hand && st.who !== 'you') === !!item.part));
