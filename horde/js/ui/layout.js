// View size preferences, the table layout, and fitting card sizes to the space.
import { $ } from './dom.js';
import { store } from './store.js';
import { renderAll } from './render.js';
import { refreshHand } from './handhover.js';
import { handRows } from './handrules.js';
import { RATIO, flowNeed, lanesNeed, largest, mostPiles, perLine, spreadIn } from '../stacks.js';

/* =================== view size preferences =================== */
const VIEW_KEY = 'horde.view';
let viewPref = { card: 'm', zoom: 'm' };
try { Object.assign(viewPref, JSON.parse(localStorage.getItem(VIEW_KEY)) || {}); } catch {}
// Card size: [min, comfortable, max] card width for the Horde board, and for your board. Stacks of
// identical cards spread out while cards can stay at least the comfortable size.
const CARD_SIZES = { s: { horde: [44, 72, 170], seat: [36, 54, 130] }, m: { horde: [58, 92, 200], seat: [44, 66, 150] }, l: { horde: [96, 124, 240], seat: [78, 96, 180] } };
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

// The Horde's board: how much room its cards have (board minus the hand, the attack lane and
// the Survivors' life box). `attackers`: the attack lane is about to show, though it may still be empty.
function hordeSpace(attackers) {
  const board = $('.board'), phone = innerWidth <= 760, split = document.body.classList.contains('split');
  const vis = el => (el && el.offsetParent ? el.offsetHeight + 10 : 0);
  let atk = vis($('.attack-zone'));
  if (attackers) atk = Math.max(atk, attackCw() * RATIO + 60);
  return { W: board.clientWidth - 40 - 8, H: (board.clientHeight - 24 - vis($('.hand-wrap')) - atk - (phone || split ? 0 : 84)) * 0.96 };
}
const sizes = () => CARD_SIZES[viewPref.card] || CARD_SIZES.m;
const hordeMax = () => (document.body.classList.contains('split') ? sizes().horde[2] * 0.75 : sizes().horde[2]);
// Attackers: the comfortable size, but never more than ~40% of the board's height.
function attackCw() {
  const h = $('.board').clientHeight;
  return Math.round(Math.max(sizes().horde[0] * 0.8, Math.min(sizes().horde[1], hordeMax(), (h * 0.4 - 60) / RATIO)));
}
const rowStats = r => ({ n: r.children.length, tapped: r.querySelectorAll('.card.tapped').length });
// Pick the biggest card size at which all cards of these rows fit. The rows flow side by side and
// wrap (see .bf-flow), so they're one sequence of cards.
function fitFlow(rows, min, max) {
  const { W, H } = hordeSpace(false), f = rows.map(rowStats);
  if (!f.some(r => r.n) || W <= 0 || H <= 0) { for (const r of rows) r.style.removeProperty('--cw'); return; }
  const cw = largest(c => flowNeed(f, c, W) <= H, min, max);
  for (const r of rows) r.style.setProperty('--cw', cw + 'px');
}

/* Stacks of identical cards spread out while they still fit at a comfortable size (the View menu's
   card size), and stack up only as space runs out. Called by view.js before the cards are built:
   returns stack key -> number of piles. */
export function planStacks(ents, s) {
  const piles = new Map();
  if (innerWidth <= 760) return piles;                        // phones: keep the stacks
  const tapped = e => !!s.cards[e.ids[0]]?.tapped;
  // lanes: lists of entities; need(stats per lane, cw): the height they take at card width cw.
  const area = (lanes, need, H, min, comfort) => {
    const groups = [], base = lanes.map(() => ({ n: 0, tapped: 0, att: 0 }));
    lanes.forEach((list, li) => list.forEach(e => {
      if (e.group && e.ids.length > 1) groups.push({ e, li, t: tapped(e) });
      else { base[li].n++; base[li].tapped += tapped(e); base[li].att += !!e.attached; }
    }));
    if (!groups.length) return;
    const stats = k => {
      const st = base.map(b => ({ ...b }));
      groups.forEach((g, i) => { st[g.li].n += k[i]; if (g.t) st[g.li].tapped += k[i]; });
      return st;
    };
    const k = spreadIn(groups.map(g => g.e.ids.length), (k, cw) => need(stats(k), cw), H, min, comfort, groups.map(g => mostPiles(g.e.ids.length, !!store.state.cards[g.e.ids[0]]?.token)));
    groups.forEach((g, i) => piles.set(g.e.key, k[i]));
  };
  const sz = sizes();
  const attackers = ents['attack-lane'].length > 0;
  const { W, H } = hordeSpace(attackers);
  area([ents['bf-other'], ents['bf-creatures']], (rows, cw) => flowNeed(rows, cw, W), H, sz.horde[0], Math.min(sz.horde[1], hordeMax()));
  // Attackers: as many piles as fit on one line of the attack lane.
  if (attackers) {
    const acw = attackCw(), AW = $('.board').clientWidth - 40 - 28 - 90;   // lane padding and its label
    area([ents['attack-lane']], ([a]) => Math.ceil(a.n / perLine(AW, acw, a.n ? a.tapped / a.n : 0)), 1, acw, acw);
  }
  if (document.body.classList.contains('split')) {
    const sp = seatSpace();
    area([ents['seat-creatures'], ents['seat-lands'], ents['seat-other']], ([c, l, o], cw) =>
      lanesNeed([[c].filter(L => L.n), [l, o].filter(L => L.n)], cw, sp.W, sp.side), sp.H, sz.seat[0], Math.min(sz.seat[1], sz.seat[2]));
  }
  return piles;
}

export function fitBoards() {
  // The Horde's piles: the library (its life, two columns wide) over the graveyard and exile, as big as
  // the table's height allows, and the rail no wider than ~14% of the window.
  const phone = innerWidth <= 760;
  const rail = $('.rail');
  if (phone) rail.style.removeProperty('--cw');
  else {
    const extra = 24 + 18 + 6 + 6 + 6 + 12 + 34 + ($('#hlife-box').classList.contains('on') ? 40 : 0);   // padding, title, bar, gaps, labels, Horde life
    const byH = (rail.clientHeight - extra - 14) / (3 * RATIO), byW = (Math.min(200, innerWidth * 0.14) - 42) / 2;
    rail.style.setProperty('--cw', Math.floor(Math.max(36, Math.min(byH, byW, 80))) + 'px');
  }
  const split = document.body.classList.contains('split');
  const sz = sizes();
  $('#attack-lane').style.setProperty('--cw', attackCw() + 'px');      // first: it changes the room left above it
  fitFlow([$('#bf-creatures'), $('#bf-other')], sz.horde[0], hordeMax());
  if (split) {
    fitLanes(phone ? 34 : sz.seat[0], sz.seat[2]);
    // Your piles stand in a column beside the board, as big as its height allows.
    const piles = $('#dock-piles'), n = piles.children.length;
    if (n) piles.style.setProperty('--cw', Math.max(phone ? 26 : 34, Math.min(phone ? 40 : 96, Math.floor(($('.dock-body').clientHeight - (n - 1) * 8 - 4) / n / 1.4))) + 'px');
  }
  fitHand();
}
// Your hand sits centred; cards overlap only as much as needed to fit, and grow on hover to be read.
const HAND_ZOOM = { s: 210, m: 260, l: 320 };
function fitHand() {
  const row = $('#seat-hand'), n = row.children.length;
  if (!n) return;
  // A phone, choosing from the hand (keep or mulligan, discard): all of them, as big as they fit (the styles for .hand-choice go with it).
  const big = matchMedia('(max-width: 760px), (max-height: 500px)').matches && document.body.classList.contains('hand-choice') ? handRows(n, row.clientWidth - 16, innerHeight * (innerWidth > innerHeight ? 0.3 : 0.4)) : 0;
  big ? row.style.setProperty('--cw', big + 'px') : row.style.removeProperty('--cw');
  const cw = row.children[0].offsetWidth || 80, W = row.clientWidth - 16;
  const ov = n > 1 && !big ? Math.min(8, Math.max(-cw * 0.72, (W - n * cw) / (n - 1))) : 0;
  row.style.setProperty('--ov', ov + 'px');
  const hz = Math.max(1.3, (HAND_ZOOM[viewPref.zoom] || 260) / cw);
  row.style.setProperty('--hz', hz.toFixed(2));
  // Carousel: the cards beside a hovered card slide away so the big card covers none of them.
  row.style.setProperty('--push', Math.round(cw * (hz - 1) / 2 - ov + 10) + 'px');
  refreshHand();                                              // cards came or went under a still pointer
}
// Two lanes: creatures on top; lands and other permanents side by side below, next to this board's drop
// areas (areas.js). Each lane wraps.
function seatSpace() {
  const box = $('.dock-board'), areas = $('#seat-areas');
  const side = areas?.offsetParent && (innerWidth > 760 || !areas.querySelector('.area')) ? { w: areas.offsetWidth + 14, h: areas.offsetHeight } : { w: 0, h: 0 };
  return { W: box.clientWidth - 40, H: (box.clientHeight - 18) * 0.97, side };
}
function fitLanes(min, max) {
  const groups = [[$('#seat-creatures')], [$('#seat-lands'), $('#seat-other')]];
  const all = groups.flat(), sp = seatSpace();
  const stat = r => ({ n: r.children.length, tapped: r.querySelectorAll('.card.tapped').length, att: r.querySelectorAll('.card.attached').length });
  const live = groups.map(g => g.filter(r => r.children.length).map(stat));
  if (!live.flat().length || sp.W <= 0 || sp.H <= 0) { for (const r of all) r.style.removeProperty('--cw'); return; }
  const cw = largest(c => lanesNeed(live, c, sp.W, sp.side) <= sp.H, min, max);
  for (const r of all) r.style.setProperty('--cw', cw + 'px');
}
let resizeT = 0;
addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => store.state && $('#setup').classList.contains('off') && renderAll(store.state), 150); });
