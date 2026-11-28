// The big reveal: each card the Horde reveals is shown large, one at a time, until a player presses Continue.
// What has been seen is game state (`revealSeen`, the REVEAL_OK action), so everyone in a room sees the
// same card and anyone can press Continue, not only the player whose tab runs the Horde's turn.
import { db } from '../scryfall.js';
import { face } from '../rules.js';
import { esc } from '../view.js';
import { $, wait } from './dom.js';
import { store } from './store.js';
import { dispatch } from './dispatch.js';

const box = $('#reveal-show');
const EASE = 'cubic-bezier(.2,.9,.25,1)';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let shownId = null, shownAt = 0;
const waiters = [];          // the Horde's turn, waiting for Continue

export function revealPending(s = store.state) {
  return !!s && s.zones.reveal.length > (s.revealSeen || 0);
}

export function continueReveal() {
  const s = store.state;
  // A card that has only just appeared can't be skipped by a double press meant for the one before.
  if (!revealPending(s) || performance.now() - shownAt < 400) return;
  dispatch({ t: 'REVEAL_OK', n: (s.revealSeen || 0) + 1 }, false);
}
// Blur it after a click: a focused button would take the next Space or Enter for itself (see keys.js).
box.querySelector('.rs-go').addEventListener('click', e => { e.currentTarget.blur(); continueReveal(); });

// Resolves true once every card revealed so far has been seen, or false if the game moved on
// without it (undo, a new game, another phase): the Horde's turn then stops.
export function revealAck() {
  const s = store.state;
  if (!revealPending(s)) return Promise.resolve(true);
  return new Promise(res => waiters.push({ res, want: s.zones.reveal.length, phase: s.phase }));
}
function settle() {
  const s = store.state;
  for (let i = waiters.length - 1; i >= 0; i--) {
    const w = waiters[i];
    const gone = !s || s.phase !== w.phase || s.zones.reveal.length < w.want;
    if (gone || (s.revealSeen || 0) >= w.want) { waiters.splice(i, 1); w.res(!gone); }
  }
}
// Pause after Continue so the card can leave before the next one comes in.
export const afterContinue = () => wait(reduced ? 0 : 320);

// "Reveal 2 of 3": every card shown this turn, counting the reveals still to come.
function counts(s) {
  const z = s.zones;
  const fromLibrary = z.reveal.filter(id => { const c = s.cards[id]; return !c.token && !c.castFromGy && !c.castFromHand; }).length;
  const more = s.phase === 'horde' ? Math.max(0, Math.min(z.library.length, (s.opts.draws || 1) - fromLibrary)) : 0;
  return [(s.revealSeen || 0) + 1, z.reveal.length + more];
}
function what(c) {
  if (c.castFromGy) return 'Flashback · cast again from the graveyard';
  if (c.castFromHand) return 'Cast from the Horde\'s hand';
  if (c.token) return 'A token · the Horde reveals another card';
  return 'The Horde reveals';
}

function enter(s, id) {
  const c = s.cards[id], d = face(db, c);
  const src = d.large || d.img, low = d.img && d.img !== src ? d.img : '';
  const card = box.querySelector('.rs-card');
  card.className = 'rs-card' + (c.castFromGy ? ' fb' : '');
  card.dataset.id = id;
  // The normal picture (usually cached already) shows while the large one loads.
  card.innerHTML = `<div class="face front${src ? '' : ' noimg'}"${low ? ` style="background:center/cover url('${esc(low)}')"` : ''}>${src ? `<img alt="${esc(d.name || c.name)}" src="${esc(src)}" draggable="false">` : ''}<div class="fallback"><b>${esc(d.name || c.name)}</b><span>${esc(d.type || '')}</span></div></div><div class="face back"></div><div class="origin">${c.castFromGy ? 'Flashback' : ''}</div>`;
  box.querySelector('.rs-what').textContent = what(c);
  box.classList.toggle('fb', !!c.castFromGy);
  shownAt = performance.now();
  if (reduced) return;
  card.animate([
    { transform: 'translateY(35vh) scale(.22) rotateY(180deg)', opacity: 0, filter: 'brightness(2.4)' },
    { transform: 'translateY(-1.5vh) scale(1.05) rotateY(0deg)', opacity: 1, filter: 'brightness(1.5)', offset: .55 },
    { transform: 'none', filter: 'none' }], { duration: 760, easing: EASE });
  box.querySelector('.rs-burst').animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 },
    { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: .45 }, { transform: 'translate(-50%,-50%) scale(1.25)', opacity: .55 }],
  { duration: 900, delay: 180, easing: 'ease-out', fill: 'backwards' });
  for (const el of box.querySelectorAll('.rs-head, .rs-foot'))
    el.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 400, delay: 350, easing: EASE, fill: 'backwards' });
}
// The seen card drops away towards the row of revealed cards.
function leave() {
  const card = box.querySelector('.rs-card');
  if (reduced || !box.classList.contains('on')) return;
  const r = card.getBoundingClientRect();
  const copy = card.cloneNode(true);
  copy.classList.add('rs-leaving');
  Object.assign(copy.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px' });
  document.body.appendChild(copy);
  copy.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(18vh) scale(.35)', opacity: 0 }],
    { duration: 380, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' }).onfinish = () => copy.remove();
}

export function renderReveal() {
  const s = store.state;
  const on = revealPending(s);
  const id = on ? s.zones.reveal[s.revealSeen || 0] : null;
  if (id !== shownId) {
    if (shownId != null) leave();
    box.classList.toggle('on', on);
    if (id != null) enter(s, id);
    shownId = id;
  }
  box.classList.toggle('on', on);
  if (!on && box.contains(document.activeElement)) document.activeElement.blur();
  if (on) {
    const [n, of] = counts(s);
    box.querySelector('.rs-count').textContent = `Reveal ${n} of ${of}`;
  }
  settle();
}
