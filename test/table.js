// A table without a browser: an action, what state-based actions and triggers follow it, and the stack resolving from the top, as
// dispatch.js and stack.js do it on the page.
import { reduce } from '../horde/js/game.js';
import { validAction } from '../horde/js/actions.js';
import { replaceTokens } from '../horde/js/replace.js';
import { animated, settleBoard } from '../horde/js/rules.js';
import { eventsOf, nextStep, planLine, setOff } from '../horde/js/effects.js';
import { topOf } from '../horde/js/stack.js';

/** Does `a`, then puts what it set off on the stack. `send`: each action as it goes to a room (the tests of one collect them). */
export function act(s, db, a, send = () => {}) {
  const go = (s0, x) => { if (!validAction(x)) throw new Error('A room would refuse ' + JSON.stringify(x)); send(x); return reduce(s0, x); };
  const change = x => (x.acts ? { ...x, acts: x.acts.map(change) } : replaceTokens(s, db, x).a);
  a = change(a);
  const steps = eventsOf(s, s = go(s, a), a);
  if (steps.length) for (const x of animated(s, db)) { const before = s, y = { t: 'ANIMATE', ...x }; s = go(s, y); steps.push({ before, after: s, a: y }); }
  for (let before = steps[0]?.before; before;) {
    const { die } = settleBoard(before, s, db);
    if (!die.length) break;
    before = s;
    const x = { t: 'SBA', ids: die };
    s = go(s, x); steps.push({ before, after: s, a: x });
  }
  const put = steps.length && setOff(steps, db);
  return put ? go(s, put) : s;
}
/** The next step of the top one. `choice`: as on the screen; `ask(ask, s)`: what the players do in a dialog, as actions. */
export function stepTop(s, db, { choice, ask = () => [], send } = {}) {
  const item = topOf(s), next = nextStep(item, planLine(s, db, item, choice));
  if (next.need) throw new Error(`${item.name} needs a ${next.need}`);
  return act(s, db, next.action || next.done(ask(next.ask, s)), send);
}
/** Resolves the top one, to its end. */
export function resolveTop(s, db, how) {
  for (const { id } = topOf(s); s.stack.some(x => x.id === id);) s = stepTop(s, db, how);
  return s;
}
/** Resolves until the stack is empty. Returns the state and the names in the order they resolved. */
export function resolveAll(s, db, how) {
  const order = [];
  while (topOf(s)) { if (order.push(topOf(s).name) > 500) throw new Error('It never ends'); s = resolveTop(s, db, how); }
  return { s, order };
}
/** From the top down. */
export const down = s => [...s.stack].reverse().map(x => x.name);
