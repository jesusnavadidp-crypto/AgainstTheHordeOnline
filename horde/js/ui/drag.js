// Drag and drop: moving cards between zones, boards and lanes, attaching, reordering.
import { db } from '../scryfall.js';
import { zoneOf } from '../game.js';
import { autoLane } from '../rules.js';
import { myDisplayName, mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { renderAll } from './render.js';
import { afterResolve, attachTo, cardMainAction, castIds, isAttachable, openCardMenu } from './cards.js';
import { closeMenu } from './menu.js';
import { mullBottom } from './mydeck.js';
import { hideZoom } from './zoom.js';
import { cardClick } from './showcard.js';
import { LONG_PRESS_MS } from './clickrules.js';

/* =================== drag & drop =================== */
document.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !store.state) return;
  const card = e.target.closest('.card');
  // A card's own controls (Block, Resolved…) do their own thing: no drag, no click action.
  if (!card || card.classList.contains('ghost') || e.target.closest('.act, button, input, .num-edit')) return;
  store.drag = { card, x: e.clientX, y: e.clientY, started: false, shift: e.shiftKey, menu: e.ctrlKey || e.metaKey, touch: e.pointerType === 'touch', t0: Date.now() };
  // A long press on touch (held still) opens the card's menu, as right click does.
  if (store.drag.touch) store.drag.lp = setTimeout(() => {
    const d = store.drag;
    if (d && !d.started && d.card === card) { d.menued = true; hideZoom(); openCardMenu(card, d.x, d.y); }
  }, LONG_PRESS_MS);
});
// The browser took the touch over (a scroll, its own long-press menu): no drag, no click.
document.addEventListener('pointercancel', () => {
  const d = store.drag;
  if (!d || d.started) return;
  clearTimeout(d.lp);
  store.drag = null;
});
document.addEventListener('pointermove', e => {
  if (!store.drag || store.drag.menued) return;            // a long press opened the menu: no drag now
  if (!store.drag.started) {
    if (Math.hypot(e.clientX - store.drag.x, e.clientY - store.drag.y) < 7) return;
    clearTimeout(store.drag.lp);
    if (store.busy || store.drag.card._ent.cont === 'reveal-lane') { store.drag = null; return; }
    startDrag();
  }
  const g = store.drag.ghost;
  g.style.left = e.clientX - store.drag.ox + 'px';
  g.style.top = e.clientY - store.drag.oy + 'px';
  const hot = dropTarget(e.clientX, e.clientY);
  if (hot !== store.drag.hot) { store.drag.hot?.classList.remove('drop-hot'); hot?.classList.add('drop-hot'); store.drag.hot = hot; }
});
function startDrag() {
  hideZoom(); closeMenu();
  const r = store.drag.card.getBoundingClientRect();
  const g = document.createElement('div');
  g.className = 'drag-ghost';
  g.style.width = r.width + 'px';
  const src = store.drag.card.querySelector('img')?.src;
  g.innerHTML = src ? `<img src="${src}" style="width:100%;border-radius:5px;display:block">` : `<div class="card" style="--cw:${r.width}px">${store.drag.card.innerHTML}</div>`;
  if (store.drag.card._ids.length > 1) g.insertAdjacentHTML('beforeend', `<div class="badge count" style="display:block">${store.drag.shift ? '×' + store.drag.card._ids.length : '×1'}</div>`);
  document.body.appendChild(g);
  store.drag.ghost = g; store.drag.ox = store.drag.x - r.left; store.drag.oy = store.drag.y - r.top;
  store.drag.started = true;
  store.drag.card.style.opacity = store.drag.card._ids.length > 1 && !store.drag.shift ? '' : '.3';
  document.body.classList.add('dragging');
}
function dropTarget(x, y) {
  const el = document.elementFromPoint(x, y);
  return el?.closest('[data-drop]') || null;
}
document.addEventListener('pointerup', e => {
  if (!store.drag) return;
  const d = store.drag;
  store.drag = null;
  clearTimeout(d.lp);
  if (!d.started) {
    if (d.menued) return;                                                    // a long press opened the menu
    if (d.menu) { openCardMenu(d.card, e.clientX, e.clientY); return; }      // Ctrl/⌘ click: the menu, as right click
    if (store.mullPick && d.card.parentElement?.id === 'seat-hand') {          // choosing cards for the bottom
      const id = d.card._ids[0], n = mullBottom(store.state.seats[mySeat()]);
      if (store.mullPick.has(id)) store.mullPick.delete(id); else if (store.mullPick.size < n) store.mullPick.add(id);
      renderAll(store.state);
      return;
    }
    // Left click: the card's main action, after the double-click window (a double click shows the card full screen instead).
    const { card, shift } = d, x = e.clientX, y = e.clientY;
    cardClick(card._ids[0], x, y, () => cardMainAction(card, x, y, shift));
    return;
  }
  // What's under the pointer, measured while the board still has its "dragging" layout
  // (empty lanes collapse once it ends, which moves everything).
  const onCard = document.elementFromPoint(e.clientX, e.clientY)?.closest('.card:not(.ghost)');
  const dropAt = dropTarget(e.clientX, e.clientY);
  document.body.classList.remove('dragging');
  d.hot?.classList.remove('drop-hot');
  const gr = d.ghost.getBoundingClientRect();
  d.ghost.remove();
  d.card.style.opacity = '';
  const moving = store.state.cards[d.card._ids[0]];
  if (onCard && onCard !== d.card && onCard._ids && isAttachable(moving)) {
    const host = store.state.cards[onCard._ids[0]];
    const fromZ = zoneOf(store.state, moving.id);
    if (host && zoneOf(store.state, host.id) === 'battlefield' && ['battlefield', 'hand', 'command'].includes(fromZ)) {
      (fromZ === 'battlefield' ? Promise.resolve() : castIds([moving.id])).then(() => attachTo(moving.id, host.id));
      return;
    }
  }
  const target = dropAt;
  if (!target) return;
  const to = target.dataset.drop.replace(/^s:/, '');   // dock zones are the shown player's zones
  const ids = d.shift ? d.card._ids : [d.card._ids[0]];
  const from = zoneOf(store.state, ids[0]);
  const c0 = store.state.cards[ids[0]];
  // Which side of the table it was dropped on: a Survivor's board, or the Horde's.
  const sideTo = target.dataset.drop.startsWith('s:') ? store.viewSeat || mySeat() : null, sideFrom = c0.owner || null;
  if (['battlefield', 'stolen'].includes(to) && (sideTo !== sideFrom || (to === 'stolen' && from !== 'stolen'))) {
    // Gain control of it (or hand it back), or exile it "for" yourself to play later.
    const go = () => dispatch({ t: 'TAKE', ids, seat: sideTo || undefined, to });
    if (sideTo && !store.state.seats?.[sideTo]) dispatch({ t: 'SEAT', seat: sideTo, name: myDisplayName() }, false).then(go); else go();
    return;
  }
  // Dropped on another card of the same battlefield: put it just before or after that card
  // (and in that card's lane on a Survivor board).
  const onOther = onCard && onCard !== d.card && onCard._ids && !onCard._ids.includes(ids[0]) ? store.state.cards[onCard._ids[0]] : null;
  if (onOther && from === 'battlefield' && to === 'battlefield' && zoneOf(store.state, onOther.id) === 'battlefield' && (onOther.owner || null) === sideFrom) {
    const r = onCard.getBoundingClientRect();
    dispatch({ t: 'ORDER', ids, target: onOther.id, after: e.clientX > r.left + r.width / 2 });
    const lane = onOther.owner ? onOther.lane || autoLane(db, onOther) : null;
    if (lane && lane !== (c0.lane || autoLane(db, c0))) dispatch({ t: 'LANE', ids, lane: lane === autoLane(db, c0) ? null : lane });
    return;
  }
  // Moved to another lane of your board: it stays there (null = the lane its type would pick anyway).
  const lk = target.dataset.lk;
  if (to === from) { if (to === 'battlefield' && lk && c0.owner && lk !== (c0.lane || autoLane(db, c0))) dispatch({ t: 'LANE', ids, lane: lk === autoLane(db, c0) ? null : lk }); return; }
  // Start the FLIP from where the card was dropped.
  if (ids.length === d.card._ids.length) {
    const cr = d.card.getBoundingClientRect();
    d.card.style.transform = `translate(${gr.left - cr.left}px, ${gr.top - cr.top}px)`;
  }
  (to === 'battlefield' && from !== 'battlefield' ? castIds(ids) : dispatch({ t: 'MOVE', ids, to, pos: 'top' })).then(afterResolve);
});
