// What a triggered ability or a spell does. Pure (no DOM, no clock). The parts are in effects/: words, amounts, groups, read
// (text → steps), steps (a step → ordinary actions), conditions, hands, tokens, line (all of it for
// one thing on the stack), resolve (its next step, as an action) and setoff (what actions put on the stack).
// A clause it doesn't fully understand sets `check` and adds no step: a wrong step is worse than a missing one.
// The contract is in docs/ABILITIES.md ("effects.js").
export { parseGroup, select } from './effects/groups.js';
export { readEffects, readModes } from './effects/read.js';
export { STEPS, planStep } from './effects/steps.js';
export { handSeats, splitHands, stepsOf } from './effects/hands.js';
export { nextStep } from './effects/resolve.js';
export { automatic, planLine } from './effects/line.js';
export { eventsOf, setOff } from './effects/setoff.js';
export { pickToken } from './effects/tokens.js';
