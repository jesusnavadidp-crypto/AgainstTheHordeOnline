import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offers, wantedPeers, planPeers, signalAction, normVolume, normVolumes, speakingNext, failPlan, GRACE_MS } from '../horde/js/voicerules.js';

const pl = (id, voice = null) => ({ id, name: id, online: true, voice, muted: false });
const peers = (o) => new Map(Object.entries(o));

test('exactly one side of a pair offers', () => {
  assert.notEqual(offers('a', 'b'), offers('b', 'a'));
});

test('wanted peers are the others in voice', () => {
  assert.deepEqual(wantedPeers('a', [pl('a', 's1'), pl('b', 's2'), pl('c')]), [{ id: 'b', sid: 's2' }]);
  assert.deepEqual(wantedPeers('a', undefined), []);
});

test('plan: connect new, replace a changed sid, leave matching ones alone', () => {
  const players = [pl('a', 's1'), pl('b', 'sb2'), pl('c', 'sc'), pl('d', 'sd')];
  const plan = planPeers('a', players, peers({ b: { sid: 'sb1' }, c: { sid: 'sc' } }), 0);
  assert.deepEqual(plan.connect, [{ id: 'd', sid: 'sd' }]);
  assert.deepEqual(plan.replace, [{ id: 'b', sid: 'sb2' }]);
  assert.deepEqual([plan.missing, plan.back, plan.drop], [[], [], []]);
});

test('plan: a peer that vanishes gets a grace time, is kept if it returns, dropped if not', () => {
  const players = [pl('a', 's1'), pl('b')];
  const p = planPeers('a', players, peers({ b: { sid: 'sb' } }), 1000);
  assert.deepEqual([p.missing, p.drop], [['b'], []]);
  const soon = planPeers('a', players, peers({ b: { sid: 'sb', missingSince: 1000 } }), 1000 + GRACE_MS - 1);
  assert.deepEqual([soon.missing, soon.drop], [[], []]);
  const late = planPeers('a', players, peers({ b: { sid: 'sb', missingSince: 1000 } }), 1000 + GRACE_MS);
  assert.deepEqual(late.drop, ['b']);
  const back = planPeers('a', [pl('a', 's1'), pl('b', 'sb')], peers({ b: { sid: 'sb', missingSince: 1000 } }), 5000);
  assert.deepEqual([back.back, back.drop, back.replace], [['b'], [], []]);
});

test('plan: a player who left the list entirely is dropped too, and me is never a peer', () => {
  const p = planPeers('a', [pl('a', 's1')], peers({ z: { sid: 'x', missingSince: 0 } }), GRACE_MS);
  assert.deepEqual(p.drop, ['z']);
  assert.deepEqual(planPeers('a', [pl('a', 's1')], peers({}), 0).connect, []);
});

test('signals: stale ones are dropped', () => {
  const me = 'b', msg = (o) => ({ from: 'a', sid: 'sa', toSid: 'sb', data: { cand: {} }, ...o });
  const peer = { sid: 'sa' };
  assert.equal(signalAction(me, 'sb', peer, msg()), 'apply');
  assert.equal(signalAction(me, 'sb', peer, msg({ toSid: 'old' })), 'drop');
  assert.equal(signalAction(me, 'sb', peer, msg({ sid: 'older' })), 'drop');
  assert.equal(signalAction(me, null, peer, msg()), 'drop');
  assert.equal(signalAction(me, 'sb', peer, msg({ data: null })), 'drop');
  // b answers a's offers (a < b); an offer from b to a, or an answer from a to b, is the wrong way round.
  assert.equal(signalAction(me, 'sb', peer, msg({ data: { desc: { type: 'offer' } } })), 'apply');
  assert.equal(signalAction(me, 'sb', peer, msg({ data: { desc: { type: 'answer' } } })), 'drop');
  assert.equal(signalAction('a', 'sa', { sid: 'sb' }, { from: 'b', sid: 'sb', toSid: 'sa', data: { desc: { type: 'answer' } } }), 'apply');
  assert.equal(signalAction('a', 'sa', { sid: 'sb' }, { from: 'b', sid: 'sb', toSid: 'sa', data: { desc: { type: 'offer' } } }), 'drop');
});

test('signals: an offer from someone not held yet creates the peer, only on the answering side', () => {
  const offer = { from: 'a', sid: 'sa', toSid: 'sb', data: { desc: { type: 'offer', sdp: 'x' } } };
  assert.equal(signalAction('b', 'sb', null, offer), 'create');
  assert.equal(signalAction('b', 'sb', null, { ...offer, data: { cand: {} } }), 'drop');
  assert.equal(signalAction('b', 'sb', null, { ...offer, data: { desc: { type: 'answer' } } }), 'drop');
  assert.equal(signalAction('a', 'sa', null, { ...offer, from: 'b', toSid: 'sa' }), 'drop', 'a would be the offerer, so b must not offer');
});

test('volume is clamped and defaults to full', () => {
  assert.equal(normVolume(0.4), 0.4);
  assert.equal(normVolume('0.5'), 0.5);
  assert.equal(normVolume(7), 1);
  assert.equal(normVolume(-2), 0);
  for (const bad of [undefined, null, NaN, 'loud', '', {}, Infinity]) assert.equal(normVolume(bad), 1);
});

test('saved volumes keep only sane entries', () => {
  assert.deepEqual(normVolumes({ a: 0.3, b: 9, c: 'x', d: null }), { a: 0.3, b: 1 });
  assert.deepEqual(normVolumes(null), {});
  assert.deepEqual(normVolumes([1, 2]), {});
});

test('speaking has hysteresis', () => {
  assert.equal(speakingNext(false, 0.02), false);
  assert.equal(speakingNext(false, 0.05), true);
  assert.equal(speakingNext(true, 0.02), true);
  assert.equal(speakingNext(true, 0.005), false);
});

test('a failed connection: offerer restarts a few times, answerer waits', () => {
  assert.equal(failPlan('a', 'b', 0), 'restart');
  assert.equal(failPlan('a', 'b', 3), 'give-up');
  assert.equal(failPlan('b', 'a', 0), 'wait');
});
