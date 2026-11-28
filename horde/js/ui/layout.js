// View size preferences, the table layout, and fitting card sizes to the space.
import { $ } from './dom.js';
import { store } from './store.js';
import { renderAll } from './render.js';

/* =================== view size preferences =================== */
const VIEW_KEY = 'horde.view';
let viewPref = { card: 'm', zoom: 'm' };
try { Object.assign(viewPref, JSON.parse(localStorage.getItem(VIEW_KEY)) || {}); } catch {}
// Card size: [min, max] card width for the Horde board, and for your board.
const CARD_SIZES = { s: { horde: [44, 170], seat: [36, 130] }, m: { horde: [58, 200], seat: [44, 150] }, l: { horde: [96, 240], seat: [78, 180] } };
function applyViewPref() {
  document.body.classList.remove('size-s', 'size-m', 'size-l', 'zoom-s', 'zoom-m', 'zoom-l');
  document.body.classList.add('size-' + viewPref.card, 'zoom-' + viewPref.zoom);
  for (const seg of document.querySelectorAll('#view-menu [data-pref]'))
    for (const b of seg.children) b.classList.toggle('on', b.dataset.v === viewPref[seg.dataset.pref]);
}
$('#btn-view').addEventListener('click', e => { e.stopPropagation(); applyViewPref(); $('#view-menu').classList.toggle('on'); });
$('#view-menu').addEventListener('click', e => {
  e.stopPropagation();
  const b = e.target.closest('[data-v]');
  if (!b) return;
  viewPref[b.parentElement.dataset.pref] = b.dataset.v;
  try { localStorage.setItem(VIEW_KEY, JSON.stringify(viewPref)); } catch {}
  applyViewPref();
  if (store.state) renderAll(store.state);
});
document.addEventListener('click', e => { if (!e.target.closest('#view-menu')) $('#view-menu').classList.remove('on'); });
applyViewPref();

/* =================== layout: space and card size =================== */
// Solo (no Survivor board in use): the Horde gets the whole table and the life total sits at
// its top. With a Survivor board: 50/50 split, life total on the seam between them.
export function layoutTable() {
  const split = !document.body.classList.contains('dock-compact');
  document.body.classList.toggle('split', split);
  const life = $('#survivor-life');
  const home = split ? $('#dock') : $('.table');
  if (life.parentElement !== home) home.prepend(life);
}

// Pick the biggest card size at which all cards of these groups fit in `box`. The groups flow
// side by side and wrap (see .bf-flow / .dock-board), so treat them as one sequence of cards.
function fitFlow(box, rows, reserve, min, max) {
  const W = box.clientWidth - 28, H = (box.clientHeight - reserve) * 0.96;   // small safety margin
  const live = rows.filter(r => r.children.length);
  const n = live.reduce((k, r) => k + r.children.length, 0) + Math.max(0, live.length - 1) * 0.6;   // gaps between groups
  const tapped = live.reduce((k, r) => k + r.querySelectorAll('.card.tapped').length, 0);
  if (!n || W <= 0 || H <= 0) { for (const r of rows) r.style.removeProperty('--cw'); return; }
  const gap = 12;
  let cw = max;
  for (; cw > min; cw -= 2) {
    const w = cw * (1 + .42 * tapped / n) + gap;                 // tapped cards are rotated, so wider
    const per = Math.max(1, Math.floor((W + gap) / w));
    const lines = Math.ceil(n / per) + Math.max(0, live.length - 1) * 0.35;   // groups may break lines early
    if (lines * (cw * 88 / 63 + 18) <= H) break;
  }
  for (const r of rows) r.style.setProperty('--cw', cw + 'px');
}
export function fitBoards() {
  // The Horde's piles: as big as the table's height allows (3 piles + labels).
  const phone = innerWidth <= 760;
  const rail = $('.rail');
  if (phone) rail.style.removeProperty('--cw');
  else rail.style.setProperty('--cw', Math.max(44, Math.min(112, Math.floor((rail.clientHeight - 3 * 34 - 24) / 3 / 1.4))) + 'px');
  const board = $('.board');
  const vis = el => (el && el.offsetParent ? el.offsetHeight + 10 : 0);
  const split = document.body.classList.contains('split');
  const sz = CARD_SIZES[viewPref.card] || CARD_SIZES.m;
  fitFlow(board, [$('#bf-creatures'), $('#bf-other')],
    24 + vis($('.hand-wrap')) + vis($('.attack-zone')) + (phone ? 0 : split ? 34 : 84), sz.horde[0], split ? sz.horde[1] * 0.75 : sz.horde[1]);
  if (split) {
    fitLanes($('.dock-board'), 18, sz.seat[0], sz.seat[1]);
    // Your piles stand in a column beside the board, as big as its height allows.
    const piles = $('#dock-piles'), n = piles.children.length;
    if (phone) piles.style.removeProperty('--cw');
    else if (n) piles.style.setProperty('--cw', Math.max(34, Math.min(96, Math.floor(($('.dock-body').clientHeight - (n - 1) * 8 - 4) / n / 1.4))) + 'px');
  }
  fitHand();
}
// Your hand sits centred; cards overlap only as much as needed to fit, and grow on hover to be read.
const HAND_ZOOM = { s: 210, m: 260, l: 320 };
function fitHand() {
  const row = $('#seat-hand'), n = row.children.length;
  if (!n) return;
  const cw = row.children[0].offsetWidth || 80, W = row.clientWidth - 16;
  const ov = n > 1 ? Math.min(8, Math.max(-cw * 0.72, (W - n * cw) / (n - 1))) : 0;
  row.style.setProperty('--ov', ov + 'px');
  const hz = Math.max(1.3, (HAND_ZOOM[viewPref.zoom] || 260) / cw);
  row.style.setProperty('--hz', hz.toFixed(2));
  // Carousel: the cards beside a hovered card slide away so the big card covers none of them.
  row.style.setProperty('--push', Math.round(cw * (hz - 1) / 2 - ov + 10) + 'px');
}
// Two lanes: creatures on top; lands and other permanents side by side below. Each lane wraps.
// Two lanes: creatures on top; lands and other permanents side by side below, next to the small fixed
// "Exiled by you" box. Each lane wraps.
const STOLEN_BOX_H = 104;                                                      // that box's height (see styles)
function fitLanes(box, reserve, min, max) {
  const groups = [[$('#seat-creatures')], [$('#seat-lands'), $('#seat-other')]];
  const stolenBox = $('.lane-stolen'), stolenW = stolenBox?.offsetParent ? stolenBox.offsetWidth + 14 : 0;
  const W0 = box.clientWidth - 40, H = (box.clientHeight - reserve) * 0.97;
  const all = groups.flat();
  const stat = r => ({ n: r.children.length, tapped: r.querySelectorAll('.card.tapped').length, att: r.querySelectorAll('.card.attached').length });
  const live = groups.map(g => g.filter(r => r.children.length).map(stat));
  if (!live.flat().length || W0 <= 0 || H <= 0) { for (const r of all) r.style.removeProperty('--cw'); return; }
  let cw = max;
  for (; cw > min; cw -= 2) {
    let need = 0;
    live.forEach((g, gi) => {
      const W0g = gi === 1 ? W0 - stolenW : W0;                              // the second row shares its width with the box
      let h = gi === 1 && stolenW ? STOLEN_BOX_H : 0;
      if (!g.length && !h) return;
      for (const L of g) {
        const W = (W0g - 30 * (g.length - 1)) / g.length;                    // lanes side by side share the width
        const w = cw * (1 + .42 * L.tapped / L.n) + 12;                      // tapped cards are rotated, so wider
        const lines = Math.ceil((L.n - L.att) / Math.max(1, Math.floor((W + 12) / w)));   // attached cards tuck behind
        h = Math.max(h, lines * (cw * 88 / 63) + (lines - 1) * 14 + (L.att ? cw * 0.42 : 0));
      }
      need += h + 8 + 6;                                                     // lane padding, gap between lanes
    });
    if (need <= H) break;
  }
  for (const r of all) r.style.setProperty('--cw', cw + 'px');
}
let resizeT = 0;
addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => store.state && $('#setup').classList.contains('off') && renderAll(store.state), 150); });
