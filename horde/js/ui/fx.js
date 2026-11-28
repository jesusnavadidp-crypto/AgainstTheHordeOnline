// Animations and feedback: strikes and impacts, floating numbers, banners and toasts.
import { $, wait } from './dom.js';
import { store } from './store.js';

export function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text;
  document.body.appendChild(t);
  t.animate([{ opacity: 0, transform: 'translate(-50%, 10px)' }, { opacity: 1, transform: 'translate(-50%, 0)', offset: .1 }, { opacity: 1, offset: .85 }, { opacity: 0 }],
    { duration: 2600 }).onfinish = () => t.remove();
}
// Unblocked attackers lunge at the Survivors' life total along a curved path.
// Strike animations hold the card at the impact point (fill: forwards) until the board
// redraws after damage; renderAll then cancels them so no card keeps that offset.
export function strikeAnimation() {
  const els = [...document.querySelectorAll('#attack-lane .card')]
    .filter(el => el._ids?.some(id => store.state.cards[id]?.attacking && !store.state.cards[id].blocked));
  return strikeAt(els, $('#life-box'));
}
// The Survivors' attackers (on the board being shown) lunge at the Horde's library.
export function survivorStrike(ids) {
  const lib = store.state?.hordeLife > 0 ? $('#hlife-box') : $('#pile-library .pile-top');
  const els = [...document.querySelectorAll('.dock-board .card.attacking')].filter(el => !ids || el._ids?.some(i => ids.includes(i)));
  if (!els.length) { const r = lib.getBoundingClientRect(); impact(r.left + r.width / 2, r.top + r.height / 2, lib); return Promise.resolve(); }
  return strikeAt(els, lib);
}
async function strikeAt(els, targetEl) {
  if (!targetEl || !els.length) return;
  const target = targetEl.getBoundingClientRect();
  const tx = target.left + target.width / 2, ty = target.top + target.height / 2;
  if (!els.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const DUR = 620, GAP = Math.min(140, 700 / els.length);
  els.forEach((el0, i) => {
    let el = el0;
    const r = el0.getBoundingClientRect();
    // Cards inside a scrolling board would be clipped on the way: fly a copy instead.
    if (el0.closest('.dock-board')) {
      el = el0.cloneNode(true);
      el.classList.add('strike-copy');
      Object.assign(el.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', margin: 0, zIndex: 55, pointerEvents: 'none' });
      document.body.appendChild(el);
      el0.style.opacity = '.25';
      setTimeout(() => { el.remove(); el0.style.opacity = ''; }, i * GAP + DUR + 120);
    }
    const dx = tx - (r.left + r.width / 2), dy = ty - (r.top + r.height / 2);
    const lift = -Math.min(180, Math.hypot(dx, dy) * 0.45);           // arc height
    const side = dx >= 0 ? 1 : -1;
    const frames = [{ transform: 'none', offset: 0 },
      { transform: `translate(${-dx * 0.06}px, ${-dy * 0.06 + 14}px) scale(1.12) rotate(${-side * 6}deg)`, offset: 0.28, easing: 'cubic-bezier(.5,0,.9,.5)' }];
    for (let k = 1; k <= 6; k++) {                                   // quadratic bezier: start -> lifted midpoint -> target
      const t = k / 6, u = 1 - t;
      const x = 2 * u * t * (dx / 2) + t * t * dx;
      const y = 2 * u * t * (dy / 2 + lift) + t * t * dy;
      frames.push({ transform: `translate(${x}px, ${y}px) scale(${1.12 - 0.35 * t}) rotate(${side * 14 * t}deg)`, offset: 0.28 + 0.72 * t });
    }
    if (el === el0) { el.style.zIndex = 50; store.strikeAnims.push({ el, anim: el.animate(frames, { duration: DUR, delay: i * GAP, fill: 'forwards' }) }); }
    else el.animate(frames, { duration: DUR, delay: i * GAP, fill: 'forwards' });
    setTimeout(() => impact(tx, ty, targetEl), i * GAP + DUR);
  });
  await wait((els.length - 1) * GAP + DUR + 60);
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

export function floatNum(anchor, d, good) {
  const r = anchor.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'float-num' + (d > 0 || good ? ' good' : '');
  el.textContent = (d > 0 ? '+' : '') + d;
  el.style.left = r.left + r.width / 2 - 20 + 'px';
  el.style.top = r.top - 10 + 'px';
  document.body.appendChild(el);
  el.animate([{ transform: 'translateY(0) scale(.6)', opacity: 0 }, { transform: 'translateY(-20px) scale(1.2)', opacity: 1, offset: .25 }, { transform: 'translateY(-60px)', opacity: 0 }],
    { duration: 1200, easing: 'ease-out' }).onfinish = () => el.remove();
  if (d < 0 && !good) {
    $('#vignette').animate([{ opacity: 0 }, { opacity: Math.min(1, -d / 8 + .3) }, { opacity: 0 }], { duration: 700 });
    const box = $('#life-box');
    box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake');
  }
}

export function banner(text) {
  const b = $('#banner');
  b.querySelector('span').textContent = text;
  b.classList.remove('go-anim'); void b.offsetWidth; b.classList.add('go-anim');
}
