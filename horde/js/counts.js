// Numbers the table shows big: the Horde's life (its library) and the count on the big reveal.
// Pure (no DOM): hordelife.js and reveal.js draw them. Tested in test/counts.test.js.

// How the Horde-life number reacts when the library goes from `was` to `n` cards, while the cards in its
// graveyard and exile went from `out0` to `out`: 'gain' (it grew: a count-up and a gold flash), 'hit'
// (milled or dealt damage: a count-down and a red flash), 'count' (it revealed or drew: just a count-down),
// or null (no change, or nothing to compare with yet).
export function lifeChange(was, n, out0, out) {
  if (was == null || was === n) return null;
  if (n > was) return 'gain';
  return out > out0 ? 'hit' : 'count';
}

// One step of a count from `shown` to `to`: about 0.9 s in all, at most one card per step while
// that is fast enough, bigger steps for big changes. Returns { every: ms between steps, by: cards per step }.
export function countSteps(shown, to) {
  const steps = Math.abs(to - shown) || 1, every = Math.max(16, Math.min(90, 900 / steps));
  return { every, by: Math.ceil(steps * every / 900) };
}

// The label over the card being shown on the big reveal (the card at `revealSeen` in the reveal zone).
// Only the cards revealed from the library are numbered, against the number the Horde reveals this turn
// (opts.draws, fewer if its library runs out), so the total doesn't move as tokens turn up: a token is an
// extra that keeps the Horde revealing. Cards recast from its hand or graveyard are counted on their own.
// Returns { kind: 'card' | 'token' | 'recast', n, of }, or null when nothing waits to be seen.
export function revealCount(s) {
  const z = s.zones, seen = s.revealSeen || 0, id = z.reveal[seen];
  if (id == null) return null;
  const recast = c => c.castFromGy || c.castFromHand;
  const real = c => !c.token && !recast(c);
  const c = s.cards[id];
  if (c.token) return { kind: 'token' };
  const cards = z.reveal.map(i => s.cards[i]);
  if (recast(c)) {
    const all = cards.filter(recast);
    return { kind: 'recast', n: all.indexOf(c) + 1, of: all.length };
  }
  const got = cards.filter(real).length;
  const more = s.phase === 'horde' ? Math.max(0, Math.min(z.library.length, (s.opts.draws || 1) - got)) : 0;
  return { kind: 'card', n: cards.slice(0, seen + 1).filter(real).length, of: got + more };
}

// How a floating "+N" / "−N" over a number looks. `good`: true, always green (poison counters);
// false, the Survivors' life (a loss is red and darkens the screen); 'signed', the Horde's life (its
// library or Horde life): a loss is damage, red like the Survivors' (but no dark screen), a gain green.
// Returns { heal: green, hurt: the dark screen and shake of the Survivors' life }.
export function floatTone(d, good) {
  if (good === 'signed') return { heal: d > 0, hurt: false };
  return { heal: d > 0 || !!good, hurt: d < 0 && !good };
}
