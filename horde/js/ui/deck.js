// The stack on the table (docs/STACK.md): a deck of cards over the seam between the boards. The next one to resolve is in front, with
// what it does and its choices beside it (todo.js: topHtml); the others peek out to its right, and open into a row to read or reorder
// them. Cards on the table are chosen by clicking them there. On a phone there's no room for it: the Stack tab does this.
import { db } from '../scryfall.js';
import { esc } from '../view.js';
import { started, topOf } from '../stack.js';
import { face } from '../rules.js';
import { WHENS, triggerOf } from '../triggers.js';
import { $, $$ } from './dom.js';
import { store } from './store.js';
import { dispatch } from './dispatch.js';
import { toast } from './fx.js';
import { choiceOf, mine, pauseAuto, quick, runningAll, waitingFor } from './stack.js';
import { orderKey, redraw, safeLine, stackOff, topHtml, undecided } from './todo.js';
import { causeText, deckPlaces, placeAt, reorderTo, togglePick } from './todorules.js';

export const wide = () => matchMedia('(min-width: 761px)').matches;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const MOST = 80;                    // cards drawn: more than this would only be slivers
const box = $('#stack-deck'), row = $('#dk-cards'), say = $('#dk-say');
const els = new Map();              // item id → its card
let open = false, hover = -1, dragging = false, lastSay = '', width = 0;
/** Whether the deck is on the table now. */
export const deckOn = () => box.classList.contains('on');
export const whyOf = item => causeText(WHENS[item.when] || item.when, (item.of || []).filter(id => !item.srcs.includes(id)).map(id => store.state.cards[id]?.name));

/* =================== drawing it =================== */
const list = () => [...store.state.stack].reverse().slice(0, MOST);
const mates = x => (mine(x) && !started(x) ? store.state.stack.filter(y => !started(y) && orderKey(y) === orderKey(x)) : []);

// A spell is its card; an ability only its text, in a frame of its own, so it's never taken for a permanent.
function cardEl(x) {
  const el = document.createElement('div'), d = face(db, { ref: x.ref, flipped: x.flipped }), src = x.srcs.find(id => store.state.cards[id]), spell = x.kind === 'spell' && d.img;
  const text = spell ? '' : (triggerOf(db, x)?.line || d.text || '').split('\n').join(' ');
  el.className = `dk-card vcard ${x.owner ? 'ours' : 'horde'}${spell ? ' spell' : ''}`;
  el.dataset.id = src ?? ''; el.dataset.item = x.id;
  el.innerHTML = `${spell ? `<img src="${esc(d.img)}" alt="" draggable="false">`
    : `<div class="dk-in"><b>${esc(x.name)}</b><i${d.art || d.img ? ` style="background-image:url('${esc(d.art || d.img)}')"` : ''}></i><small>${esc(WHENS[x.when] || 'Ability')}</small><p>${esc(text)}</p></div>`}
    <span class="dk-shade"></span><span class="dk-first"></span>`;
  return el;
}
// The biggest text size that fits each card.
function fit(cards) {
  let ps = cards.map(el => el.querySelector('.dk-in p')).filter(Boolean);
  for (const p of ps) p.className = '';
  for (const size of ['s', 'xs']) { ps = ps.filter(p => p.scrollHeight > p.clientHeight + 1); for (const p of ps) p.className = size; }
}
const rectOf = ids => { const el = $$('.table .card, .dock-board .card').find(c => c._ids?.some(id => ids.includes(id))); return el?.getBoundingClientRect(); };

/** After every change. `prev`: the state before it. */
export function renderDeck(prev) {
  const s = store.state, on = !!s && wide() && s.stack.length > 0 && !s.zones.reveal.length;
  if (dragging) return;
  box.classList.toggle('on', on);
  if (!on) { for (const el of els.values()) leave(el); els.clear(); open = false; hover = -1; lastSay = ''; paintTargets(); return; }
  const items = list(), top = items[0];
  if (items.length < 2) open = false;
  box.classList.toggle('open', open);
  seam();
  const gone = new Set(els.keys()), fresh = [];
  for (const x of items) {
    gone.delete(x.id);
    if (!els.has(x.id)) { const el = cardEl(x); els.set(x.id, el); row.append(el); fresh.push([x, el]); }
  }
  fit(width === innerWidth ? fresh.map(f => f[1]) : [...els.values()]); width = innerWidth;
  for (const id of gone) { leave(els.get(id), prev); els.delete(id); }
  lay();
  // New ones come out of their card on the table. Not when there are many, or no time.
  if (!quick && !calm.matches) for (const [x, el] of fresh.slice(0, 8)) arrive(el, rectOf(x.srcs));
  const html = topHtml([top], stackOff(), '', true);
  if (html !== lastSay) say.innerHTML = lastSay = html;
  box.classList.toggle('horde', !top.owner);
  paintTargets();
}
function arrive(el, from) {
  const to = el.getBoundingClientRect();
  if (!to.width) return;
  el.animate(from?.width ? [{ translate: `${from.left - to.left}px ${from.top - to.top}px`, scale: from.width / to.width, transformOrigin: '0 0' }, { translate: '0 0', scale: 1, transformOrigin: '0 0' }]
    : [{ opacity: 0, scale: .8 }, { opacity: 1, scale: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.9,.25,1)' });
}
// One that resolved or left: it fades where it was.
function leave(el) {
  if (quick || calm.matches || !deckOn() && !el.isConnected) { el.remove(); return; }
  el.classList.add('gone');
  el.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 1.1 }], { duration: 200, easing: 'ease-out', fill: 'forwards' }).finished.finally(() => el.remove());
}
// Over the seam between the boards, starting right of the Survivors' life, which must stay in sight. Open, it takes the whole width.
function seam() {
  const t = $('.table').getBoundingClientRect(), right = innerWidth - t.right, life = $('#survivor-life').getBoundingClientRect();
  const beside = Math.abs(life.top + life.height / 2 - t.bottom) < 120 ? life.right - t.left : t.width * .4;
  box.style.setProperty('--dk-x', Math.round(beside) + 'px');
  box.style.setProperty('--dk-left', Math.round(t.left) + 'px');
  box.style.setProperty('--dk-y', Math.round(t.bottom) + 'px');
  box.style.setProperty('--dk-right', Math.max(0, Math.round(right)) + 'px');
}
function lay() {
  const items = list(), w = row.firstElementChild && els.get(items[0].id).offsetWidth, at = deckPlaces(items.length, w, row.clientWidth, open);
  items.forEach((x, i) => {
    const el = els.get(x.id), can = i > 0 && mates(x).length > 1;
    el.classList.toggle('front', !i);
    el.classList.toggle('can', can || (!i && mates(x).length > 1));
    el.style.left = at[i] + 'px';
    el.style.zIndex = !i ? 200 : open ? (i === hover ? 199 : i) : 100 - i;
    el.style.transform = !i ? '' : open ? (i === hover ? 'translateY(-8px)' : '') : `scaleY(${1 - Math.min(i, 10) * .012})`;
    el.querySelector('.dk-shade').style.opacity = open || !i ? 0 : Math.min(.6, .12 + i * .05);
    el.querySelector('.dk-first').textContent = can ? (mates(items[0]).some(y => y.id === x.id) ? 'Resolve first' : 'Move ahead') : '';
    el.classList.toggle('hov', open && i === hover);
  });
  const more = store.state.stack.length - 1, b = $('#dk-more');
  b.hidden = !more;
  b.textContent = open ? 'Close' : `${more} more waiting ›`;
  b.setAttribute('aria-expanded', open);
  const x = open && hover > 0 && items[hover];
  $('#dk-info').innerHTML = x ? `<b>${esc(x.name)}</b> · ${esc(whyOf(x))}` : '';
}
/** The main button and Space, when it needs a choice: look here. */
export function callDeck() { say.classList.remove('call'); void say.offsetWidth; say.classList.add('call'); }

/* =================== choosing cards on the table =================== */
const shown = () => [...store.state.zones.battlefield, ...(store.state.seats?.[store.viewSeat]?.zones.battlefield || [])];
/** Whether all of these can be clicked on the table. */
export const onTable = ids => { const here = new Set(shown()); return ids.every(id => here.has(id)); };
// The choice of cards the next one waits for, or the last one made: { item, at: its key, pick }.
function openPick() {
  const s = store.state, item = deckOn() && topOf(s);
  if (!item || stackOff() || runningAll() || !mine(item) || waitingFor(item).length) return null;
  const pl = safeLine(item), can = pl.plans.map((p, i) => [p, i]).filter(([p, i]) => i >= item.at && p.pick?.need && (p.pick.upTo || p.pick.need < p.pick.pool.length) && onTable(p.pick.pool));
  const [p, i] = can.find(([x]) => undecided(x)) || can.at(-1) || [];
  return p ? { item, at: pl.keys[i], pick: p.pick } : null;
}
/** A click on a card of the table: true when it was one to choose. */
export function pickClick(ids) {
  const o = openPick(), g = o && ids.filter(id => o.pick.pool.includes(id));
  if (!g?.length) return false;
  choiceOf(o.item.id).picks[o.at] = togglePick(o.pick.chosen, g, o.pick.need);
  redraw();
  return true;
}
function paintTargets() {
  const o = store.state && openPick(), hit = [];
  document.body.classList.toggle('stack-aim', !!o);
  for (const el of $$('.table .card, .dock-board .card')) {
    const has = list => !!o && !!el._ids?.some(id => list.includes(id)), on = has(o?.pick.chosen);
    el.classList.toggle('aim-ok', has(o?.pick.pool));
    el.classList.toggle('aim-hit', on);
    if (on) hit.push(el);
  }
  const from = hit.length && els.get(o.item.id)?.getBoundingClientRect();
  $('#dk-arrows').innerHTML = hit.slice(0, 6).map(el => {
    const r = el.getBoundingClientRect(), x1 = from.left + from.width / 2, y2 = r.top + r.height / 2, up = y2 < from.top + from.height / 2, y1 = up ? from.top : from.bottom, left = r.left + r.width / 2 < x1, x2 = left ? r.right + 5 : r.left - 5, d = left ? 10 : -10;
    return `<path d="M${x1} ${y1} Q${x1} ${y2} ${x2} ${y2}"/><path d="M${x2 + d} ${y2 - 8} L${x2} ${y2} L${x2 + d} ${y2 + 8}"/>`;
  }).join('');
}

/* =================== opening it, and the order =================== */
/** J, or its button: spreads out what waits, or puts it back together. */
export function toggleDeck(v = !open) {
  const parts = [say, row], was = parts.map(el => el.getBoundingClientRect().left);
  open = v && store.state.stack.length > 1; hover = -1;
  box.classList.toggle('open', open);                      // (first: the row's width decides where the cards go)
  lay();
  if (!calm.matches) parts.forEach((el, i) => el.animate([{ translate: `${was[i] - el.getBoundingClientRect().left}px 0` }, { translate: '0 0' }], { duration: 220, easing: 'cubic-bezier(.2,.9,.25,1)' }));
}
function order(id, at) {
  const ids = reorderTo(store.state.stack, id, at, orderKey);
  if (ids) dispatch({ t: 'STACK_ORDER', ids }); else if (id !== at) toast('Only those set off together, on the same side, can swap places.');
}
$('#dk-more').addEventListener('click', e => { e.currentTarget.blur(); toggleDeck(); });
$('#dk-peek').addEventListener('pointerdown', () => box.classList.add('peek'));
for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, () => box.classList.remove('peek'));
// Which one is under the mouse goes by its place in the row, not by what covers it, so every one can be reached.
const under = e => { const items = list(), w = els.get(items[0].id).offsetWidth; return placeAt(e.clientX - row.getBoundingClientRect().left, deckPlaces(items.length, w, row.clientWidth, true), w); };
row.addEventListener('pointermove', e => { if (!open || dragging || e.buttons || !deckOn()) return; const h = e.target.closest('.dk-card') ? under(e) : -1; if (h !== hover) { hover = h; lay(); } });
row.addEventListener('pointerleave', () => { if (open && !dragging && hover >= 0) { hover = -1; lay(); } });
row.addEventListener('pointerdown', e => {
  const el = e.target.closest('.dk-card');
  if (!el || e.button || stackOff() || runningAll()) return;
  const id = +el.dataset.item;
  if (!open) { if (!el.classList.contains('front')) toggleDeck(true); return; }
  const x = store.state.stack.find(i => i.id === id), own = x ? mates(x) : [];
  if (own.length < 2) { if (!el.classList.contains('front')) toast('It waits for the ones in front of it.'); return; }
  e.preventDefault();
  el.setPointerCapture(e.pointerId);
  const x0 = e.clientX, y0 = e.clientY;
  let moved = false;
  pauseAuto(true);
  const move = ev => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
    moved = dragging = true;
    el.classList.add('drag');
    el.style.transform = `translate(${ev.clientX - x0}px, ${ev.clientY - y0}px)`;
  };
  const end = ev => {
    el.removeEventListener('pointermove', move);
    for (const t of ['pointerup', 'pointercancel']) el.removeEventListener(t, end);
    el.classList.remove('drag');
    dragging = false;
    if (ev.type === 'pointerup' && moved) { const to = list()[Math.max(0, under(ev))]; if (to) order(id, to.id); }
    else if (ev.type === 'pointerup' && !el.classList.contains('front')) order(id, own.at(-1).id);       // a click: ahead of its own
    renderDeck();
    pauseAuto(false);
  };
  el.addEventListener('pointermove', move);
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, end);
});
addEventListener('resize', () => { if (store.state) renderDeck(); });
