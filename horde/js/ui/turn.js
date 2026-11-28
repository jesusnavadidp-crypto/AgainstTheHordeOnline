// The Horde's turn sequence, combat and the primary button.
import { canAttack } from '../game.js';
import { db } from '../scryfall.js';
import { hasKw } from '../rules.js';
import { $, wait } from './dom.js';
import { store } from './store.js';
import { dispatch, step } from './dispatch.js';
import { combatHits, hordeStalled, renderAll } from './render.js';
import { banner, strikeAnimation } from './fx.js';
import { madeTokenRefs, openTokens } from './panels.js';
import { survivorAttack, survivorAttackers } from './dock.js';

/* =================== the Horde's turn =================== */
const INTERRUPTED = new Error('interrupted');
// Like step(), but stops the sequence if the action was lost (disconnect, rejoin, rejected).
async function go(a, checkpoint = false) {
  const r = await dispatch(a, checkpoint);
  if (!r.before) throw INTERRUPTED;
  return r;
}

// Runs the Horde's turn. With resume=true it picks up a turn that stopped halfway
// (the player driving it disconnected or refreshed).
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
      if (store.state.zones.hand.length || store.state.zones.graveyard.some(id => store.state.cards[id].flashback)) {
        await go({ t: 'GATHER_CASTS' });
        await wait(700);
      }
    }
    const isToken = id => store.state.cards[id]?.token;
    let done = resume ? store.state.zones.reveal.filter(id => !isToken(id)).length : 0;   // non-token reveals so far
    for (let d = done; d < store.state.opts.draws; d++) {
      while (store.state.zones.library.length) {
        await go({ t: 'REVEAL' });
        await wait(store.state.zones.reveal.length > 6 ? 200 : 380);
        if (!isToken(store.state.zones.reveal.at(-1))) break;
      }
    }
    await wait(700);
    await go({ t: 'CAST_REVEALED' });
    await wait(650);
    if (store.state.phase !== 'horde') return;
    if (store.state.zones.stack.length) await go({ t: 'PHASE', phase: 'resolve', from: 'horde' });
    else await enterMain('horde');
  } catch (err) {
    if (err !== INTERRUPTED) throw err;
  } finally { store.busy = false; renderAll(store.state); }
}

// Pause after casting so the Survivors can apply what the new cards do
// (tokens, counters, anthems) before the Horde attacks.
export async function enterMain(from = store.state.phase) {
  const r = await step({ t: 'PHASE', phase: 'main', from });
  if (r.before?.phase === from && madeTokenRefs().length) openTokens();
}

async function beginCombat() {
  const ids = store.state.zones.battlefield.filter(id => canAttack(store.state, store.state.cards[id]));
  const tap = ids.filter(id => !hasKw(db, store.state.cards[id], 'vigilance'));
  const r = await step({ t: 'BEGIN_COMBAT', ids, tap });
  if (ids.length && r.before?.phase !== 'combat') banner('THE HORDE ATTACKS');
}

export async function primary() {
  if (store.busy || !store.state) return;
  const p = store.state.phase;
  if (p === 'survivors' && survivorAttackers().length) { await survivorAttack(); return; }
  if (p === 'setup' || p === 'survivors') {
    store.busy = true;
    let r;
    try { r = await dispatch({ t: 'END_SURVIVOR_TURN', setupLeft: store.state.setupLeft }); } finally { store.busy = false; renderAll(store.state); }
    if (r.before?.phase !== p || r.before.setupLeft !== store.state.setupLeft + (p === 'setup' ? 1 : 0)) return; // someone else pressed it first
    if (store.state.phase === 'horde-ready') hordeTurn();
    else banner(`SETUP TURN ${4 - store.state.setupLeft}`);
  }
  else if (p === 'horde-ready') hordeTurn();
  else if (p === 'horde' && hordeStalled()) hordeTurn(true);
  else if (p === 'resolve' && !store.state.zones.stack.length) enterMain('resolve');
  else if (p === 'main') { $('#drawer-tokens').classList.remove('on'); beginCombat(); }
  else if (p === 'combat') resolveCombat();
}
$('#btn-primary').addEventListener('click', primary);

async function resolveCombat() {
  if (store.busy) return;
  const hits = combatHits();
  store.busy = true;
  hits.kill = hits.kill || []; hits.counters = hits.counters || [];
  renderAll(store.state);
  await strikeAnimation();
  try { await dispatch({ t: 'END_COMBAT', damage: hits.damage, poison: hits.poison, kill: hits.kill, counters: hits.counters }); } finally { store.busy = false; renderAll(store.state); }
}
