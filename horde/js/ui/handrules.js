// Your hand's carousel: which card is the big one. It follows the pointer's x against the cards' RESTING
// slots (where they sit when none is enlarged), never :hover, because the enlarged card and its sliding
// neighbours move under the pointer and would make the immediate neighbour impossible to reach. Pure, tested.

/**
 * The slot under x: `slots` are the cards' resting boxes, left to right, [{ left, width }]. Slot i runs from
 * its resting left edge to the next one's (so cards that overlap still get one slot each); the first slot
 * extends to the left and the last to the right without limit. -1 with no cards.
 */
export function slotAt(x, slots) {
  if (!slots.length) return -1;
  let k = 0;
  for (let i = 1; i < slots.length && x >= slots[i].left; i++) k = i;
  return k;
}

/**
 * What the pointer at (x, y) means for the hand: 'pick' (choose the card by slot), 'keep' (over the enlarged
 * card above the row: keep whichever is enlarged) or null (away: nothing enlarged). `row` is the hand row's
 * box { left, right, top, bottom } with the cards' horizontal extent; `big` the enlarged card's box or null.
 */
export function handZone(x, y, row, big) {
  const inside = (r, y0, y1) => x >= r.left && x <= r.right && y >= y0 && y <= y1;
  const wide = big ? { left: Math.min(row.left, big.left), right: Math.max(row.right, big.right) } : row;
  if (inside(wide, row.top, row.bottom)) return 'pick';
  if (big && inside(big, big.top, big.bottom)) return 'keep';
  return null;
}

/** The enlarged card's box, from the resting card box `r` { left, width, top, height }: it scales by `hz` around its bottom centre and lifts 8px (as the CSS does). */
export function bigBox(r, hz) {
  const w = r.width * hz, h = r.height * hz, cx = r.left + r.width / 2, bottom = r.top + r.height - 8;
  return { left: cx - w / 2, right: cx + w / 2, top: bottom - h, bottom };
}

/** The card width that shows `n` hand cards within `w` × `h`, 8px apart, in one row or two, whichever makes them bigger: to choose from them on a phone. */
export function handRows(n, w, h) {
  const size = rows => { const cols = Math.ceil(n / rows); return Math.min((w - (cols - 1) * 8) / cols, (h - (rows - 1) * 8) / rows / 1.4, 110); };
  return Math.max(30, Math.floor(Math.max(size(1), size(2))));
}
/** How far the enlarged card, `w` wide around `cx`, moves sideways to stay inside a window `vw` wide. */
export const nudge = (cx, w, vw) => (w >= vw - 16 ? vw / 2 - cx : Math.max(0, 8 - (cx - w / 2)) - Math.max(0, cx + w / 2 - (vw - 8)));
