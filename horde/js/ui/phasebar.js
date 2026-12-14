// The phase bar in the HUD: the turn's steps as a ribbon, with a glowing marker that walks from step to step.
// Purely a view of the game state (see phaserules.js): the walk never blocks play, and a change that arrives
// mid-walk just sets a new course from wherever the marker is. The bar is rebuilt only when its side changes.
import { $ } from './dom.js';
import { store } from './store.js';
import { clickable, path, stepsOf, titleOf, track } from './phaserules.js';
import { revealPending } from './reveal.js';
import { goStep } from './turn.js';

const STEP_MS = 260;                  // the marker's slide, and the pause on each stop
const bar = $('#phasebar');
let shown = null;                     // the stop the marker is on: { kind, side, turn, at }
let steps = [];                       // the shown bar's steps (from track)
let queue = [], timer = 0;
let real = null;                      // the real state's track and clickable steps
let els = null;                       // { title, ol, marker, btns: [button] }

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function build(t) {
  steps = t.steps;
  bar.dataset.side = t.side;
  bar.dataset.kind = t.kind;
  bar.innerHTML = '<span class="pb-title"></span><ol class="pb-steps"><li class="pb-marker" aria-hidden="true"></li></ol>';
  const ol = bar.querySelector('.pb-steps');
  const btns = steps.map(st => {
    const li = document.createElement('li');
    li.innerHTML = '<button type="button" class="pb-step"><i class="pb-dot"></i><span class="pb-label"></span></button>';
    const b = li.firstChild;
    b.dataset.step = st.id;
    b.querySelector('.pb-label').textContent = st.label;
    ol.appendChild(li);
    return b;
  });
  els = { title: bar.querySelector('.pb-title'), ol, marker: ol.firstChild, btns };
  bar.classList.remove('pb-in'); void bar.offsetWidth; bar.classList.add('pb-in');
}

// Lights the stop and slides the marker under it.
function show(stop, instant) {
  const same = shown && shown.kind === stop.kind;
  if (!same) { build({ ...stop, steps: stepsOf(stop.kind) }); instant = true; }
  shown = stop;
  els.title.textContent = titleOf(stop.kind, stop.turn);
  const at = steps.findIndex(st => st.id === stop.at);
  els.btns.forEach((b, i) => {
    b.classList.toggle('cur', i === at);
    b.classList.toggle('done', i < at);
    b.setAttribute('aria-current', i === at ? 'step' : 'false');
  });
  place(at, instant);
  applyClick();
}

function place(at, instant) {
  const dot = els.btns[at]?.querySelector('.pb-dot');
  if (!dot) return;
  const o = els.ol.getBoundingClientRect(), d = dot.getBoundingClientRect();
  if (!o.width) return;                // hidden (bar not on screen yet)
  const m = els.marker.style;
  if (instant) { els.marker.classList.add('jump'); }
  m.transform = `translate(${Math.round(d.left - o.left + d.width / 2)}px, -50%)`;
  if (instant) { void els.marker.offsetWidth; els.marker.classList.remove('jump'); }
}

function advance() {
  if (timer) return;
  const stop = queue.shift();
  if (!stop) return;
  show(stop, false);
  timer = setTimeout(() => { timer = 0; advance(); }, STEP_MS);
}

function applyClick() {
  els.btns.forEach((b, i) => {
    const ok = real && real.kind === shown.kind && real.can.has(steps[i].id);
    b.disabled = !ok;
    b.title = ok ? (steps[i].id === 'end' ? 'End the turn' : `Go to ${steps[i].label.toLowerCase()}`) : '';
  });
}

export function renderPhaseBar(s) {
  const t = track(s);
  const route = shown ? path({ ...shown, steps }, t) : [t];
  if (reduced()) { queue = []; show(t, true); }
  else { queue = route.length ? route : []; if (!shown) show(queue.shift(), true); else if (!queue.length && !timer) show(shown, true); advance(); }
  // Clickable steps follow the real state, not the marker; the bar may still be walking from another side.
  real = { kind: t.kind, can: clickable(s, store.busy, revealPending(s)) };
  applyClick();
  bar.setAttribute('aria-label', `Turn phases: ${t.title}, ${steps.find(st => st.id === t.at)?.label || ''}`);
}

bar.addEventListener('click', e => {
  const b = e.target.closest('button.pb-step');
  if (b && !b.disabled) goStep(b.dataset.step);
});
