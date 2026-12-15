// What some actions set off, as the action that puts it on the stack. Pure.
import { reduce, survivorsTurn } from '../game.js';
import { takes } from '../stack.js';
import { newTriggers } from '../triggers.js';
import { splitHands } from './hands.js';

/** The single actions in `a`, with the state before and after each: a STACK_STEP does several, and nothing if its turn had passed. */
export function eventsOf(before, after, a) {
  if (a.t !== 'STACK_STEP') return [{ before, after, a }];
  if (!takes(before, a)) return [];
  let at = reduce(before, { ...a, acts: [] });
  return a.acts.map((x, i) => { const was = at; at = i === a.acts.length - 1 ? after : reduce(was, x); return { before: was, after: at, a: x }; });
}
/** The STACK_PUSH for what `steps` ([{ before, after, a }], in order) set off, or null. A failure in reading one is the caller's to catch. */
export function setOff(steps, db) {
  const items = steps.flatMap(x => splitHands(x.after, db, newTriggers(x.before, x.after, db, x.a))).slice(0, 500);
  return items.length ? { t: 'STACK_PUSH', items, side: survivorsTurn(steps[0].before) ? 'survivors' : 'horde' } : null;
}
