// Choosing blockers and attackers on the table itself: click a Horde attacker, then each of your creatures that blocks it
// (again to take it back). Every click is an ordinary BLOCK action, so a room sees it happen and Undo works.
// Also lights up the creatures a click would pick, for blocks and for your own attack. Rules: blockrules.js (pure, tested).
import { db } from '../scryfall.js';
import { blockersOf, survivorsTurn } from '../game.js';
import { kwOn, survivorCanAttack } from '../rules.js';
import { $ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { renderAll } from './render.js';
import { toast } from './fx.js';
import { blockText, canPick, pickFrom, toggleBlock } from './blockrules.js';

let target = null;                    // the attacker blockers are being chosen for
const attacker = () => { const c = store.state?.cards[target]; return store.state?.phase === 'combat' && c?.attacking && !c.owner ? c : null; };
export const choosingBlock = () => target != null;

/** "Block" on a Horde attacker: start choosing its blockers (on the same one again: done). With no creature free it is
 * just marked as blocked; `add` (from a blocked one's menu) says so instead. */
export function chooseBlocker(id, { add = false } = {}) {
  const s = store.state, me = mySeat(), a = s.cards[id];
  if (target === id) { stopBlocking(); return; }
  const free = (s.seats?.[me]?.zones.battlefield || []).some(i => canPick(s.cards[i], id, me));
  if (!free) {
    if (add || blockersOf(a).length) toast('You have no free creature to block with.');
    else dispatch({ t: 'BLOCK', ids: [id], v: true });
    return;
  }
  target = id;
  if (store.viewSeat !== me) { store.viewSeat = me; renderAll(s); } else paintPicks();
}
export function stopBlocking() { if (target == null) return; target = null; paintPicks(); }

/** A click on a card while choosing: true when it was one of your creatures. It goes on the attacker or comes off it; one
 * that can't block says why, rather than tapping or untapping. */
export function blockClick(ids) {
  const a = attacker();
  if (!a) return false;
  const s = store.state, me = mySeat(), c = s.cards[ids[0]], b = pickFrom(ids.map(i => s.cards[i]), target, me);
  if (b == null) {
    if (!c?.creature || c.owner !== me || !s.seats?.[me]?.zones.battlefield.includes(c.id)) return false;
    toast(c.blocking ? `${c.name} already blocks ${s.cards[c.blocking]?.name || 'another attacker'}.` : `${c.name} is tapped: it can't block.`);
    return true;
  }
  dispatch(toggleBlock(a, b));
  return true;
}

/** One of your creatures a click sends to attack the Horde or brings back: in the Survivors' combat step. */
export const attackClicks = c => !!c?.creature && c.owner === mySeat() && survivorsTurn(store.state) && store.state.step === 'combat'
  && (c.attacking || survivorCanAttack(store.state, db, c));

/** After every render: what a click would pick, and the bar that says what is being chosen. */
export function paintPicks() {
  const s = store.state, me = mySeat();
  if (target != null && !attacker()) target = null;
  const a = attacker();
  for (const el of document.querySelectorAll('#attack-lane .card')) el.classList.toggle('block-target', !!a && !!el._ids?.includes(target));
  for (const el of document.querySelectorAll('.dock-board .card')) {
    const cs = (el._ids || []).map(i => s.cards[i]).filter(Boolean);
    el.classList.toggle('can-pick', a ? cs.some(c => canPick(c, target, me)) : cs.some(c => attackClicks(c) && !c.attacking));
  }
  document.body.classList.toggle('choosing-block', !!a);
  $('#block-bar').hidden = !a;
  if (!a) return;
  const low = kwOn(s, db, a, 'flying') ? blockersOf(a).map(i => s.cards[i]).filter(c => c && !kwOn(s, db, c, 'flying') && !kwOn(s, db, c, 'reach')) : [];
  $('#bb-text').textContent = blockText(a, kwOn(s, db, a, 'menace'), low.map(c => c.name));
  $('#bb-mark').hidden = a.blocked;
}
$('#bb-mark').addEventListener('click', () => { const a = attacker(); if (a) dispatch({ t: 'BLOCK', ids: [a.id], v: true }); stopBlocking(); });
$('#bb-done').addEventListener('click', stopBlocking);
