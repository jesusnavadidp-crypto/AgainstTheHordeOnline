// Applying actions: offline straight to the reducer (with an undo stack), online through the room server.
import { reduce } from '../game.js';
import { validAction } from '../actions.js';
import { stampLog } from '../stamp.js';
import { db } from '../scryfall.js';
import { animated, choices, entersTapped, entersTappedWhen, lore, settleBoard } from '../rules.js';
import { toast } from './fx.js';
import { SAVE, store } from './store.js';
import { pending } from './room.js';
import { renderAll } from './render.js';
import { revealPending } from './reveal.js';
import { makesTokens, replaceTokens } from '../replace.js';
import { tokenRef } from './abilitymenu.js';
import { noteTriggers } from './todo.js';
import { eventsOf } from '../effects.js';
import { RUN_MS, addToRun, sameRun, startsRun } from './todorules.js';

/* =================== state plumbing =================== */
let nonceN = 0;
// Apply an action. Offline it applies at once; in a room it goes to the server,
// which sends it back to everyone. Resolves with { before, after }: the state it was applied to and the state it made
// (both null if it was lost).
export function dispatch(a, undoable = true) {
  return [a, ...a.acts || []].some(makesTokens) ? replaced(a).then(x => send(x, undoable)) : send(a, undoable);
}
// Cards that change what tokens are made (replace.js), applied before it happens. A token that can't be loaded is left out.
async function replaced(a) {
  if (a.acts) return { ...a, acts: await Promise.all(a.acts.map(replaced)) };
  const found = {};
  let r = replaceTokens(store.state, db, a);
  for (const { ref, step } of r.missing) {
    const id = await tokenRef(ref, { ref, srcs: [] }, step);
    if (id) found[step.name] = id; else toast(`Couldn't load the ${step.name} token: check the connection.`);
  }
  if (r.missing.length && store.state) r = replaceTokens(store.state, db, a, found);
  return r.a;
}
function send(a, undoable) {
  if (run && a.t !== 'STACK_PUSH' && !sameRun(a, run.a)) endRun();
  return apply(a, undoable).then(r => settle(r, a, undoable));
}
// The run of life or counter clicks going on (todorules.js), waiting to be looked at for triggers.
let run = null, runTimer = 0;
function endRun() {
  clearTimeout(runTimer);
  const x = run; run = null;
  if (x && store.state && (store.state.sTurn || 1) >= (x.after.sTurn || 1)) noteTriggers([x]);
}
/** Forget it: those clicks were undone, or the game is over. */
export function dropRun() { clearTimeout(runTimer); run = null; era.n++; }
/** Goes up at every undo and new game: what was going on before is no longer. */
export const era = { n: 0 };
function apply(a, undoable) {
  if (!store.state) return Promise.resolve({ before: null, after: null });
  if (store.online) {
    const nonce = `${store.online.me.id}:${++nonceN}`;
    if (store.ahead) return runAhead(a, undoable, nonce);
    return new Promise(res => { pending.set(nonce, res); store.net.send({ t: 'act', a, checkpoint: undoable, nonce }); });
  }
  // A room server would reject this action: flag it here, so it shows up when testing solo too.
  if (!validAction(a)) console.error('This action would be rejected online:', a);
  if (undoable) { store.history.push(store.state); if (store.history.length > 100) store.history.shift(); }
  const prev = store.state;
  store.state = reduce(store.state, a);
  try { localStorage.setItem(SAVE, JSON.stringify(store.state)); } catch {}
  renderAll(prev);
  return Promise.resolve({ before: prev, after: store.state });
}
// "Finish now" in a room (stack.js): what comes next is worked out here without waiting for the server each time, which could take a
// minute for a long chain. Everything is still sent, and the server's state takes over once it has caught up (room.js: catchUp).
function runAhead(a, undoable, nonce) {
  const before = store.state;
  pending.set(nonce, () => {});
  store.net.send({ t: 'act', a, checkpoint: undoable, nonce });
  store.state = stampLog(reduce(before, a), store.online.me.name);
  renderAll(before);
  return Promise.resolve({ before, after: store.state });
}
export const step = a => dispatch(a, false);
// After this player's action: cards that entered get the +1/+1 counters their text gives them, and creatures
// left with 0 or less toughness die (rules.js settleBoard), in the same undo step. Only the player who sent the
// action does this, so a room gets it once.
// A creature that dies can lower others (a lord), so this repeats until nothing more dies (at most 20 rounds).
// Then every step it took (the action and these) goes to noteTriggers, which puts what they set off on the stack.
async function settle(r, a, byHand) {
  if (!r.before || !store.state) return r;
  const steps = eventsOf(r.before, r.after, a);
  if (!steps.length) return r;                         // a step that was done already (two players pressed at once), or with nothing to do
  const send = async x => { const y = await apply(x, false); if (y.before) steps.push({ before: y.before, after: y.after, a: x }); };
  // "Creatures your opponents control enter tapped." Only for the cards this action brought in.
  for (const [by, ids] of entersTapped(r.before, r.after, db)) {
    await apply({ t: 'TAP', ids, v: true }, false);      // (not among the steps: nothing "becomes tapped")
    const c = r.after.cards[ids[0]];
    await send({ t: 'NOTE', msg: `${ids.length > 1 ? `${ids.length} cards enter` : `${c?.name || 'A card'} enters`} tapped${c?.name === by ? '' : ` (${by})`}.` });
  }
  for (const { id, tapped } of entersTappedWhen(r.before, r.after, db)) if (tapped === null) await send({ t: 'NOTE', msg: `${r.after.cards[id].name} may enter tapped: check the card.` });
  // "As this enters, choose a creature type": the most common one on its side, until its player picks another.
  for (const { id, word } of choices(r.before, r.after, db)) {
    await send({ t: 'CHOOSE', ids: [id], word });
    toast(`${r.after.cards[id].name}: ${word[0].toUpperCase()}${word.slice(1)} chosen. Its menu changes it.`);
  }
  const sagas = lore(r.before, r.after, db);
  if (sagas.length) await send({ t: 'COUNTER', ids: sagas, d: 1, kind: 'generic' });
  for (const x of animated(store.state, db)) await send({ t: 'ANIMATE', ...x });
  let before = r.before;
  for (let round = 0; round < 20 && store.state; round++) {
    const cur = store.state;
    const { counters, die, unknown } = settleBoard(before, cur, db);
    if (!round) for (const id of unknown) {
      const c = cur.cards[id];
      if (c) toast(`${c.name} enters with +1/+1 counters the table can't count: add them with + or its menu.`);
    }
    if (!die.length && (round || !counters.length)) break;
    // Entry counters only for this player's own action: a later round may see cards other players just played.
    if (!round) for (const [id, n] of counters) await send({ t: 'COUNTER', ids: [id], d: n });
    if (die.length) await send({ t: 'SBA', ids: die });
    if (store.state === cur) break;                    // nothing changed (a room refused it): don't loop
    before = cur;
  }
  if (byHand && startsRun(a)) {                         // what resolves from the stack isn't clicked in: no waiting
    const x = steps.shift();
    if (run && !sameRun(a, run.a)) endRun();
    run = addToRun(run, x);
    clearTimeout(runTimer); runTimer = setTimeout(endRun, RUN_MS);
  }
  await noteTriggers(steps);
  return r;
}
export function undo() {
  dropRun();
  // Offline, Undo may cancel the Horde's turn while it waits for Continue (online the server refuses it mid-turn).
  if (store.busy && !(revealPending() && !store.online)) return;
  if (store.online) { if (store.online.canUndo) store.net.send({ t: 'undo' }); return; }
  if (!store.history.length) return;
  const prev = store.state;
  store.state = store.history.pop();
  localStorage.setItem(SAVE, JSON.stringify(store.state));
  renderAll(prev);
}
