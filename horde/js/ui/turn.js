// The Horde's turn sequence, combat and the primary button.
import { db } from '../scryfall.js';
import { survivorsTurn } from '../game.js';
import { attackTaps, handsOver, hordeAttackers } from '../rules.js';
import { $, wait } from './dom.js';
import { mySeat, store } from './store.js';
import { discardDown } from './mydeck.js';
import { dispatch, step } from './dispatch.js';
import { combatHits, hordeStalled, renderAll } from './render.js';
import { banner, strikeAnimation, toast } from './fx.js';
import { madeTokenRefs, openTokens } from './panels.js';
import { closeAutoPanel } from './sidepanel.js';
import { stackGo, todoCount } from './todo.js';
import { resolvable } from './todorules.js';
import { survivorAttack, survivorAttackers, survivorDamage, survivorHasCreature } from './dock.js';
import { clickable, survivorPrimary } from './phaserules.js';
import { mine } from './stack.js';
import { confirmBlocks } from './blocking.js';
import { afterResolve } from './cards.js';
import { afterContinue, continueReveal, revealAck, revealPending } from './reveal.js';

/* =================== the Horde's turn =================== */
// The turn waits for the stack to empty: in this phase this player's tab goes on with it then.
let goOn = null;
/** After every change (todo.js): goes on with the turn once nothing is left on the stack. */
export function afterStack() {
  const s = store.state;
  if (!goOn || (s.phase === goOn && (s.stack.length || store.busy))) return;
  const at = goOn;
  goOn = null;
  if (s.phase === at) setTimeout(() => { if (store.state?.phase === at && !store.state.stack.length) hordeTurn(at === 'horde'); }, 450);
}
const INTERRUPTED = new Error('interrupted');
// Like step(), but stops the sequence if the action was lost (disconnect, rejoin, rejected).
async function go(a, checkpoint = false) {
  const r = await dispatch(a, checkpoint);
  if (!r.before) throw INTERRUPTED;
  return r;
}

// Runs the Horde's turn. With resume=true it picks up a turn that stopped halfway
// (the player driving it disconnected or refreshed).
// Each revealed card is shown big until a player (anyone, in a room) presses Continue.
async function seen() {
  if (!await revealAck()) throw INTERRUPTED;
  await afterContinue();
}

async function hordeTurn(resume = false) {
  if (store.busy) return;
  store.busy = true;
  renderAll(store.state);
  try {
    if (!resume) {
      const r = await go({ t: 'START_HORDE_TURN' }, true);    // one undo step for the whole turn
      if (r.before.phase !== 'horde-ready') return;            // someone else already started it
      banner(`HORDE TURN ${store.state.turn}`);
      await wait(1000);
      // What its upkeep set off comes before any card: the turn goes on when the stack is empty (afterStack).
      if (store.state.stack.length) { goOn = 'horde'; return; }
    } else await seen();            // a card revealed before the stall may still wait for Continue
    if (!store.state.zones.reveal.length && (store.state.zones.hand.length || store.state.zones.graveyard.some(id => store.state.cards[id].flashback))) {
      await go({ t: 'GATHER_CASTS' });
      await seen();
    }
    const isToken = id => store.state.cards[id]?.token;
    // Reveals from the library so far (not tokens, nor the cards recast from the hand or graveyard).
    const fromLibrary = id => { const c = store.state.cards[id]; return !c.token && !c.castFromGy && !c.castFromHand; };
    let done = resume ? store.state.zones.reveal.filter(fromLibrary).length : 0;
    for (let d = done; d < store.state.opts.draws; d++) {
      while (store.state.zones.library.length) {
        await go({ t: 'REVEAL' });
        await seen();
        if (!isToken(store.state.zones.reveal.at(-1))) break;
      }
    }
    await wait(600);
    await go({ t: 'CAST_REVEALED' });
    await wait(650);
    if (store.state.phase !== 'horde') return;
    if (store.state.stack.length) { await go({ t: 'PHASE', phase: 'resolve', from: 'horde' }); afterResolve(); }
    else await enterMain('horde');
  } catch (err) {
    if (err !== INTERRUPTED) throw err;
  } finally { store.busy = false; renderAll(store.state); }
}

// Pause after casting so the Survivors can apply what the new cards do
// (tokens, counters, anthems) before the Horde attacks.
export async function enterMain(from = store.state.phase) {
  const r = await step({ t: 'PHASE', phase: 'main', from });
  if (r.before?.phase === from && madeTokenRefs().length && !todoCount()) openTokens('horde', 'auto');
}

async function beginCombat() {
  const ids = hordeAttackers(store.state, db);
  const r = await step({ t: 'BEGIN_COMBAT', ids, tap: attackTaps(store.state, db, ids) });
  if (ids.length && r.before?.phase !== 'combat') banner('THE HORDE ATTACKS');
}

// End the Survivors' turn (or a setup turn), from any step, attackers marked or not. A hand over its limit waits in the
// 'end' step until its player discards (mydeck.js); once there, another player may go on without them.
export async function endTurn() {
  if (store.busy) return;
  const over = handsOver(store.state, db), mine = over.find(x => x.seat === mySeat()), waiting = store.state.step === 'end';
  if (over.length && (mine || !waiting)) {
    if (mine) store.viewSeat = mySeat();
    if (!waiting) { await step({ t: 'STEP', step: 'end', from: store.state.step || 'main1' }); return; }
    if (store.mullPick?.size === mine.n) await discardDown();
    else toast(`Choose ${mine.n} card${mine.n > 1 ? 's' : ''} in your hand to discard.`);
    return;
  }
  const p = store.state.phase;
  store.busy = true;
  let r;
  try { r = await dispatch({ t: 'END_SURVIVOR_TURN', setupLeft: store.state.setupLeft }); } finally { store.busy = false; renderAll(store.state); }
  if (r.before?.phase !== p || r.before.setupLeft !== store.state.setupLeft + (p === 'setup' ? 1 : 0)) return; // someone else pressed it first
  if (store.state.phase === 'horde-ready') { if (store.state.stack.length) goOn = 'horde-ready'; else hordeTurn(); }      // the end step's triggers first
  else banner(`SETUP TURN ${4 - store.state.setupLeft}`);
}

// A click on a step of the phase bar: the Horde's steps and End do what the primary button does now.
export async function goStep(id) {
  const s = store.state;
  if (s && resolvable(s) && s.stack.some(mine)) { toast('Resolve or skip what is on the stack first.'); return; }
  if (!s || !clickable(s, store.busy, revealPending(s)).has(id)) return;
  if (s.step === 'blocks') await primary();                   // main 2 comes after the damage
  else if (id === 'end' && survivorsTurn(s)) await endTurn();
  else if (survivorsTurn(s)) await step({ t: 'STEP', step: id, from: s.step || 'main1' });
  else await primary();
}

export async function primary() {
  if (revealPending()) { continueReveal(); return; }
  if (store.busy || !store.state) return;
  if (resolvable(store.state)) { stackGo(); return; }
  const p = store.state.phase;
  if (survivorsTurn(store.state)) {
    const k = survivorPrimary(store.state.step, survivorAttackers().length, survivorHasCreature());
    if (k === 'attack') await survivorAttack();
    else if (k === 'damage') await survivorDamage();
    else if (k === 'end') await endTurn();
    else await step({ t: 'STEP', step: k, from: store.state.step || 'main1' });
    return;
  }
  if (p === 'horde-ready') hordeTurn();
  else if (p === 'horde' && hordeStalled()) hordeTurn(true);
  else if (p === 'resolve') enterMain('resolve');
  else if (p === 'main') { closeAutoPanel(); beginCombat(); }
  else if (p === 'combat') resolveCombat();
}
$('#btn-primary').addEventListener('click', primary);

async function resolveCombat() {
  if (store.busy) return;
  const blocks = await confirmBlocks();                       // what blocking sets off resolves before the damage
  if (blocks === 'wait' || store.state.phase !== 'combat') return;
  const hits = combatHits();
  store.busy = true;
  hits.kill = hits.kill || []; hits.counters = hits.counters || [];
  renderAll(store.state);
  try {
    await strikeAnimation(hits);
    await dispatch({ t: 'END_COMBAT', damage: hits.damage, poison: hits.poison, kill: hits.kill, counters: hits.counters, ...(hits.gain && { gain: hits.gain }) }, blocks !== 'done');
    if (store.state.phase === 'survivors') banner("SURVIVORS' TURN");
  } finally { store.busy = false; store.counting = null; renderAll(store.state); }
}
