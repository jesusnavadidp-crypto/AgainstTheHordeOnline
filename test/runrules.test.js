// How long each thing stays in front when the stack resolves one after another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { READ, beat, newPace, summary } from '../horde/js/ui/runrules.js';

const x = (ref, b, extra) => ({ kind: 'trigger', ref, when: 'enters', i: 0, b, ...extra });
const run = items => { let pace = newPace(); return items.map(i => { const r = beat(pace, i); pace = r.pace; return r; }); };

test('every trigger just set off can be read, the same card again too', () => {
  const r = run([x('warden', 1), x('pridemate', 2), x('titan', 1), x('warden', 3), x('pridemate', 4)]);
  assert.deepEqual(r.map(b => b.wait), Array(5).fill(READ));
  assert.ok(r.every(b => !b.quick));
});
test('repeats that were already waiting go by fast', () => {
  const r = run([x('artist', 1), x('cutthroat', 1), x('artist', 1), x('cutthroat', 1), x('artist', 1)]);
  assert.deepEqual(r.map(b => b.quick), [false, false, true, true, true]);
  assert.ok(r[2].wait < READ / 5);
});
test('a long chain picks up speed, down to half the time', () => {
  const r = run(Array.from({ length: 40 }, (_, i) => x('a', i + 1)));
  assert.equal(r[5].wait, READ);
  assert.ok(r[6].wait < READ && r[7].wait < r[6].wait);
  assert.equal(r[39].wait, READ / 2);
  assert.equal(r[39].pace.n, 40);
});
test('a spell stays longer, and never goes by fast', () => {
  const s = x('bolt', 1, { kind: 'spell' }), r = run([s, s]);
  assert.ok(r[0].wait > READ && !r[1].quick);
});
test('what Finish now did', () => {
  assert.equal(summary(100, 50), '100 resolved: you gain 50 life.');
  assert.equal(summary(20, -20), '20 resolved: you lose 20 life.');
  assert.equal(summary(3, 0), '3 resolved.');
});
