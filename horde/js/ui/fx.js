// Animations and feedback: strikes and impacts, floating numbers, banners and toasts.
import { $, wait } from './dom.js';
import { store } from './store.js';
import { db } from '../scryfall.js';
import { combatClashes, combatStrikes, survivorStrikes } from '../combat.js';
import { floatTone } from '../counts.js';
import { fitStrikes, groupStrikes, HIT_AT, splitHit, strikePlan, volleyOrder } from '../strikes.js';
import { renderPhaseBar } from './phasebar.js';
import { play } from './sound.js';
import { strikeLibrary, strikeLife, strikeStart } from './hordelife.js';

export function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text;
  document.body.appendChild(t);
  t.animate([{ opacity: 0, transform: 'translate(-50%, 10px)' }, { opacity: 1, transform: 'translate(-50%, 0)', offset: .1 }, { opacity: 1, offset: .85 }, { opacity: 0 }],
    { duration: 2600 }).onfinish = () => t.remove();
}
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Combat damage is being dealt: the phase bar shows its Damage step meanwhile.
async function striking(run) {
  store.striking = true;
  renderPhaseBar(store.state);
  try { await run(); } finally { store.striking = false; }
}
// The Horde's attackers strike one after another: an unblocked one (a stack of identical tokens is one
// hit, ×N) lunges at the life total and springs back, and at each impact the life (or poison) counter
// ticks by that hit; a blocked one lunges at each of its blockers, and both show the damage they take. Display only: the caller then applies END_COMBAT with
// the totals, and the countdown ends exactly on them. Runs one volley at a time: a second call for
// the same state (two players pressed at once) waits for the running one.
export function strikeAnimation(totals) {
  const s = store.state;
  if (store.counting?.base === s) return store.counting.done;
  if (still()) return Promise.resolve();
  const els = [...document.querySelectorAll('#attack-lane .card')], groups = els.map(el => el._ids || []);
  const hits = volleyOrder(fitStrikes(groupStrikes(combatStrikes(s, db), groups), totals.damage, totals.poison), combatClashes(s, db), groups);
  if (!hits.length) return Promise.resolve();
  const run = { base: s, life: s.life, poison: s.poison };
  store.counting = run;
  store.struck = 'END_COMBAT';                   // its hits sound as they land: the state change stays quiet
  run.done = striking(() => volley(run, hits, els));
  return run.done;
}
async function volley(run, hits, els) {
  const lifeBox = $('#life-box'), poisonBox = $('#poison-box');
  const plan = strikePlan(hits.length);
  if (hits.some(h => h.poison)) poisonBox.classList.add('on');    // show the poison counter before the first poison lands
  const live = () => store.counting === run;        // renderAll drops the countdown once the state moves on
  hits.forEach((h, i) => {
    const { at, dur } = plan[i];
    const gap = (plan[i + 1]?.at ?? at + 400) - at;
    if (h.on != null) { blow(h, els.find(e => e._ids?.includes(h.ids[0])), at, dur, live); return; }
    const target = h.damage ? lifeBox : poisonBox;
    const el = els.find(e => e._ids?.includes(h.ids[0]));
    if (el) lunge(el, target, at, dur);
    setTimeout(() => {
      if (!live()) return;
      const r = target.getBoundingClientRect();
      impact(r.left + r.width / 2, r.top + r.height / 2, target);
      play(h.damage >= 6 ? 'hitBig' : h.damage ? 'hit' : 'poison');
      const note = h.n > 1 ? `×${h.n}` : '';
      if (h.damage) { run.life -= h.damage; tick($('#life-num'), run.life, gap, live); floatNum($('#life-num'), -h.damage, false, note, true); }
      if (h.poison) { run.poison += h.poison; tick($('#poison-num'), run.poison, gap, live); floatNum($('#poison-num'), h.poison, true, h.damage ? '' : note, true); shake(poisonBox); }
    }, at + dur * HIT_AT);
  });
  const end = plan.at(-1);
  await wait(end.at + end.dur + 80);
}
// One blow of a block: the attacker lunges at that blocker (or at the tab of the board it is on, when another is shown).
function blow(h, el, at, dur, live) {
  const s = store.state, on = [...document.querySelectorAll('.dock-board .card')].find(e => e._ids?.includes(h.on))
    || [...document.querySelectorAll('#seat-tabs [data-seat]')].find(e => e.dataset.seat === s.cards[h.on]?.owner);
  if (!el || !on) return;
  setTimeout(() => { if (live()) lunge(el, on, 0, dur, true); }, at);
  setTimeout(() => {
    if (!live()) return;
    const r = on.getBoundingClientRect();
    impact(r.left + r.width / 2, r.top + r.height / 2, on);
    play('clash');
    if (h.dealt) floatNum(on, -h.dealt, 'signed', '', true);
    if (h.taken) floatNum(el, -h.taken, 'signed', '', true);
  }, at + dur * HIT_AT);
}
// One attacker's lunge: wind up, fly to the target along an arc, then spring back to its place.
// `fly`: a copy makes the trip (the card sits in a scrolling board, which would clip it).
function lunge(el0, targetEl, delay, dur, fly = !!el0.closest('.dock-board')) {
  const t = targetEl.getBoundingClientRect(), r = el0.getBoundingClientRect();
  let el = el0;
  if (fly) el = flyCopy(el0, r, delay + dur + 20);
  const dx = t.left + t.width / 2 - (r.left + r.width / 2), dy = t.top + t.height / 2 - (r.top + r.height / 2);
  const lift = -Math.min(140, Math.hypot(dx, dy) * 0.35), side = dx >= 0 ? 1 : -1;
  const at = (k, scale, rot) => `translate(${dx * k}px, ${dy * k + lift * 4 * k * (1 - k)}px) scale(${scale}) rotate(${rot}deg)`;
  const frames = [{ transform: 'none', offset: 0 },
    { transform: `translate(${-dx * 0.05}px, ${-dy * 0.05 + 10}px) scale(1.12) rotate(${-side * 5}deg)`, offset: 0.18, easing: 'cubic-bezier(.5,0,.9,.5)' },
    { transform: at(0.5, 1.02, side * 6), offset: 0.34 },
    { transform: at(0.92, 0.82, side * 12), offset: HIT_AT - 0.02 },
    { transform: at(0.86, 0.85, side * 8), offset: HIT_AT + 0.04, easing: 'cubic-bezier(.3,.7,.3,1)' },
    { transform: 'none', offset: 1 }];
  el.style.zIndex = 50;
  el.animate(frames, { duration: dur, delay, fill: 'backwards' }).onfinish = () => { if (el === el0) el.style.zIndex = ''; };
}
function flyCopy(el0, r, life) {
  const el = el0.cloneNode(true);
  el.classList.add('strike-copy');
  Object.assign(el.style, { opacity: '', position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', margin: 0, zIndex: 55, pointerEvents: 'none' });
  document.body.appendChild(el);
  el0.style.opacity = '.25';
  el0._away = (el0._away || 0) + 1;                // two blows of one attacker can overlap
  setTimeout(() => { el.remove(); if (!--el0._away) el0.style.opacity = ''; }, life);
  return el;
}
// Count a number down (or up) to `to` over most of the time before the next hit, with a pop.
// A newer hit takes over from wherever the count is, so overlapping hits never fight over it.
function tick(numEl, to, gap, live) {
  const from = parseInt(numEl.textContent) || 0, ms = Math.max(120, Math.min(360, gap * 0.8)), t0 = performance.now();
  const me = numEl._tick = {};
  numEl.animate([{ transform: 'scale(1.35)', color: 'var(--blood2)' }, { transform: 'scale(1)' }], { duration: Math.max(260, ms), easing: 'ease-out' });
  const frame = now => {
    if (!live() || numEl._tick !== me) return;
    const k = Math.min(1, (now - t0) / ms);
    numEl.textContent = k < 1 ? Math.round(from + (to - from) * k) : to;
    if (k < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
function shake(box) { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); }
// The Survivors' attackers strike the Horde one after another, like the Horde's do (`ids`): each lunges at its life and
// springs back, and the number drops by that hit: the Horde life first (when that option is on), then its library.
// Attackers on a board not shown just land. Display only: the caller then applies SURVIVOR_ATTACK.
export function survivorStrike(ids) {
  const s = store.state, lib = $('#pile-library .pile-top'), lifeBox = $('#hlife-box');
  const els = [...document.querySelectorAll('.dock-board .card.attacking')];
  const hits = groupStrikes(survivorStrikes(s, db, ids), els.map(el => el._ids || []));
  if (!hits.length || still()) return Promise.resolve();
  const plan = strikePlan(hits.length);
  store.struck = 'SURVIVOR_ATTACK';
  let hl = s.hordeLife || 0;
  strikeStart();
  return striking(async () => {
    const live = () => store.striking;
    hits.forEach((h, i) => {
      const { at, dur } = plan[i], gap = (plan[i + 1]?.at ?? at + 400) - at;
      const part = splitHit(h.damage, hl), target = part.life ? lifeBox : lib;
      hl -= part.life;
      const left = hl, el = els.find(e => e._ids?.includes(h.ids[0]));
      if (el) setTimeout(() => lunge(el, target, 0, dur), at);
      setTimeout(() => {
        const r = target.getBoundingClientRect();
        impact(r.left + r.width / 2, r.top + r.height / 2, target);
        play('hit');
        if (part.life) { strikeLife(part.life); tick($('#hlife-num'), left, gap, live); floatNum($('#hlife-num'), -part.life, 'signed', '', true); }
        strikeLibrary(part.cards);
      }, at + dur * HIT_AT);
    });
    const end = plan.at(-1);
    await wait(end.at + end.dur + 80);
  });
}
function impact(x, y, hitEl = $('#life-box')) {
  const fx = document.createElement('div');
  fx.className = 'impact';
  fx.style.left = x + 'px'; fx.style.top = y + 'px';
  document.body.appendChild(fx);
  fx.animate([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 1 }, { transform: 'translate(-50%,-50%) scale(1.8)', opacity: 0 }],
    { duration: 420, easing: 'ease-out' }).onfinish = () => fx.remove();
  const box = hitEl.closest('.life, .pile') || hitEl;
  box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake');
}

// good: see floatTone in counts.js. strike: a hit of the Horde's volley, drawn bigger (and nudged sideways, since hits can overlap).
export function floatNum(anchor, d, good, note = '', strike = false) {
  const r = anchor.getBoundingClientRect();
  const el = document.createElement('div');
  const { heal, hurt } = floatTone(d, good);
  el.className = 'float-num' + (heal ? ' good' : '') + (strike ? ' strike' : '');
  el.textContent = (d > 0 ? '+' : '') + d;
  if (note) { const n = document.createElement('small'); n.textContent = note; el.appendChild(n); }
  el.style.left = r.left + r.width / 2 - 20 + (strike ? (Math.random() - .5) * 50 : 0) + 'px';
  el.style.top = r.top - 10 + 'px';
  document.body.appendChild(el);
  el.animate([{ transform: 'translateY(0) scale(.6)', opacity: 0 }, { transform: 'translateY(-20px) scale(1.2)', opacity: 1, offset: .25 }, { transform: 'translateY(-60px)', opacity: 0 }],
    { duration: 1200, easing: 'ease-out' }).onfinish = () => el.remove();
  if (hurt) {
    $('#vignette').animate([{ opacity: 0 }, { opacity: Math.min(1, -d / 8 + .3) }, { opacity: 0 }], { duration: 700 });
    const box = $('#life-box');
    box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake');
  }
}

/** What sets something off glows for a moment: its cards on the table. */
export function pulse(ids) {
  for (const el of document.querySelectorAll('.table .card, .dock-board .card')) if (el._ids?.some(id => ids.includes(id))) {
    el.classList.remove('fires'); void el.offsetWidth; el.classList.add('fires');
    setTimeout(() => el.classList.remove('fires'), 700);
  }
}

export function banner(text) {
  if (/ATTACKS|STRIKE/.test(text)) play('attack');   // turn banners get their sound from the state change (soundrules)
  const b = $('#banner');
  b.querySelector('span').textContent = text;
  b.classList.remove('go-anim'); void b.offsetWidth; b.classList.add('go-anim');
}
