// How long each thing on the stack stays in front when they resolve one after another (stack.js). Pure, so it is tested.

/** A trigger's time in front, in ms: enough to read it (playtest 2026-12-18). */
export const READ = 700;
const SPELL = 1.5, REPEAT = 70, FULL = 6, FASTEST = .5;
/** After this many in a row it stops and asks: it may go on forever. */
export const LONGEST = 200;

/** A run of them: what was seen, when the last one was put on (`b`), how many took their full time, and how many in all. */
export const newPace = () => ({ seen: [], b: null, slow: 0, n: 0 });
const keyOf = x => [x.ref, x.when, x.i, x.text || ''].join('|');
/** The next one's turn: { wait, quick, pace: the run after it }. `quick`: a repeat that was already waiting, which goes by fast; one
 *  that was just set off always gets its time. After the first few, each takes a little less, down to half. */
export function beat(pace, item) {
  const key = keyOf(item), quick = item.kind !== 'spell' && pace.seen.includes(key) && item.b === pace.b;
  const wait = quick ? REPEAT : Math.round(READ * (item.kind === 'spell' ? SPELL : 1) * Math.max(FASTEST, .85 ** Math.max(0, pace.slow - FULL + 1)));
  return { wait, quick, pace: { seen: pace.seen.includes(key) ? pace.seen : [...pace.seen, key], b: item.b, slow: pace.slow + (quick ? 0 : 1), n: pace.n + 1 } };
}
/** What "Finish now" did, in a line. `life`: the change in the Survivors' life. */
export const summary = (n, life) => `${n} resolved${life ? `: you ${life > 0 ? 'gain' : 'lose'} ${Math.abs(life)} life` : ''}.`;
