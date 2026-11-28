// Numbers the table shows big: the Horde's life (its library).
// Pure (no DOM): hordelife.js draws it. Tested in test/counts.test.js.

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

