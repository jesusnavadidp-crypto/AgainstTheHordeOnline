// Resolving the stack: the top one's next step, again and again, until it's done (what comes next: effects/resolve.js). What a
// player chose on the screen is kept here until the first step sends it with the game. What shows it: deck.js and todo.js.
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
import { hush, renderAll } from './render.js';
import { endAhead, startAhead } from './room.js';
import { $ } from './dom.js';
import { redraw } from './todo.js';
import { mayAct, pruneChoices, resolvable, seatFor } from './todorules.js';
import { LONGEST, beat, newPace, summary } from './runrules.js';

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
  const now = era.n;
  let undoable = byHand;
  if (byHand && !all) pace = newPace();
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
        if (all?.instant) hush(false);                     // everyone sees the roll
        if (!(await dispatch(next.done([rollAction(next.ask.die, next.ask.n, item.owner, next.ask.coin)]), undoable)).before) return false;
        await rollShown();
        if (all?.instant) hush(true);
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
  pace = newPace();
  for (const [k, seat] of seats.entries()) await dispatch({ t: 'STACK_PASS', id, seat, ...(all && { all }) }, !k);
}
const needsNobody = item => automatic(lineOf(item), item) && !waitingFor(item).length;
/** The switch "resolve by itself": off unless a player turned it on. */
export const autoOn = s => s?.opts.auto === true;
/** Whether it resolves without anyone doing anything: the switch is on, nothing to choose, nobody to wait for. */
export const byItself = item => autoOn(store.state) && needsNobody(item);

// One after another, each long enough to read (runrules.js).
let pace = newPace(), next = null;  // next: the one whose turn comes: { id, t: its timer }
let all = null;                     // a player pressed All: { n: how many so far, life: what it was, era, instant }
let rushing = false;
export let quick = false;           // the last one went by fast: no time to animate it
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
  return item && !working && !paused && !store.busy && resolvable(store.state) && !$('#dig').classList.contains('on') && mine(item) && (byItself(item) || (all && needsNobody(item))) ? item : null;
};
/** After every change: the top one resolves by itself soon, if it can. */
export function autoResolve() {
  if (!store.state) return;
  if (!working) settleAll();
  const item = ready();
  if (next && (next.id !== item?.id || all?.instant)) { clearTimeout(next.t); next = null; }
  if (all?.instant) { if (item) rush(); return; }
  if (next || !item || pace.n > LONGEST) return;
  const b = beat(pace, item);
  next = { id: item.id, t: setTimeout(() => {
    next = null;
    if (ready()?.id !== item.id) { autoResolve(); return; }
    ({ pace, quick } = b);
    if (pace.n > LONGEST) { endless(); return; }
    const first = all?.n === 0;                            // All is one undo step
    if (all) all.n++;
    resolve(item.id, first);
  }, b.wait + (all ? 0 : turnToAct(item))) };
}
function endless() { all = null; toast('This may go on forever: press Resolve or All to go on.'); renderAll(store.state); }

/* =================== All: one after another, until one needs the player =================== */
/** What the All button is doing: null, 'run' or 'instant'. */
export const runningAll = () => (all ? all.instant ? 'instant' : 'run' : null);
export function resolveAll() {
  if (all || !resolvable(store.state)) return;
  all = { n: 0, life: store.state.life, era: era.n };
  pace = newPace();
  renderAll(store.state);                                  // (goes on from there: autoResolve)
}
/** The rest at once: only the end result is drawn. */
export function finishAll() { if (all) { all.instant = true; autoResolve(); } }
export function stopAll() { if (all) { all = null; renderAll(store.state); } }
// Whether All is over: nothing left, undone, or the top one needs this player to choose. One that waits for a pass, this player's or
// another's, only holds it up.
function settleAll() {
  const top = topOf(store.state);
  if (!top) pace = newPace();
  if (!all || rushing) return;
  if (all.era !== era.n) { all = null; redraw(); return; }
  const stuck = top && resolvable(store.state) && mine(top) && !waitingFor(top).length && !automatic(lineOf(top), top);
  if (top && !stuck) return;
  const { n, life, instant } = all;
  all = null;
  if (top) { redraw(); toast(`${top.name} needs you.`); } else if (instant) toast(summary(n, store.state.life - life));
}
async function rush() {
  if (rushing) return;
  rushing = true;
  const from = all.n;
  hush(true); startAhead();
  try {
    for (let item = ready(); item && all; item = ready()) {
      if (all.n - from >= LONGEST) { all = null; toast('This may go on forever: press Resolve or All to go on.'); break; }
      const first = !all.n++;
      if (!await resolve(item.id, first)) { if (topOf(store.state)?.id === item.id) all = null; break; }
    }
  } finally { rushing = false; quick = false; endAhead(); hush(false); }
}

export async function skip(ids) {
  if (!working && ids.length) { await dispatch({ t: 'STACK_POP', ids, how: 'skipped' }); afterResolve(); }
}
const itemOf = card => store.state?.stack.find(x => x.card === card);
export function resolveSpell(card) { const x = itemOf(card); if (x) resolve(x.id); }
export function counterSpell(card) { const x = itemOf(card); if (x) dispatch({ t: 'STACK_POP', ids: [x.id], how: 'countered' }).then(afterResolve); }
