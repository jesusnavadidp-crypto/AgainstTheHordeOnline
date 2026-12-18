// Resolving what is on the top of the stack: which of its steps comes next, as one action. How far it got, and what was chosen
// or counted, is in the game state (stack.js), so it can be undone, taken up again after a reload, or finished by another player.
// Each step is worked out only when its turn comes, so it sees what the ones before it did ("scry 2, then draw two cards").
// Pure: it knows nothing of the page or the room.

/**
 * What happens next. `line`: planLine() of the item as things are now. One of:
 * - { action }: send it. It does the step, or takes the item off the stack after the last one
 * - { ask: { key, n, at, of }, done(acts) }: an ability the players do in a dialog (scry, cascade), time `at` of `of`. Send
 *   done(what they chose to do). With `die`: `n` dice (or coins) to roll; send done([the ROLL])
 * - { need: 'token', step, key }: the card data of the token it makes
 * - { need: 'choice' }: a player must choose first
 */
export function nextStep(item, line) {
  const { steps, plans, keys, choice } = line, i = item.at, st = steps[i], p = plans[i];
  if (line.short || (line.aim?.options.length > 1 && line.aim.chosen === undefined)) return { need: 'choice' };
  if (!st) return { action: { t: 'STACK_POP', ids: [item.id] } };
  if (p.missing) return { need: 'token', step: st.then || st, key: keys[i] };
  if (p.pick && !p.pick.upTo && p.pick.chosen.length < p.pick.need) return { need: 'choice' };
  // With the first step goes all that was chosen on the screen; then the numbers worked out: one X for all the steps of its
  // sentence ("…, where X is …") and for every time of a step done several times.
  const first = !i && !item.run, vals = first ? { ...choice.vals } : {};
  steps.forEach((x, j) => { if ((j === i || (j > i && st.same && x.same === st.same)) && vals[keys[j]] === undefined && !plans[j].guess && !plans[j].waits && typeof plans[j].n === 'number') vals[keys[j]] = plans[j].n; });
  const step = (acts, more) => ({ t: 'STACK_STEP', id: item.id, at: i, ...(item.run && { run: item.run }), acts, ...(more && { more }), ...(Object.keys(vals).length && { vals }),
    ...(first && Object.keys(choice.picks).length && { picks: choice.picks }), ...(first && line.modal && { modes: line.on }),
    ...(first && line.aim?.chosen !== undefined && { who: line.aim.chosen }) });
  if (!p.ask) return { action: step(p.actions) };
  const at = (item.run || 0) + 1;
  return { ask: { key: p.ask.key, n: p.ask.n, at, of: p.ask.runs, ...(p.ask.die && { die: p.ask.die, coin: !!p.ask.coin }) }, done: acts => step(acts, at < p.ask.runs) };
}
