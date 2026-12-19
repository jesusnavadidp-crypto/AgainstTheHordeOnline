// What something on the stack says and does: its text, its steps and what each would do now. Pure.
import { seatOf } from '../game.js';
import { started } from '../stack.js';
import { triggerOf } from '../triggers.js';
import { condition, holds } from './conditions.js';
import { aimAt, aimed } from './groups.js';
import { handSeats, stepsOf } from './hands.js';
import { readEffects, readModes } from './read.js';
import { planStep } from './steps.js';

const byHand = (s, item) => item.when !== 'activated' && (item.owner ? seatOf(s, item.owner)?.triggers : s.opts?.triggers) === false;
/**
 * `choice`: what a player chose on the screen so far: { vals, picks: by step key, modes, refs: token cards found }. What is in the item
 * itself (once it has started) counts first. Returns { trig (null: no card data), steps, plans, keys, choice, check (part of it is up to the
 * players), gone (its "if" isn't so any more: it does nothing) } and for a "choose one" { modal, on (the options chosen), of (which option each
 * step is from), short (fewer chosen than needed), unread }. A step's key doesn't change when other options are chosen.
 */
export function planLine(s, db, item, choice = {}) {
  if (item.who === undefined && choice.who !== undefined) item = { ...item, who: choice.who };
  const line = plan(s, db, item, choice), sts = line.steps.filter((st, i) => st.aim && i >= item.at);
  // "Target player": one for the whole line. `aim`: { options ('' is the Horde), chosen }.
  const aim = sts.some(st => st.aim === 'any') ? 'any' : sts[0]?.aim;
  if (aim && item.part === undefined) line.aim = { options: aimAt(s, item, aim), chosen: aimed(s, item, aim) };
  return line;
}
function plan(s, db, item, choice) {
  const trig = triggerOf(db, item), vals = { ...choice.vals, ...item.vals }, picks = { ...choice.picks, ...item.picks };
  const line = { trig, steps: [], plans: [], keys: [], choice: { vals, picks }, check: !trig || byHand(s, item) };
  if (line.check) return line;
  const stepPlan = (it, st, key) => {
    const ref = choice.refs?.[key];
    return planStep(s, db, it, !ref ? st : st.then ? { ...st, then: { ...st.then, ref } } : { ...st, ref }, vals[key], picks[key]);
  };
  const cond = condition(trig.effect, item.name), so = cond && holds(s, db, item, cond.words), effect = so === true ? cond.rest : trig.effect;
  if (so === false && !item.at && !item.run) return { ...line, gone: true };
  const modal = readModes(effect, item.name);
  if (!modal) {
    const { steps: all, check } = readEffects(effect, item.name), steps = stepsOf(item, all);
    return { ...line, steps, keys: steps.map((st, i) => i), check: check && !item.part, plans: steps.map((st, i) => stepPlan(item, st, i)) };
  }
  const on = [...item.modes || choice.modes || []].sort((a, b) => a - b), seats = Object.keys(s.seats || {});
  Object.assign(line, { modal, on, of: [], short: on.length < modal.min, check: modal.check });
  // "Each opponent discards", with one Survivor: theirs to choose, right here. With several, it's up to them.
  const it = !item.owner && seats.length === 1 ? { ...item, part: seats[0] } : item;
  for (const k of on) {
    const m = modal.modes[k];
    line.check ||= m.check; line.unread ||= !m.steps.length;
    m.steps.forEach((st, i) => {
      if (handSeats(s, it, st).length > 1) { line.check = true; return; }
      const key = 100 * (k + 1) + i;
      line.steps.push(st); line.keys.push(key); line.of.push(k); line.plans.push(stepPlan(it, st, key));
    });
  }
  return line;
}
const forced = p => !p.upTo && p.need === p.pool.length;
// "Target player loses 1 life" with one opponent: nobody would aim it elsewhere. "Target player draws two cards" is for the player to say.
const HURTS = ['discard', 'mill', 'damage', 'poison', 'sacrifice'];
const obvious = line => line.aim.chosen !== undefined && line.steps.every(st => !st.aim || HURTS.includes(st.do) || (st.do === 'life' && st.n < 0));
/** Whether there is nothing (more) to choose and nothing the table isn't sure of: it can resolve by itself. */
export const automatic = (line, item) => !!line.gone || (!!line.trig && (started(item) || (!line.modal && !line.check && (!(line.aim?.options.length > 1) || obvious(line))))
  && line.plans.slice(item.at).every(p => (!p.ask || p.ask.die) && !p.guess && (!p.pick || forced(p.pick))));
