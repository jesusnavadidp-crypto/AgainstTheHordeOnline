// Resolving the stack: the top one's next step, again and again, until it's done (what comes next: effects/resolve.js). What a
// player chose on the screen is kept here until the first step sends it with the game. The tab that shows it: todo.js.
import { db, ensure } from '../scryfall.js';
import { topOf } from '../stack.js';
import { nextStep, pickToken, planLine } from '../effects.js';
import { mySeat, store } from './store.js';
import { dispatch, era } from './dispatch.js';
import { toast } from './fx.js';
import { findToken, runAbility } from './abilitymenu.js';
import { afterResolve } from './cards.js';
import { renderAll } from './render.js';
import { mayAct, pruneChoices, resolvable } from './todorules.js';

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

// The token's card data, loaded: from the card's related tokens, else a search.
async function tokenRef(item, st) {
  await ensure(db[item.ref]?.parts || []).catch(() => {});
  return pickToken(store.state, db, item, st) || (await findToken(st.name, st.p, st.t))?.id || null;
}

/** Resolves the one with this id if it's the top one, up to its end or to a choice a player must make first. Returns whether it's
 *  done. `byHand`: a player pressed it, so it is an undo step of its own. */
export async function resolve(id, byHand = true) {
  if (working || store.busy || !resolvable(store.state)) return false;
  working = true;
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
        const ref = await tokenRef(item, next.step).catch(() => null);
        if (!ref) { toast(`Couldn't load the ${next.step.name || 'token'}: check the connection.`); return false; }
        choiceOf(id).refs[next.key] = ref;
        continue;
      }
      if (next.ask) {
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
