// Resolving the stack: the top one's next step, again and again, until it's done (what comes next: effects/resolve.js). What a
// player chose on the screen is kept here until the first step sends it with the game. The tab that shows it: todo.js.
import { db } from '../scryfall.js';
import { started, topOf } from '../stack.js';
import { mustPass } from '../respond.js';
import { automatic, nextStep, planLine } from '../effects.js';
import { mySeat, store } from './store.js';
import { dispatch, era } from './dispatch.js';
import { toast } from './fx.js';
import { runAbility, tokenRef } from './abilitymenu.js';
import { afterResolve } from './cards.js';
import { rollAction, rollShown } from './dice.js';
import { renderAll } from './render.js';
import { $ } from './dom.js';
import { mayAct, pruneChoices, resolvable, seatFor } from './todorules.js';

let choices = {};                  // item id → { vals, picks, modes, refs } (effects/line.js)
let working = false;               // something is resolving here
export const choiceOf = id => (choices[id] ||= { vals: {}, picks: {}, refs: {} });
export const lineOf = item => planLine(store.state, db, item, choices[item.id]);
export const resolving = () => working;
/** The seats of the players who are here. Offline: all (one person plays them). */
export const present = () => (store.online ? store.online.players.filter(p => p.online).map(p => p.id) : Object.keys(store.state?.seats || {}));
/** Whether this player may resolve or skip it: theirs, the Horde's, or of someone who left. */
export const mine = item => !store.online || mayAct(item, mySeat(), present());
/** After every change of the state. */
export function keepChoices() { choices = pruneChoices(choices, store.state?.stack); }

/** Resolves the one with this id if it's the top one, up to its end or to a choice a player must make first. Returns whether it's
 *  done. `byHand`: a player pressed it, so it is an undo step of its own. */
export async function resolve(id, byHand = true) {
  if (working || store.busy || !resolvable(store.state)) return false;
  working = true;
  if (byHand) inRow = 0;
  const now = era.n;
  let undoable = byHand;
  renderAll(store.state);
  try {
    for (let n = 0; n < 500; n++) {
      const s = store.state, item = s && topOf(s);
      if (item?.id !== id || era.n !== now) return !s?.stack.some(x => x.id === id);      // done, or undone meanwhile
      const next = nextStep(item, lineOf(item));
      if (next.need === 'choice') return false;
      if (next.need) {
        const ref = await tokenRef(item.ref, item, next.step);
        if (!ref) { toast(`Couldn't load the ${next.step.name || 'token'}: check the connection.`); return false; }
        choiceOf(id).refs[next.key] = ref;
        continue;
      }
      if (next.ask?.die) {
        if (!(await dispatch(next.done([rollAction(next.ask.die, next.ask.n, item.owner, next.ask.coin)]), undoable)).before) return false;
        await rollShown();
      } else if (next.ask) {
        const lib = item.owner ? s.seats[item.owner]?.zones.library : s.zones.library;
        // Cancelled: it stays where it is, to resolve or to skip.
        if (lib?.length) { if (!await runAbility(next.ask.key, next.ask.n, item.owner, next.ask.at, next.ask.of, a => next.done([a]))) return false; }
        else await dispatch(next.done([]), undoable);
      } else if (!(await dispatch(next.action, undoable)).before) return false;
      undoable = false;
    }
    return false;
  } finally { working = false; afterResolve(); if (store.state) renderAll(store.state); }
}

/* =================== passing, and resolving by itself =================== */
/** The seats the top one waits for (respond.js). */
export const waitingFor = item => mustPass(store.state, db, item, present());
/** The seats this player passes for: their own, or offline everyone's. */
export const myPasses = item => waitingFor(item).filter(seat => !store.online || seat === mySeat());
export async function pass(id, all = false) {
  const seats = myPasses(topOf(store.state));
  inRow = 0;
  for (const [k, seat] of seats.entries()) await dispatch({ t: 'STACK_PASS', id, seat, ...(all && { all }) }, !k);
}
/** Whether it resolves without anyone doing anything: the switch is on, nothing to choose, nobody to wait for. */
export const byItself = item => store.state.opts.auto !== false && automatic(lineOf(item), item) && !waitingFor(item).length;

// One after another with a pause, so they can be followed; a long run of them goes faster.
const PAUSE = 500, SPELL_PAUSE = 900, LONGEST = 200;
let inRow = 0, next = null;         // next: the one whose turn comes: { id, t: its timer }
export let paused = false;          // the player is dragging one
export function pauseAuto(on) { paused = on; if (!on) autoResolve(); }
// In a room one player's tab does it: the owner's, or for the Horde's the first player's. The others step in if it doesn't: a step
// happens once however many send it.
function turnToAct(item) {
  if (!store.online) return 0;
  const k = present().indexOf(mySeat());
  return (seatFor(item) === mySeat() ? 0 : Math.max(0, k)) * 1500 + (started(item) && !working ? 1500 : 0);
}
const ready = () => {
  const item = topOf(store.state || {});
  return item && !working && !paused && !store.busy && resolvable(store.state) && !$('#dig').classList.contains('on') && mine(item) && byItself(item) ? item : null;
};
/** After every change: the top one resolves by itself soon, if it can. */
export function autoResolve() {
  if (store.state && !store.state.stack.length) inRow = 0;
  const item = ready();
  if (next && next.id !== item?.id) { clearTimeout(next.t); next = null; }
  if (next || !item || inRow > LONGEST) return;
  const pause = item.kind === 'spell' ? SPELL_PAUSE : inRow < 6 ? PAUSE : inRow < 20 ? PAUSE / 2 : PAUSE / 4;
  next = { id: item.id, t: setTimeout(() => {
    next = null;
    if (ready()?.id !== item.id) { autoResolve(); return; }
    if (++inRow > LONGEST) { toast('This may go on forever: press Resolve to go on.'); return; }
    resolve(item.id, false);
  }, pause + turnToAct(item)) };
}

/** Resolves the top one, and those like it right under it (`ids`), while nothing has to be chosen. */
export async function resolveAll(ids) {
  for (const [k, id] of ids.entries()) if (topOf(store.state)?.id !== id || !await resolve(id, !k)) return;
}
export async function skip(ids) {
  if (!working && ids.length) { await dispatch({ t: 'STACK_POP', ids, how: 'skipped' }); afterResolve(); }
}
const itemOf = card => store.state?.stack.find(x => x.card === card);
export function resolveSpell(card) { const x = itemOf(card); if (x) resolve(x.id); }
export function counterSpell(card) { const x = itemOf(card); if (x) dispatch({ t: 'STACK_POP', ids: [x.id], how: 'countered' }).then(afterResolve); }
