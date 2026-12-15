// The reveal dialog: cards taken off the top of a library, split into two groups ("found" and "rest"), each
// with a destination. Clicking a card moves it to the other group; Done sends one DIG action (see docs/ABILITIES.md).
// What is chosen is `d` (digrules.js, pure); this file only draws it and passes it on.
import { db } from '../scryfall.js';
import { face } from '../rules.js';
import { esc } from '../view.js';
import { shuffle } from '../deck.js';
import { libraryOf } from '../library.js';
import { DESTS } from '../abilities.js';
import { $ } from './dom.js';
import { store } from './store.js';
import { dispatch } from './dispatch.js';
import { toast } from './fx.js';
import { showingCard } from './showcard.js';
import { canMore, digAction, isFresh, more, newDig, nudge, ordered, setDest, toggleCard } from './digrules.js';

const box = $('#dig');
const GROUPS = ['found', 'rest'];
const EMPTY = 'No cards here. Click a card in the other group to move it.';
let d = null;                 // the open dialog's choices, or null when closed
let lastMiss = false;         // the last look found no match (and so showed the whole library)
let everFound = false;        // some look found one
let sending = false;          // Done was pressed: a second press does nothing
let fresh = 0;                // cards added in this draw, for the stagger
const els = new Map();        // card id -> its element, kept so a click doesn't reload every picture or replay the entrance

const dest = to => DESTS[to] || to;
const count = n => `${n} card${n === 1 ? '' : 's'}`;

let closed = null;            // tells whoever opened it that it's over
let as = x => x;               // the action to send for what was chosen
/** Opens the dialog. Resolves when it is closed, and what was chosen is done: to true, or false when it was cancelled (nothing moved).
 * `wrap`: what to send instead of the DIG action itself (a step of something on the stack). */
export function openDig(seat, title, spec, wrap = x => x) {
  const s = store.state, nd = s && newDig(s, db, seat, title, spec);
  if (!nd) { toast('The library is empty.'); return Promise.resolve(false); }
  closed?.(false);
  d = nd; as = wrap; sending = false; els.clear();
  lastMiss = spec.start === 'hit' && spec.stop.by !== 'count' && !nd.found.length;
  everFound = nd.found.length > 0;
  box.querySelector('.dig-body').innerHTML = GROUPS.map(g => `<section class="dig-group" data-g="${g}"><header class="dig-gh"><div class="dig-gt"><b class="dig-label"></b><span class="dig-count"></span></div><div class="dig-dest"></div></header><p class="dig-order"></p><div class="dig-cards"></div></section>`).join('');
  document.activeElement?.blur?.();   // a focused control would take the Enter and Space meant for Done
  box.classList.add('on');
  draw();
  box.querySelector('.dig-body').scrollTop = 0;
  return new Promise(res => { closed = res; });
}

// Close with nothing moved.
function close() {
  const tell = closed; closed = null;
  d = null; els.clear();
  box.classList.remove('on');
  if (box.contains(document.activeElement)) document.activeElement.blur();
  tell?.(false);
}

// After every state change: the cards seen must still be the library's top cards, or what is chosen no longer fits.
export function renderDig() {
  if (!d) return;
  const s = store.state;
  if (!s) { close(); return; }          // the game was left
  if (!isFresh(s, d)) { close(); toast('The library changed: look again.'); return; }
  draw();                               // a card turned over (F) shows its other face
}

function cardEl(id, g, i, n, ord) {
  const c = store.state.cards[id], f = face(db, c), src = f.img || '', name = f.name || c.name;
  let el = els.get(id);
  if (!el) {
    // .vcard is what the hover preview (zoom.js) looks for; drag.js and the flip key only treat it as a viewer card inside #viewer.
    el = document.createElement('div');
    el.className = 'vcard dig-c dig-in';
    el.dataset.id = id;
    el.setAttribute('role', 'button');
    el.style.setProperty('--i', Math.min(fresh++, 14));
    el.addEventListener('animationend', () => el.classList.remove('dig-in'), { once: true });
    el.innerHTML = '<img alt="" draggable="false" loading="lazy"><span class="dig-name"></span><span class="dig-pos"></span><span class="dig-nudges"><button type="button" class="dig-nb" data-by="-1" aria-label="Move earlier">‹</button><button type="button" class="dig-nb" data-by="1" aria-label="Move later">›</button></span>';
    el.querySelector('img').addEventListener('error', () => el.classList.add('noimg'));
    els.set(id, el);
  }
  if (el._sig !== src + '|' + name) {
    el._sig = src + '|' + name;
    const img = el.querySelector('img');
    el.classList.toggle('noimg', !src);
    if (src) img.src = src; else img.removeAttribute('src');
    img.alt = name;
    el.querySelector('.dig-name').textContent = name;
  }
  el.setAttribute('aria-label', `${name}: ${g === 'found' ? 'chosen' : 'not chosen'}. Click to move it to the other group.`);
  el.querySelector('.dig-pos').textContent = i + 1;
  const [prev, next] = el.querySelectorAll('.dig-nb');
  prev.disabled = i === 0; next.disabled = i === n - 1;
  el.classList.toggle('ord', ord);
  return el;
}

function draw() {
  const s = store.state;
  fresh = 0;
  $('#dig-title').textContent = d.title;
  $('#dig-hint').textContent = d.spec.hint || '';
  const note = $('#dig-note');
  note.hidden = !(lastMiss && d.ids.length >= libraryOf(s, d.seat).length);
  note.textContent = `${everFound ? 'No more matches' : 'No match'}: the whole library was revealed.`;
  for (const g of GROUPS) {
    const sec = box.querySelector(`[data-g="${g}"]`), sp = d.spec[g], to = d[g + 'To'], ids = d[g];
    sec.querySelector('.dig-label').textContent = sp.label;
    sec.querySelector('.dig-count').textContent = count(ids.length);
    sec.querySelector('.dig-dest').innerHTML = sp.options.length > 1
      ? `<span class="dig-cap">Goes to</span><div class="dig-chips" role="radiogroup" aria-label="Where ${esc(sp.label)} go">${sp.options.map(o => `<button type="button" class="dig-chip${o === to ? ' on' : ''}" role="radio" aria-checked="${o === to}" data-to="${o}">${esc(dest(o))}</button>`).join('')}</div>`
      : `<span class="dig-cap">Goes to</span><span class="dig-one">${esc(dest(to))}</span>`;
    const ord = ordered(to) && ids.length > 1, order = sec.querySelector('.dig-order');
    order.hidden = !ord;
    order.textContent = to === 'top' ? '1 is the top card' : '1 is nearest the top';
    const list = sec.querySelector('.dig-cards');
    const kids = ids.length ? ids.map((id, i) => cardEl(id, g, i, ids.length, ord)) : [Object.assign(document.createElement('p'), { className: 'dig-empty', textContent: EMPTY })];
    if (kids.length !== list.children.length || kids.some((k, i) => k !== list.children[i])) list.replaceChildren(...kids);
  }
  $('#dig-more').hidden = !canMore(s, db, d);
}

async function confirm() {
  const s = store.state;
  if (!d || sending) return;
  if (!s || !isFresh(s, d)) { close(); if (s) toast('The library changed: look again.'); return; }
  sending = true;
  const a = as(digAction(s, db, d, shuffle)), tell = closed;
  closed = null;                        // only once it has gone through
  close();                              // first, so our own change doesn't count as the library moving on
  try { await dispatch(a); } finally { tell?.(store.state !== s); }
  if (store.state === s) toast('The library changed: nothing was moved.');
}

function keepRevealing() {
  const s = store.state;
  if (!d || !s || !canMore(s, db, d)) return;
  const had = d.found.length;
  d = more(s, db, d);
  lastMiss = d.found.length === had;
  everFound ||= !lastMiss;
  draw();
  const body = box.querySelector('.dig-body');
  body.scrollTo({ top: body.scrollHeight, behavior: 'smooth' });
}

/* =================== events =================== */
// A clicked button would keep the focus and take the next Space or Enter for itself (see reveal.js): blur it.
box.addEventListener('click', e => {
  const b = e.target.closest('button');
  b?.blur();
  if (!d) return;
  const el = e.target.closest('.vcard');
  const id = el ? +el.dataset.id : 0;
  if (b?.classList.contains('dig-nb')) d = nudge(d, id, +b.dataset.by);        // for touch too: it must not toggle the card
  else if (b?.classList.contains('dig-chip')) d = setDest(d, b.closest('[data-g]').dataset.g, b.dataset.to);
  else if (el && !b) { el.classList.remove('dig-in'); d = toggleCard(d, id); }
  else return;
  draw();
});
$('#dig-x').addEventListener('click', close);
$('#dig-cancel').addEventListener('click', e => { e.currentTarget.blur(); close(); });
$('#dig-more').addEventListener('click', keepRevealing);
$('#dig-ok').addEventListener('click', confirm);

// Before keys.js (capture phase): Esc cancels, Enter and Space are Done. A full-screen card above it gets the key
// instead, and a button reached with Tab keeps its own Enter and Space.
document.addEventListener('keydown', e => {
  if (!d || showingCard()) return;
  if (!store.state || !$('#setup').classList.contains('off')) { close(); return; }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
  if (e.key !== 'Enter' && e.key !== ' ') return;
  if (e.target instanceof Element && e.target.closest('button, a[href], summary, input, select')) return;
  e.preventDefault(); e.stopPropagation();
  if (!e.repeat) confirm();
}, true);
