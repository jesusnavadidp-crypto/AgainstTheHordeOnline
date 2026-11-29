// Applying actions: offline straight to the reducer (with an undo stack), online through the room server.
import { reduce } from '../game.js';
import { validAction } from '../actions.js';
import { SAVE, store } from './store.js';
import { pending } from './room.js';
import { renderAll } from './render.js';
import { revealPending } from './reveal.js';

/* =================== state plumbing =================== */
let nonceN = 0;
// Apply an action. Offline it applies at once; in a room it goes to the server,
// which sends it back to everyone. Resolves with { before } = the state it was applied to.
export function dispatch(a, undoable = true) {
  if (!store.state) return Promise.resolve({ before: null });
  if (store.online) {
    const nonce = `${store.online.me.id}:${++nonceN}`;
    return new Promise(res => { pending.set(nonce, res); store.net.send({ t: 'act', a, checkpoint: undoable, nonce }); });
  }
  // A room server would reject this action: flag it here, so it shows up when testing solo too.
  if (!validAction(a)) console.error('This action would be rejected online:', a);
  if (undoable) { store.history.push(store.state); if (store.history.length > 100) store.history.shift(); }
  const prev = store.state;
  store.state = reduce(store.state, a);
  try { localStorage.setItem(SAVE, JSON.stringify(store.state)); } catch {}
  renderAll(prev);
  return Promise.resolve({ before: prev });
}
export const step = a => dispatch(a, false);
export function undo() {
  // Offline, Undo may cancel the Horde's turn while it waits for Continue (online the server refuses it mid-turn).
  if (store.busy && !(revealPending() && !store.online)) return;
  if (store.online) { if (store.online.canUndo) store.net.send({ t: 'undo' }); return; }
  if (!store.history.length) return;
  const prev = store.state;
  store.state = store.history.pop();
  localStorage.setItem(SAVE, JSON.stringify(store.state));
  renderAll(prev);
}
