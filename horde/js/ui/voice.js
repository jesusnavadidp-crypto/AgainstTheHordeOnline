// Voice chat: a WebRTC audio mesh between the players in a room. Signalling goes through the room server
// (see PROTOCOL.md); the rules (who connects, who offers, stale signals) are in ../voicerules.js.
// Opt-in: the microphone is only asked for when the player presses Join voice, and every way out of voice
// (Leave, leaving the room, being replaced, closing the page) stops the mic tracks.
//
// room.js hands the voice part of `joined`, `players`, `signal` and errors to voiceMessage() *before* its
// queue, which waits for combat animations: calls must not stall behind those.
import { esc } from '../view.js';
import { $ } from './dom.js';
import { store } from './store.js';
import { toast } from './fx.js';
import { STALE_MS, failPlan, normVolume, normVolumes, offers, planPeers, signalAction, speakingNext, GRACE_MS } from '../voicerules.js';

const DEFAULT_ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const VOL_KEY = 'horde.voice.vol';

// The server's view of the room, kept here because room.js's own copy lags behind its queue.
let ctx = { room: null, meId: null, players: [], ice: DEFAULT_ICE };
let sid = null, muted = false, joining = false, joinToken = 0;
let stream = null, audioCtx = null, local = null;     // my microphone, and its level meter
let announced = false, netOnline = true;              // is my sid known to the server on this socket?
let shownOnce = false, graceTimer = null, meter = null;
const peers = new Map();                              // player id -> one RTCPeerConnection and its audio
const talking = new Set();
const pmuted = new Set();                             // players I muted for myself (this session only)
let vols = {};
try { vols = normVolumes(JSON.parse(localStorage.getItem(VOL_KEY))); } catch {}

const nameOf = id => ctx.players.find(p => p.id === id)?.name || 'that player';
const live = p => peers.get(p.id) === p;

/* =================== messages from room.js =================== */
export function voiceMessage(m) {
  switch (m.t) {
    case 'joined': {
      const was = ctx.room;
      ctx = { room: m.room, meId: m.you.id, players: m.players || [], ice: Array.isArray(m.ice) && m.ice.length ? m.ice : DEFAULT_ICE };
      if (sid && was && was !== m.room) leaveVoice();
      else if (sid) { announce(); sync(); }   // the server forgot our voice flag with the old socket: say it again, same sid
      voiceRoom(); break;
    }
    case 'players': ctx.players = m.players || []; sync(); voiceRoom(); break;
    case 'signal': onSignal(m); break;
    case 'error': if (m.code === 'no-room' || m.code === 'outdated' || m.code === 'replaced') leaveVoice(); break;
  }
}
export function voiceStatus(st) { netOnline = st === 'online'; if (!netOnline) announced = false; }

function announce() {
  if (!sid || !store.net || !netOnline) return;
  store.net.send({ t: 'voice', sid, muted });
  announced = true;
}

/* =================== joining and leaving =================== */
async function joinVoice() {
  if (sid || joining || !store.online) return;
  if (!navigator.mediaDevices?.getUserMedia) return say('Voice needs a secure page (https). This page can\'t use the microphone.');
  if (!window.RTCPeerConnection) return say('This browser can\'t do voice chat.');
  const token = ++joinToken;
  joining = true; say(''); refresh();
  // Made here, inside the click, so the browser lets it run even if the permission prompt takes a while.
  let ac = null;
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); ac.resume?.(); } catch {}
  let s;
  try {
    s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    if (token === joinToken) { joining = false; say(micError(e)); refresh(); }
    ac?.close().catch(() => {});
    return;
  }
  // Left (or left the room) while the permission prompt was open: the late stream must not keep the mic on.
  if (token !== joinToken || !store.online) { s.getTracks().forEach(t => t.stop()); ac?.close().catch(() => {}); return; }
  joining = false;
  stream = s; audioCtx = ac; muted = false; sid = crypto.randomUUID();
  for (const t of s.getAudioTracks()) t.onended = () => { if (stream === s) { say('Your microphone stopped, so you left voice.'); leaveVoice(); } };
  if (audioCtx) local = meterFor(s);
  meter = setInterval(tick, 100);
  announce(); sync();
  if (!shownOnce) { shownOnce = true; openPop(true); }
  refresh();
}

function micError(e) {
  const n = e?.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Microphone permission was denied. Allow it in your browser\'s site settings, then press Join voice again.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No microphone found. Plug one in and try again.';
  if (n === 'NotReadableError' || n === 'AbortError') return 'The microphone is busy or can\'t be used right now.';
  return 'Couldn\'t start the microphone.';
}

export function leaveVoice() {
  joinToken++; joining = false;
  const was = sid;
  for (const p of [...peers.values()]) closePeer(p);
  stream?.getTracks().forEach(t => t.stop());   // the browser's mic indicator goes off
  stream = null; local = null;
  audioCtx?.close().catch(() => {}); audioCtx = null;
  clearInterval(meter); meter = null; clearTimeout(graceTimer); graceTimer = null;
  talking.clear();
  sid = null; muted = false; announced = false;
  if (was && store.net && netOnline) store.net.send({ t: 'voice', sid: null, muted: false });
  refresh(); paint();
}

function toggleMute() {
  if (!sid) return;
  muted = !muted;
  stream?.getAudioTracks().forEach(t => { t.enabled = !muted; });
  announce(); refresh();
}

/* =================== peers =================== */
function sync() {
  if (!sid || !announced || !ctx.meId) return;
  const now = Date.now();
  const plan = planPeers(ctx.meId, ctx.players, peers, now);
  for (const id of plan.back) peers.get(id).missingSince = null;
  for (const id of plan.missing) peers.get(id).missingSince = now;   // might just be a reconnect: keep the call a while
  for (const { id, sid: s } of plan.replace) { closePeer(peers.get(id)); addPeer(id, s); }
  for (const id of plan.drop) closePeer(peers.get(id));
  for (const { id, sid: s } of plan.connect) addPeer(id, s);
  clearTimeout(graceTimer); graceTimer = null;
  if ([...peers.values()].some(p => p.missingSince != null)) graceTimer = setTimeout(sync, GRACE_MS + 100);
}

function addPeer(id, theirSid) {
  const pc = new RTCPeerConnection({ iceServers: ctx.ice });
  const p = { id, sid: theirSid, pc, audio: null, src: null, analyser: null, cands: [], chain: Promise.resolve(), restarts: 0, state: 'connecting', missingSince: null, timer: null, waiting: false, speaking: false };
  peers.set(id, p);
  for (const t of stream.getTracks()) pc.addTrack(t, stream);
  pc.onicecandidate = e => { if (e.candidate && live(p)) sendSignal(p, { cand: e.candidate.toJSON() }); };
  pc.ontrack = e => attachAudio(p, e.streams[0] || new MediaStream([e.track]));
  pc.onconnectionstatechange = () => onState(p);
  arm(p, STALE_MS);
  if (offers(ctx.meId, id)) run(p, () => makeOffer(p, false));
  refresh();
  return p;
}

function closePeer(p) {
  if (!p) return;
  peers.delete(p.id);
  clearTimeout(p.timer);
  p.pc.onicecandidate = p.pc.ontrack = p.pc.onconnectionstatechange = null;
  try { p.pc.close(); } catch {}
  try { p.src?.disconnect(); } catch {}
  if (p.audio) { p.audio.srcObject = null; p.audio.remove(); }
  talking.delete(p.id);
  refresh(); paint();
}

// One thing at a time per peer, so a description is always applied before the candidates that follow it.
function run(p, fn) { p.chain = p.chain.then(() => live(p) && fn()).catch(e => console.warn('voice:', e)); }

async function makeOffer(p, restart) {
  await p.pc.setLocalDescription(await p.pc.createOffer({ iceRestart: restart }));
  sendSignal(p, { desc: p.pc.localDescription.toJSON() });
}

function sendSignal(p, data) {
  // Offline, nothing is queued: stale signals would be useless, and the failure timer restarts the connection.
  if (!sid || !announced || !netOnline) return;
  store.net?.send({ t: 'signal', to: p.id, sid, toSid: p.sid, data });
}

function onSignal(m) {
  let p = peers.get(m.from);
  const act = signalAction(ctx.meId, sid, p, m);
  if (act === 'drop') return;
  if (act === 'create') p = addPeer(m.from, m.sid);
  const { desc, cand } = m.data;
  if (desc && typeof desc.sdp === 'string') run(p, async () => {
    await p.pc.setRemoteDescription({ type: desc.type, sdp: desc.sdp });
    for (const c of p.cands.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
    if (desc.type === 'offer') {
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      sendSignal(p, { desc: p.pc.localDescription.toJSON() });
    }
  });
  else if (cand && typeof cand === 'object') run(p, async () => {
    if (!p.pc.remoteDescription) p.cands.push(cand);   // arrived before the offer or answer it belongs to
    else await p.pc.addIceCandidate(cand).catch(() => {});
  });
}

/* =================== connection health =================== */
function arm(p, ms) { clearTimeout(p.timer); p.timer = setTimeout(() => { if (live(p) && p.pc.connectionState !== 'connected') failed(p); }, ms); }

function onState(p) {
  const st = p.pc.connectionState;
  if (st === 'connected') { clearTimeout(p.timer); p.state = 'connected'; p.waiting = false; p.restarts = 0; refresh(); }
  else if (st === 'disconnected') arm(p, 5000);   // often comes back by itself
  else if (st === 'failed') failed(p);
}

function failed(p) {
  const what = failPlan(ctx.meId, p.id, p.restarts);
  if (what === 'restart') { p.restarts++; p.state = 'connecting'; run(p, () => makeOffer(p, true)); arm(p, STALE_MS); }
  else if (what === 'wait' && !p.waiting) { p.waiting = true; p.state = 'connecting'; arm(p, STALE_MS); }   // the other side restarts
  else { p.state = 'failed'; say(`Couldn't connect voice with ${nameOf(p.id)}. One of your networks may be blocking it.`); }
  refresh();
}

/* =================== audio =================== */
function attachAudio(p, ms) {
  if (!live(p)) return;
  if (!p.audio) { p.audio = document.createElement('audio'); p.audio.autoplay = true; p.audio.playsInline = true; $('#voice').appendChild(p.audio); }
  p.audio.srcObject = ms;
  applyVol(p);
  p.audio.play?.().catch(() => {});
  if (audioCtx) {
    try { p.src?.disconnect(); } catch {}
    p.src = audioCtx.createMediaStreamSource(ms);
    p.analyser = audioCtx.createAnalyser(); p.analyser.fftSize = 512;
    p.src.connect(p.analyser);   // not to the speakers: the <audio> element plays it
  }
}
function applyVol(p) { if (p.audio) { p.audio.volume = normVolume(vols[p.id]); p.audio.muted = pmuted.has(p.id); } }

function meterFor(s) {
  const src = audioCtx.createMediaStreamSource(s), analyser = audioCtx.createAnalyser();
  analyser.fftSize = 512; src.connect(analyser);
  return { src, analyser, speaking: false, buf: new Uint8Array(analyser.fftSize) };
}
function level(a, buf) {
  a.getByteTimeDomainData(buf);
  let sum = 0;
  for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
  return Math.sqrt(sum / buf.length);
}
// About 10 times a second, and it only touches the page when somebody starts or stops speaking.
function tick() {
  let changed = false;
  const upd = (id, m, now) => { if (m.speaking !== now) { m.speaking = now; now ? talking.add(id) : talking.delete(id); changed = true; } };
  if (local) upd(ctx.meId, local, !muted && speakingNext(local.speaking, level(local.analyser, local.buf)));
  for (const p of peers.values()) {
    if (!p.analyser) continue;
    p.buf ||= new Uint8Array(p.analyser.fftSize);
    const silent = pmuted.has(p.id) || ctx.players.find(x => x.id === p.id)?.muted;
    upd(p.id, p, !silent && speakingNext(p.speaking, level(p.analyser, p.buf)));
  }
  if (changed) paint();
}

/* =================== the page =================== */
// Glow and muted marks on the room chip's avatars (renderRoom rebuilds them, so this runs after every render) and the popover rows.
function paint() {
  for (const el of document.querySelectorAll('#room-players .pl, #voice-list li')) {
    const id = el.dataset.id, pl = ctx.players.find(p => p.id === id);
    el.classList.toggle('talking', talking.has(id));
    el.classList.toggle('vmuted', !!(pl?.voice && pl.muted) || (id === ctx.meId && !!sid && muted));
  }
}

function say(t) {
  const el = $('#voice-msg');
  el.textContent = t; el.classList.toggle('bad', !!t);
  if (t) { toast(t); openPop(true); }
}

let listKey = '';
function refresh() {
  const wrap = $('#voice');
  if (!wrap || wrap.hidden) return;
  const b = $('#btn-voice');
  b.disabled = joining;
  b.classList.toggle('live', !!sid);
  if (sid) { b.textContent = muted ? 'Unmute' : 'Mute'; b.setAttribute('aria-label', 'Mute microphone'); b.setAttribute('aria-pressed', String(muted)); }
  else { b.textContent = joining ? 'Joining…' : 'Join voice'; b.setAttribute('aria-label', 'Join voice chat'); b.removeAttribute('aria-pressed'); }
  $('#btn-voice-leave').hidden = !sid && !joining;
  // Rows: everyone in voice (me from my own state, as the server may not have echoed it yet).
  const rows = ctx.players.filter(p => p.voice && p.id !== ctx.meId).map(p => ({ id: p.id, name: p.name, muted: p.muted, st: peers.get(p.id)?.state || '', me: false }));
  if (sid) rows.unshift({ id: ctx.meId, name: ctx.players.find(p => p.id === ctx.meId)?.name || 'You', muted, st: '', me: true });
  const key = JSON.stringify([!!sid, rows, rows.map(r => [vols[r.id], pmuted.has(r.id)])]);
  if (key === listKey) return;
  if ($('#voice-list').contains(document.activeElement) && document.activeElement.type === 'range') return;   // don't rebuild under a drag
  listKey = key;
  $('#voice-list').innerHTML = rows.map(r => {
    const n = esc(r.name), pm = pmuted.has(r.id);
    const state = r.muted ? 'muted' : r.st === 'connecting' ? 'connecting…' : r.st === 'failed' ? 'can\'t connect' : '';
    return `<li data-id="${esc(r.id)}"><span class="vname">${n}${r.me ? ' (you)' : ''}</span><span class="vstate ${r.st === 'failed' ? 'bad' : ''}">${state}</span>`
      + (sid && !r.me ? `<div class="vctl"><input type="range" min="0" max="100" value="${Math.round(normVolume(vols[r.id]) * 100)}" aria-label="Volume for ${n}">`
        + `<button class="tb vmute" aria-pressed="${pm}" aria-label="Mute ${n} for me">${pm ? 'Muted' : 'Mute'}</button></div>` : '') + '</li>';
  }).join('');
  paint();
}

// Called by room.js after every renderRoom (and when the room is gone).
export function voiceRoom() {
  const on = !!store.online;
  $('#voice').hidden = !on;
  if (!on) { if (sid || joining) leaveVoice(); closePop(); return; }
  refresh(); paint();
}

function placePop() {
  const pop = $('#voice-pop'), r = $('#voice').getBoundingClientRect();
  pop.style.top = `${r.bottom + 6}px`;
  pop.style.left = `${Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8))}px`;
}
function openPop(on) {
  const pop = $('#voice-pop');
  if (on && !pop.hidden) return;
  pop.hidden = !on;
  $('#btn-voice-more').setAttribute('aria-expanded', String(on));
  if (on) placePop();
}
const closePop = () => openPop(false);

$('#btn-voice').addEventListener('click', () => { if (sid) toggleMute(); else joinVoice(); });
$('#btn-voice-more').addEventListener('click', () => openPop($('#voice-pop').hidden));
$('#btn-voice-leave').addEventListener('click', () => { leaveVoice(); say(''); });
$('#voice-list').addEventListener('input', e => {
  const li = e.target.closest('li'); if (!li || e.target.type !== 'range') return;
  vols[li.dataset.id] = normVolume(e.target.value / 100);
  applyVol(peers.get(li.dataset.id) || {});
  try { localStorage.setItem(VOL_KEY, JSON.stringify(vols)); } catch {}
});
$('#voice-list').addEventListener('click', e => {
  const b = e.target.closest('.vmute'); if (!b) return;
  const id = b.closest('li').dataset.id;
  if (!pmuted.delete(id)) pmuted.add(id);
  applyVol(peers.get(id) || {}); refresh(); paint();
});
$('#voice-list').addEventListener('change', () => refresh());
document.addEventListener('pointerdown', e => { if (!$('#voice-pop').hidden && !e.target.closest('#voice')) closePop(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#voice-pop').hidden) { closePop(); $('#btn-voice-more').focus(); } });
addEventListener('resize', () => { if (!$('#voice-pop').hidden) placePop(); });
addEventListener('pagehide', () => leaveVoice());
