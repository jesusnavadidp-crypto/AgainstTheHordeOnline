// Card sizes that fit a space, and spreading stacks of identical cards over the free space.
// Pure (no DOM): layout.js measures the boxes and view.js splits the stacks. Tested in test/stacks.test.js.
export const RATIO = 88 / 63;          // card height / width
const GAP = 12;                        // space between cards on a line (see .row)
const TAP = 0.42;                      // a tapped card is turned sideways, so it takes this much more width

// How many cards fit on one line `W` wide, when `tappedShare` of them are tapped.
export function perLine(W, cw, tappedShare = 0) {
  return Math.max(1, Math.floor((W + GAP) / (cw * (1 + TAP * tappedShare) + GAP)));
}

// The Horde's board: a few rows of cards (.bf-flow) side by side if they fit on one line together, else
// each on its own lines, wrapping. The height they need, for rows = [{ n: cards, tapped }].
export function flowNeed(rows, cw, W) {
  rows = rows.filter(r => r.n);
  if (!rows.length) return 0;
  const lineH = cw * RATIO + 18;
  const width = rows.reduce((w, r) => w + r.n * (cw + GAP) - GAP + r.tapped * cw * TAP, 0) + 30 * (rows.length - 1);
  if (width <= W) return lineH;
  return rows.reduce((k, r) => k + Math.ceil(r.n / perLine(W, cw, r.tapped / r.n)), 0) * lineH;
}

// A Survivor board: lines of lanes (creatures; lands | other permanents). Lanes on one line share
// its width; `side` is a box at the end of the second line ({ w, h }: that board's drop areas).
// lanes = [[{ n, tapped, att }], [...]] with empty lanes left out. Returns the height they need.
export function lanesNeed(lanes, cw, W0, side = { w: 0, h: 0 }) {
  let need = 0;
  lanes.forEach((g, gi) => {
    const Wg = gi === 1 ? W0 - side.w : W0;
    let h = gi === 1 && side.w ? side.h : 0;
    if (!g.length && !h) return;
    for (const L of g) {
      const W = (Wg - 30 * (g.length - 1)) / g.length;
      const lines = Math.ceil((L.n - L.att) / perLine(W, cw, L.n ? L.tapped / L.n : 0));   // attached cards tuck behind
      h = Math.max(h, lines * cw * RATIO + (lines - 1) * 14 + (L.att ? cw * 0.42 : 0));
    }
    need += h + 14;                                                      // lane padding and the gap between lanes
  });
  return need;
}

// The biggest card width (in steps of 2, from max down to min) at which `fits(cw)` holds; min if none.
export function largest(fits, min, max) {
  let cw = max;
  while (cw > min && !fits(cw)) cw -= 2;
  return Math.max(min, cw);
}

// How many piles `n` identical cards may spread into, so they don't take over the board. Tokens: 2 sit side by side, 3 or more
// are one pile. Lands: up to 3 side by side, more in 3 even piles.
export const MAX_PILES = 3;
export const mostPiles = (n, token) => (token ? (n <= 2 ? n : 1) : Math.min(n, MAX_PILES));

// Stacks of identical cards: how many piles each stack becomes. Start with one pile per stack and
// keep splitting the biggest pile while everything still fits (`fits(counts)`), so cards spread
// out over free space first and stack only once it runs out; never past `max` piles a stack (a number, or one for each stack).
export function splitStacks(sizes, fits, max = MAX_PILES) {
  const most = i => (Array.isArray(max) ? max[i] : max), k = sizes.map(() => 1), done = sizes.map((n, i) => n <= 1 || most(i) <= 1);
  for (;;) {
    let best = -1;
    for (let i = 0; i < sizes.length; i++) if (!done[i] && (best < 0 || sizes[i] / k[i] > sizes[best] / k[best])) best = i;
    if (best < 0) return k;
    k[best]++;
    if (!fits(k)) { k[best]--; done[best] = true; }         // adding piles only takes more room
    else if (k[best] >= Math.min(sizes[best], most(best))) done[best] = true;
  }
}

// Spread the stacks of one area (at most `max` piles a stack). `sizes`: cards in each stack; `need(counts, cw)`: the height the area
// needs at card width cw with counts[i] piles for stack i; H: the height there is. Cards spread at the
// comfortable width, or at the width the stacks alone need if that's smaller; on a board too small even
// for that, they still spread sideways as long as that takes no more lines.
export function spreadIn(sizes, need, H, min, comfort, max = MAX_PILES) {
  const ones = sizes.map(() => 1);
  const cw = largest(c => need(ones, c) <= H, min, comfort);
  const room = Math.max(H, need(ones, cw));
  return splitStacks(sizes, k => need(k, cw) <= room + 0.01, max);
}

// Split a list into k runs, as even as possible, bigger runs first.
export function chunks(list, k) {
  k = Math.max(1, Math.min(k, list.length));
  const out = [];
  for (let i = 0, at = 0; i < k; i++) {
    const m = Math.ceil((list.length - at) / (k - i));
    out.push(list.slice(at, at + m));
    at += m;
  }
  return out;
}
