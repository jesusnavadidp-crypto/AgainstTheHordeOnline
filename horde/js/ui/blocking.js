// Choosing blockers and attackers on the table itself: click a Horde attacker, then each of your creatures that blocks it, or
// one of the Survivors' attackers, then the Horde's blockers (anyone chooses for the Horde)
// (again to take it back). Every click is an ordinary BLOCK action, so a room sees it happen and Undo works.
// Also lights up the creatures a click would pick, for blocks and for your own attack. Rules: blockrules.js (pure, tested).
import { db } from '../scryfall.js';
import { blockersOf, openBlocks, survivorsTurn } from '../game.js';
import { kwOn, survivorCanAttack } from '../rules.js';
import { $ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { renderAll } from './render.js';
import { toast } from './fx.js';
import { blockText, canBlock, canPick, pickFrom, toggleBlock } from './blockrules.js';

let target = null;                    // the attacker blockers are being chosen for
const attacker = () => { const c = store.state?.cards[target]; return c && canBlock(store.state, c) ? c : null; };
// The side that blocks attacker `a`: you, or the Horde (null); and its battlefield.
const sideOf = a => (a.owner ? null : mySeat());
const boardOf = side => (side ? store.state.seats?.[side]?.zones : store.state.zones)?.battlefield || [];
export const choosingBlock = () => target != null;

/** "Block" on an attacker: start choosing its blockers (on the same one again: done). With no creature free it is
 * just marked as blocked; `add` (from a blocked one's menu) says so instead. */
export function chooseBlocker(id, { add = false } = {}) {
  const s = store.state, a = s.cards[id], side = sideOf(a);
  if (!canBlock(s, a)) return;
  if (target === id) { stopBlocking(); return; }
  const free = boardOf(side).some(i => canPick(s.cards[i], id, side));
  if (!free) {
    if (add || blockersOf(a).length) toast(side ? 'You have no free creature to block with.' : 'The Horde has no free creature to block with.');
    else dispatch({ t: 'BLOCK', ids: [id], v: true });
    return;
  }
  target = id;
  if (side && store.viewSeat !== side) { store.viewSeat = side; renderAll(s); } else paintPicks();
}
export function stopBlocking() { if (target == null) return; target = null; paintPicks(); }

/** A click on a card while choosing: true when it was one of the blocking side's creatures. It goes on the attacker or comes off it; one
 * that can't block says why, rather than tapping or untapping. */
export function blockClick(ids) {
  const a = attacker();
  if (!a) return false;
  const s = store.state, side = sideOf(a), c = s.cards[ids[0]], b = pickFrom(ids.map(i => s.cards[i]), target, side);
  if (b == null) {
    if (!c?.creature || (c.owner || null) !== side || !boardOf(side).includes(c.id)) return false;
    toast(c.blocking ? `${c.name} already blocks ${s.cards[c.blocking]?.name || 'another attacker'}.` : `${c.name} is tapped: it can't block.`);
    return true;
  }
  dispatch(toggleBlock(a, b));
  return true;
}

/** Before combat damage: makes the blocks chosen since the last time final (BLOCKERS), which may set abilities off. Returns 'wait'
 * when those must resolve first, 'done', or 'none' when there was nothing to confirm. */
export async function confirmBlocks(undoable = true) {
  stopBlocking();
  if (!openBlocks(store.state)) return 'none';
  store.busy = true;
  let r;
  try { r = await dispatch({ t: 'BLOCKERS' }, undoable); } finally { store.busy = false; renderAll(store.state); }
  return !r.before || store.state.stack.length ? 'wait' : 'done';
}

/** One of your creatures a click sends to attack the Horde or brings back: in the Survivors' combat step. */
export const attackClicks = c => !!c?.creature && c.owner === mySeat() && survivorsTurn(store.state) && store.state.step === 'combat'
  && (c.attacking || survivorCanAttack(store.state, db, c));

/** After every render: what a click would pick, and the bar that says what is being chosen. */
export function paintPicks() {
  const s = store.state;
  if (target != null && !attacker()) target = null;
  const a = attacker(), side = a && sideOf(a);
  for (const el of document.querySelectorAll('#attack-lane .card, .dock-board .card')) el.classList.toggle('block-target', !!a && !!el._ids?.includes(target));
  for (const el of document.querySelectorAll('.dock-board .card, #bf-creatures .card')) {
    const cs = (el._ids || []).map(i => s.cards[i]).filter(Boolean);
    el.classList.toggle('can-pick', a ? cs.some(c => canPick(c, target, side)) : cs.some(c => attackClicks(c) && !c.attacking));
  }
  document.body.classList.toggle('choosing-block', !!a);
  document.body.classList.toggle('horde-blocks', !!a?.owner);
  $('#block-bar').hidden = !a;
  if (!a) return;
  const low = kwOn(s, db, a, 'flying') ? blockersOf(a).map(i => s.cards[i]).filter(c => c && !kwOn(s, db, c, 'flying') && !kwOn(s, db, c, 'reach')) : [];
  $('#bb-text').textContent = blockText(a, kwOn(s, db, a, 'menace'), low.map(c => c.name));
  $('#bb-mark').hidden = a.blocked;
}
$('#bb-mark').addEventListener('click', () => { const a = attacker(); if (a) dispatch({ t: 'BLOCK', ids: [a.id], v: true }); stopBlocking(); });
$('#bb-done').addEventListener('click', stopBlocking);
