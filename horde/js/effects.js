// What a triggered ability or a spell does. Pure (no DOM, no clock). The parts are in effects/: words, amounts, groups, read
// (text → steps), steps (a step → ordinary actions), hands, tokens and resolve (running the steps in order).
// A clause it doesn't fully understand sets `check` and adds no step: a wrong step is worse than a missing one.
// The contract is in docs/ABILITIES.md ("effects.js").
export { parseGroup, select } from './effects/groups.js';
export { readEffects, readModes } from './effects/read.js';
export { STEPS, planStep } from './effects/steps.js';
export { handSeats, splitHands, stepsOf } from './effects/hands.js';
export { resolveSteps } from './effects/resolve.js';
export { pickToken } from './effects/tokens.js';
