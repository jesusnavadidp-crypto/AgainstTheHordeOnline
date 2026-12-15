// Voice chat rules, with no browser APIs: who to connect to, who offers, which signals are stale.
// ui/voice.js does the WebRTC; everything it has to decide comes from here.

export const GRACE_MS = 10000;     // a peer missing from the player list this long is closed (covers a reconnect)
export const MAX_RESTARTS = 3;     // ICE restarts per peer before giving up
export const STALE_MS = 20000;     // a connection that isn't up this long counts as failed

// Exactly one side of a pair makes the offer, so the two never offer at once.
export const offers = (meId, otherId) => meId < otherId;

// Who we should be talking to: players in voice, other than me.
export const wantedPeers = (meId, players) => (players || []).filter(p => p && p.voice && p.id !== meId).map(p => ({ id: p.id, sid: p.voice }));

// Compare the wanted peers with the ones we hold ({sid, missingSince}) and say what to do.
// connect: new peers. replace: their voice session changed. missing: just left the list (starts the grace clock).
// back: reappeared inside the grace time. drop: gone for longer than the grace time.
export function planPeers(meId, players, peers, now, grace = GRACE_MS) {
  const plan = { connect: [], replace: [], missing: [], back: [], drop: [] };
  const want = new Map(wantedPeers(meId, players).map(p => [p.id, p.sid]));
  for (const [id, sid] of want) {
    const p = peers.get(id);
    if (!p) plan.connect.push({ id, sid });
    else if (p.sid !== sid) plan.replace.push({ id, sid });
    else if (p.missingSince != null) plan.back.push(id);
  }
  for (const [id, p] of peers) {
    if (want.has(id)) continue;
    if (p.missingSince == null) plan.missing.push(id);
    else if (now - p.missingSince >= grace) plan.drop.push(id);
  }
  return plan;
}

// What to do with an incoming signal: 'drop' (stale or not for us), 'apply' (to the peer we have),
// or 'create' (an offer from someone we don't hold yet: they started before our player list caught up).
export function signalAction(meId, mySid, peer, msg) {
  if (!mySid || !msg || typeof msg.from !== 'string' || !msg.data || typeof msg.data !== 'object') return 'drop';
  if (msg.toSid !== mySid) return 'drop';                    // meant for an earlier session of ours
  const type = msg.data.desc?.type;
  if (type === 'offer' && offers(meId, msg.from)) return 'drop';     // only one side offers
  if (type === 'answer' && !offers(meId, msg.from)) return 'drop';
  if (peer) return peer.sid === msg.sid ? 'apply' : 'drop';  // a replaced session is handled by the player list
  return type === 'offer' ? 'create' : 'drop';
}

// Volume as the audio element wants it: 0 to 1, 1 when missing or garbage.
export function normVolume(v) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1;
}

// Saved volumes ({playerId: 0..1}): keep sane entries only.
export function normVolumes(o) {
  const out = {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  for (const [k, v] of Object.entries(o).slice(0, 50)) if (typeof v === 'number' && Number.isFinite(v)) out[k.slice(0, 64)] = normVolume(v);
  return out;
}

// Speaking with a little hysteresis, so the glow doesn't flicker: `rms` is 0..1 loudness.
export function speakingNext(was, rms) { return rms > (was ? 0.012 : 0.03); }

// A connection that is down and what to do: offerers restart ICE (up to the limit), answerers wait for that.
export function failPlan(meId, otherId, restarts) {
  if (!offers(meId, otherId)) return 'wait';
  return restarts < MAX_RESTARTS ? 'restart' : 'give-up';
}
