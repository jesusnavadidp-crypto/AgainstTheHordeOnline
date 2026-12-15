// Resolving: the steps of an effect one after another, each worked out only when its turn comes, so it sees what the ones
// before it did ("scry 2, then draw two cards"; "create two Zombies, then draw a card for each Zombie you control").
// It knows nothing about the page, the room or the cards: what it needs is passed in, so a test (or a server) can run it too.

/**
 * Runs `steps` in order. Resolves to true when all were done, false when it had to stop.
 * - plan(i, n): what step i does now (planStep); n: a number worked out earlier, to use instead of counting again
 * - send(action): applies an action; resolves to false when it didn't go through
 * - ask({ key, n }, at, of): an ability the players do in a dialog; resolves when the dialog is closed. `at` of `of`: which in a row
 * - alive(): false once there is nothing to go on with (it was undone, the game was left)
 */
export async function resolveSteps(steps, { plan, send, ask, alive = () => true }) {
  const fixed = [], seen = new Set();
  for (let i = 0; i < steps.length; i++) {
    const same = steps[i].same;
    if (same && !seen.has(same)) {           // "…, where X is …": one X for all of these, worked out now
      seen.add(same);
      steps.forEach((st, j) => { if (st.same === same) { const p = plan(j); if (!p.guess && typeof p.n === 'number') fixed[j] = p.n; } });
    }
    const p = plan(i, fixed[i]);
    for (const a of p.actions || []) if (!alive() || !(await send(a))) return false;
    for (let k = 1; p.ask && k <= p.ask.runs; k++) {
      if (!alive()) return false;
      await ask({ key: p.ask.key, n: p.ask.n }, k, p.ask.runs);
    }
  }
  return alive();
}
