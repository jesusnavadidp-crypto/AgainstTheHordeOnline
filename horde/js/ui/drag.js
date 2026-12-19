// Drag and drop: any card or pile onto any zone, pile or card. What a drop does is decided in
// droprules.js (pure, tested); this module turns presses into drags and the place under the pointer
// into a target. A press that moves less than DRAG_PX is a click: on a card, its main action.
// On touch, holding still for LONG_PRESS_MS opens the menu instead; moving first starts a drag.
//
// A drag carries a source that names its cards (`ids()`): a selected card carries the whole box
// selection (select.js), led by the card pressed, and starts with all of it. Piles lift their top N cards: N starts at the top bar's number (the
// Deal/Mill stepper), a stack of identical cards starts at 1 (shift: the whole stack), and while
// dragging the mouse wheel, + / − or a digit change N. The ghost shows ×N.
import { db } from '../scryfall.js';
import { myDisplayName, mySeat, store } from './store.js';
import { $ } from './dom.js';
import { dispatch } from './dispatch.js';
import { renderAll } from './render.js';
import { afterResolve, cardMainAction, castIds } from './cards.js';
import { openCardMenu } from './cardmenu.js';
import { closeMenu } from './menu.js';
import { pickCount } from './mydeck.js';
import { hideZoom } from './zoom.js';
import { cardClick } from './showcard.js';
import { toast } from './fx.js';
import { landAt } from '../view.js';
import { LONG_PRESS_MS } from './clickrules.js';
import { DRAG_PX, dropPlan, nextCount, pileSource } from './droprules.js';
import { selIds, toggleCard } from './select.js';
import { handCardFor } from './handhover.js';

/* =================== sources =================== */
// The Horde's piles are #pile-<zone>; a Survivor's carry data-pile="S:<seat>:<zone>".
const pileKey = el => el.dataset.pile || el.id.replace(/^pile-/, '');
function sourceAt(target) {
  if (target.closest('.act, button, input, .num-edit')) return null;     // a card's own controls do their own thing
  const card = handCardFor(target) || target.closest('.card');          // in the hand, the enlarged card, not a neighbour passing under the pointer
  if (card) return card.classList.contains('ghost') || !card._ids ? null : { kind: 'card', el: card };
  const v = target.closest('#viewer.on .vcard');
  if (v) return { kind: 'vcard', el: v, id: +v.dataset.id };
  const pile = target.closest('.pile[data-drop]');
  if (pile) return { kind: 'pile', el: pile, key: pileKey(pile) };
  return null;
}
// The cards it carries now, and how many it could carry.
function ids(d) {
  if (d.sel) return d.sel.slice(0, d.n);
  if (d.kind === 'card') return d.el._ids.slice(0, d.n);
  if (d.kind === 'vcard') return [d.id];
  return pileSource(store.state, d.key, d.n, mySeat())?.ids || [];
}
function maxOf(d) {
  if (d.sel) return d.sel.length;
  if (d.kind === 'card') return d.el._ids.length;
  if (d.kind === 'vcard') return 1;
  return pileSource(store.state, d.key, 1, mySeat())?.max || 0;
}
const topBarN = () => Math.max(1, Math.floor(+$('#dmg-num').value) || 1);

/* =================== targets =================== */
// A place to drop: the innermost [data-drop] (data-drop="s:<zone>" is the Survivor board the dock shows;
// "area:<n>" an area, "newarea" a board's "+ New area" strip),
// the lane, the library's top or bottom (the lower part of the pile), and a card on the battlefield.
function targetOf(el, x, y, onCard) {
  const raw = el.dataset.drop, seat = raw.startsWith('s:') ? store.viewSeat || mySeat() : null;
  const t = { seat, zone: raw.replace(/^s:/, ''), lane: el.dataset.lk || null };
  if (t.zone === 'library' && y != null) {
    const r = (el.querySelector('.pile-top') || el).getBoundingClientRect();
    t.pos = y > r.top + r.height * 0.62 ? 'bottom' : 'top';
  }
  // In a hand, between two cards or past the last one counts as next to the nearest.
  if (!onCard && t.zone === 'hand' && x != null) onCard = nearest([...el.querySelectorAll('.card:not(.ghost)')].filter(c => c._ids), x);
  if (onCard) { const r = onCard.getBoundingClientRect(); t.card = onCard._ids[0]; t.after = x > r.left + r.width / 2; }
  return t;
}
const middle = c => { const r = c.getBoundingClientRect(); return r.left + r.width / 2; };
const nearest = (cards, x) => cards.reduce((a, c) => (!a || Math.abs(middle(c) - x) < Math.abs(middle(a) - x) ? c : a), null);
function hitAt(x, y) {
  const under = document.elementFromPoint(x, y);
  const el = under?.closest('[data-drop]');
  if (!el) return null;
  const card = under.closest('.card:not(.ghost)');
  return { el, card: card?._ids && el.contains(card) ? card : null, t: targetOf(el, x, y, card?._ids && el.contains(card) ? card : null) };
}
const planFor = (d, t) => dropPlan(store.state, db, ids(d), t, mySeat());

/* =================== pointer =================== */
// A click right after a drag or a long press would open the pile or menu it started on: swallow it.
let swallowUntil = 0;
window.addEventListener('click', e => { if (performance.now() < swallowUntil) { e.stopPropagation(); e.preventDefault(); swallowUntil = 0; } }, true);
const swallowClick = () => { swallowUntil = performance.now() + 500; };

document.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !store.state || store.drag?.started || !(e.target instanceof Element)) return;
  const src = sourceAt(e.target);
  if (!src) return;
  const d = store.drag = { ...src, x: e.clientX, y: e.clientY, started: false, shift: e.shiftKey, menu: e.ctrlKey || e.metaKey, touch: e.pointerType === 'touch' };
  // A long press on touch (held still) opens the card's menu, as right click does; on a pile, what a click opens.
  if (d.touch && d.kind !== 'vcard') d.lp = setTimeout(() => {
    if (store.drag !== d || d.started) return;
    d.menued = true; hideZoom(); swallowClick();
    if (d.kind === 'card') openCardMenu(d.el, d.x, d.y);
    else d.el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: d.x, clientY: d.y }));
  }, LONG_PRESS_MS);
});
// The browser took the touch over (a scroll, its own menu): no drag, no click.
document.addEventListener('pointercancel', () => {
  const d = store.drag;
  if (!d) return;
  clearTimeout(d.lp);
  if (d.started) endDrag(d);
  store.drag = null;
});
document.addEventListener('pointermove', e => {
  const d = store.drag;
  if (!d || d.menued) return;                                   // a long press opened the menu: no drag now
  if (!d.started) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX) return;
    clearTimeout(d.lp);
    if (store.busy || (d.kind === 'card' && d.el._ent?.cont === 'reveal-lane') || !startDrag(d)) { store.drag = null; return; }
  }
  d.px = e.clientX; d.py = e.clientY;
  d.ghost.style.left = e.clientX - d.ox + 'px';
  d.ghost.style.top = e.clientY - d.oy + 'px';
  feedback(d);
});

function startDrag(d) {
  // A selected card: every selected card goes, the pressed one leading (it picks what the drop does).
  if (d.kind === 'card') { const sel = selIds(d.el._ids); if (sel !== d.el._ids) d.sel = sel; }
  d.max = maxOf(d);
  if (!d.max) return false;
  d.n = d.kind === 'pile' ? Math.min(topBarN(), d.max) : d.shift || d.sel ? d.max : 1;
  if (!ids(d).length) return false;
  hideZoom(); closeMenu();
  const face = d.kind === 'pile' ? d.el.querySelector('.pile-top') : d.el;
  const r = face.getBoundingClientRect();
  const w = Math.min(r.width, 140);
  const g = document.createElement('div');
  g.className = 'drag-ghost';
  g.style.width = w + 'px';
  g.innerHTML = `<div class="dg-card"></div><div class="badge count dg-n"></div><div class="dg-tip"></div>`;
  g.firstChild.appendChild(ghostFace(d, face));
  document.body.appendChild(g);
  // Grab the ghost where the card was grabbed (scaled down when the card was bigger, as viewer cards are).
  const k = w / r.width;
  Object.assign(d, { ghost: g, ox: (d.x - r.left) * k, oy: (d.y - r.top) * k, started: true, hot: null });
  if (d.kind === 'vcard') document.body.classList.add('dragging-out');
  d.els = d.sel ? [...document.querySelectorAll('.card.selected')] : [d.el];
  for (const el of d.els) el.classList.add('drag-src');
  document.body.classList.add('dragging');
  // Every place it may be dropped glows softly; the one under the pointer brightly.
  for (const el of document.querySelectorAll('[data-drop]')) el.classList.toggle('drop-ok', !!planFor(d, targetOf(el))?.ok);
  setCount(d, d.n);
  return true;
}
// What the ghost shows: the card's picture, a library's back (its cards stay hidden), a pile's top card.
function ghostFace(d, face) {
  if (d.kind === 'pile') {
    const wrap = document.createElement('div');
    wrap.className = 'pile';
    const top = face.cloneNode(true);
    top.querySelectorAll('.hp-num, .hp-flash').forEach(x => x.remove());
    wrap.appendChild(top);
    return wrap;
  }
  if (d.kind === 'vcard' || !d.el.classList.contains('facedown')) {
    const src = d.el.querySelector('img')?.src;
    if (src) { const img = document.createElement('img'); img.src = src; img.className = 'dg-img'; return img; }
  }
  // A face-down card shows its back; a card without a picture, its text frame.
  const c = document.createElement('div');
  c.className = 'card' + (d.el.classList.contains('facedown') ? ' facedown' : '');
  c.style.setProperty('--cw', '100%');
  c.innerHTML = d.el.querySelector('.tilt')?.outerHTML || '';
  return c;
}
// N changed (or the drag began): the ghost's ×N, how faded the source is, and the hint under the ghost.
function setCount(d, n) {
  d.n = n;
  const many = d.max > 1;
  d.ghost.classList.toggle('many', d.n > 1);
  const chip = d.ghost.querySelector('.dg-n');
  chip.hidden = !many;
  chip.textContent = '×' + d.n;
  if (d.kind === 'card') for (const el of d.els) el.style.opacity = d.n === d.max ? '.3' : '';
  if (d.px != null) feedback(d);
}
function feedback(d) {
  const hit = hitAt(d.px, d.py);
  const plan = hit && planFor(d, hit.t);
  // A card played onto a lane lands in its own lane, so that lane is the hot one.
  const lane = plan?.ok && plan.lane && hit.el.closest('.dock-board') ? document.querySelector(`.dock-board .lane[data-lk="${plan.lane}"]`) : null;
  const hot = plan ? lane || hit.el : null, card = plan?.ok && hit.t.card != null && /^(Attach|Move here)/.test(plan.label) ? hit.card : null;
  if (hot !== d.hot) d.hot?.classList.remove('drop-hot', 'drop-bad');
  hot?.classList.toggle('drop-hot', !!plan.ok);
  hot?.classList.toggle('drop-bad', !plan.ok);
  d.hot = hot;
  if (card !== d.hotCard) { d.hotCard?.classList.remove('drop-card'); card?.classList.add('drop-card'); d.hotCard = card; }
  const tip = d.ghost.querySelector('.dg-tip');
  tip.textContent = plan ? plan.ok ? plan.label : plan.why : '';
  tip.className = 'dg-tip' + (plan ? plan.ok ? ' ok' : ' bad' : '');
  // Kept on screen near the edges (it's centred under the ghost).
  tip.style.transform = '';
  const r = tip.getBoundingClientRect(), dx = Math.max(8 - r.left, 0) - Math.max(r.right - innerWidth + 8, 0);
  if (dx) tip.style.transform = `translateX(calc(-50% + ${dx}px))`;
}
function endDrag(d) {
  document.body.classList.remove('dragging', 'dragging-out');
  for (const el of document.querySelectorAll('.drop-ok, .drop-hot, .drop-bad, .drop-card')) el.classList.remove('drop-ok', 'drop-hot', 'drop-bad', 'drop-card');
  for (const el of d.els) { el.classList.remove('drag-src'); el.style.opacity = ''; }
  const r = d.ghost.getBoundingClientRect();
  d.ghost.remove();
  swallowClick();
  return r;
}

document.addEventListener('pointerup', e => {
  const d = store.drag;
  if (!d) return;
  store.drag = null;
  clearTimeout(d.lp);
  if (!d.started) {
    if (d.menued || d.kind !== 'card') return;                               // piles and viewer cards: their click handlers
    const card = d.el;
    // Shift or Ctrl/⌘ click on a battlefield card: in or out of the box selection (select.js).
    if ((d.shift || d.menu) && toggleCard(card)) return;
    if (d.menu) { openCardMenu(card, e.clientX, e.clientY); return; }      // Ctrl/⌘ click elsewhere: the menu, as right click
    if (store.mullPick && card.parentElement?.id === 'seat-hand') {          // choosing cards for the bottom, or to discard
      const id = card._ids[0], n = pickCount(store.state);
      if (store.mullPick.has(id)) store.mullPick.delete(id); else if (store.mullPick.size < n) store.mullPick.add(id);
      renderAll(store.state);
      return;
    }
    // Left click: the card's main action, after the double-click window (a double click shows the card full screen instead).
    const x = e.clientX, y = e.clientY;
    // On a phone a tap is also how you read a card: it doesn't play one from a hand you haven't kept yet.
    const reading = e.pointerType === 'touch' && card.parentElement?.id === 'seat-hand' && document.body.classList.contains('hand-choice');
    cardClick(card._ids[0], x, y, () => reading || cardMainAction(card, x, y));
    return;
  }
  // What's under the pointer, measured while the board still has its "dragging" layout
  // (empty lanes collapse once it ends, which moves everything).
  const hit = hitAt(e.clientX, e.clientY);
  const moving = ids(d), plan = hit && planFor(d, hit.t);
  const at = endDrag(d);
  if (!plan) return;
  if (!plan.ok) { toast(plan.why + '.'); return; }
  // The cards fly from where they were dropped. A pile drag uses up the top bar's number, as Deal and Mill do.
  landAt(moving, at);
  if (d.kind === 'pile' && d.n > 1) $('#dmg-num').value = 1;
  runPlan(plan);
});
// A plan's steps, in order, as one undo step (the first is undoable, the rest join it). Menus run
// drop plans too ("Move to area").
export async function runPlan(plan) {
  if (plan.needSeat) await dispatch({ t: 'SEAT', seat: plan.needSeat, name: myDisplayName() }, false);
  let first = true;
  for (const st of plan.steps) {
    if (!store.state) return;
    await (st.cast ? castIds(st.cast, first) : dispatch(st.a, first));
    first = false;
  }
  afterResolve();
  if (plan.note) toast(plan.note);
}

/* =================== the count while dragging =================== */
// The wheel (up: more) and + / − / ↑ / ↓ / a digit change N; Esc drops nothing. Other keys wait for the drop.
let wheelAcc = 0;
window.addEventListener('wheel', e => {
  const d = store.drag;
  if (!d?.started) return;
  e.preventDefault();
  wheelAcc += e.deltaMode ? e.deltaY * 40 : e.deltaY;
  while (Math.abs(wheelAcc) >= 60) {
    const s = Math.sign(wheelAcc);
    wheelAcc -= s * 60;
    setCount(d, nextCount(d.n, d.max, { d: -s }));
  }
}, { passive: false, capture: true });
window.addEventListener('keydown', e => {
  const d = store.drag;
  if (!d?.started || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape') { store.drag = null; endDrag(d); return; }
  if (['+', '=', 'ArrowUp', 'ArrowRight'].includes(e.key)) setCount(d, nextCount(d.n, d.max, { d: 1 }));
  else if (['-', 'ArrowDown', 'ArrowLeft'].includes(e.key)) setCount(d, nextCount(d.n, d.max, { d: -1 }));
  else if (/^[0-9]$/.test(e.key)) setCount(d, nextCount(d.n, d.max, { digit: +e.key }));
}, true);
