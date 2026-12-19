// Your hand's carousel, in the browser: puts `.hov` on the one big card (handrules.js picks it from the
// pointer and the cards' resting slots), and says which card a click, drag, key or menu on the hand means.
import { $ } from './dom.js';
import { store } from './store.js';
import { bigBox, handZone, nudge, slotAt } from './handrules.js';

let ptr = null, hov = null, touch = false;
function set(card) {
  if (card === hov) return;
  hov?.classList.remove('hov');
  hov = card;
  if (!card) return;
  // Touch: the big card of one at the edge would be cut off by the screen.
  const row = $('#seat-hand'), o = card.offsetParent?.getBoundingClientRect() || { left: 0, top: 0 }, left = o.left + card.offsetLeft, hz = parseFloat(getComputedStyle(row).getPropertyValue('--hz')) || 2.6;
  card.style.setProperty('--nudge', (touch ? Math.round(nudge(left + card.offsetWidth / 2, card.offsetWidth * hz, innerWidth)) : 0) + 'px');
  // (And its name must not go under the top bar, when it grows from the upper of two rows.)
  const top = bigBox({ left, width: card.offsetWidth, top: o.top + card.offsetTop, height: card.offsetHeight }, hz).top, bar = $('.topbar').offsetHeight + 8;
  card.style.setProperty('--nudge-y', (touch ? Math.round(Math.max(0, bar - top)) : 0) + 'px');
  card.classList.add('hov');
}
/** The enlarged hand card, if any. */
export const hovCard = () => (hov?.isConnected && hov.classList.contains('hov') ? hov : null);
/** The card a press or key on `el` (inside the hand) means: the enlarged one, not a neighbour sliding past. */
export const handCardFor = el => (el?.closest?.('#seat-hand') ? hovCard() : null);

/** Choose the enlarged card again from the last pointer position (after a move, a render or a resize). */
export function refreshHand() {
  if (touch) return;
  const row = $('#seat-hand');
  if (!ptr || store.drag?.started || document.body.classList.contains('dragging') || !row?.children.length) return set(null);
  const cards = [...row.children].filter(c => c.classList.contains('card'));
  const op = cards[0]?.offsetParent;
  if (!op) return set(null);
  // offsetLeft and offsetWidth ignore transforms: they're the resting places.
  const o = op.getBoundingClientRect(), ox = o.left + op.clientLeft, oy = o.top + op.clientTop;
  const boxes = cards.map(c => ({ left: c.offsetLeft + ox, width: c.offsetWidth, top: c.offsetTop + oy, height: c.offsetHeight }));
  const rr = row.getBoundingClientRect();
  const rowBox = { left: boxes[0].left, right: boxes.at(-1).left + boxes.at(-1).width, top: rr.top, bottom: rr.bottom };
  const cur = hovCard(), hz = parseFloat(getComputedStyle(row).getPropertyValue('--hz')) || 2.6;
  const at = cur && cards.includes(cur) ? bigBox(boxes[cards.indexOf(cur)], hz) : null;
  const zone = handZone(ptr[0], ptr[1], rowBox, at);
  if (zone === 'keep') return;
  // Something over the hand (a menu, the viewer) takes the pointer: nothing is enlarged.
  if (zone === 'pick' && !document.elementFromPoint(ptr[0], ptr[1])?.closest('.seat-hand-wrap')) return set(null);
  set(zone === 'pick' ? cards[slotAt(ptr[0], boxes)] : null);
}

// Mouse and pen follow the pointer; touch keeps the old way: a tap on a hand card enlarges it until a tap elsewhere.
document.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') return;
  touch = false;
  ptr = [e.clientX, e.clientY];
  refreshHand();
}, { passive: true, capture: true });
document.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch') return;
  touch = true; ptr = null;
  set(e.target instanceof Element ? e.target.closest('#seat-hand .card') : null);
}, { passive: true, capture: true });
document.documentElement.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { ptr = null; refreshHand(); } });
