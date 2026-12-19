// The online room client: connecting, joining and leaving rooms, and applying what the server sends.
import { db, ensure } from '../scryfall.js';
import { reduce, upgrade } from '../game.js';
import { esc } from '../view.js';
import { stampLog } from '../stamp.js';
import { clientId, connectNet } from '../net.js';
import { $ } from './dom.js';
import { store } from './store.js';
import { beginWith, showSetup } from './setup.js';
import { dispatch, dropRun } from './dispatch.js';
import { hush, renderAll } from './render.js';
import { banner, strikeAnimation, survivorStrike, toast } from './fx.js';
import { madeTokenRefs, openTokens } from './panels.js';
import { closeAutoPanel } from './sidepanel.js';
import { todoCount } from './todo.js';

const history_ = window.history;  // the browser's, since `history` is our undo stack

/* =================== online rooms =================== */
let netStatus = '';
export const pending = new Map();
let inbox = Promise.resolve();
let resync = false;         // a gap in seq: ignore updates until the fresh `joined`
// Settle every in-flight action as "lost" so awaiting code (the Horde turn) stops instead of hanging.
function dropPending() { store.ahead = null; for (const res of pending.values()) res({ before: null, after: null }); pending.clear(); }

/** From now on this page runs ahead of the server (dispatch.js: runAhead). `base`: what the server has confirmed so far. */
export function startAhead() { if (store.online) store.ahead ||= { base: store.state, on: true }; }
export function endAhead() { if (store.ahead) { store.ahead.on = false; catchUp(); } }
// All that was sent has come back: the server's state is the one that counts (another player may have done something in between).
function catchUp() {
  if (!store.ahead || store.ahead.on || pending.size) return;
  const prev = store.state;
  store.state = store.ahead.base;
  store.ahead = null;
  renderAll(prev);
}
// A long run by another player: only its end result is drawn, not every step as it comes in.
let waiting = 0, skipping = false;
function skipAhead(a) {
  if (!skipping && waiting > 8 && a?.t.startsWith('STACK_')) { skipping = true; hush(true); }
  else if (skipping && !waiting) { skipping = false; hush(false); }
}

function myName() { return ($('#net-name').value.trim() || 'Survivor').slice(0, 24); }
function ensureNet() {
  if (store.net) return store.net;
  store.net = connectNet({
    onMessage: m => { waiting++; inbox = inbox.then(() => { waiting--; if (m.t === 'act' && !store.ahead) skipAhead(m.a); return handleNet(m); }).catch(err => console.error(err)).then(() => skipAhead()); },
    onStatus: st => { netStatus = st; if (st !== 'online') dropPending(); renderRoom(); if (st === 'unreachable' && !store.online) setNetMsg('Can\'t reach the room server. Online play needs it running (see README).'); },
  });
  return store.net;
}
function setNetMsg(t) { $('#net-msg').textContent = t; }
function saveName() { try { localStorage.setItem('horde.name', myName()); } catch {} }

async function withCards(s) { await ensure([...new Set(Object.values(s.cards).map(c => c.ref))]); return s; }

async function handleNet(m) {
  switch (m.t) {
    case 'joined': {
      dropPending(); resync = false; store.lastActAt = 0;
      store.online = { room: m.room, me: m.you, players: m.players, canUndo: m.canUndo, seq: m.seq };
      store.net.rejoinWith({ t: 'join', clientId: clientId(), name: m.you.name, room: m.room });
      const u = new URL(location.href); u.searchParams.set('room', m.room); history_.replaceState(null, '', u);
      setNetMsg('');
      $('#setup-status').textContent = 'Loading cards…';
      beginWith(await withCards(m.state));
      renderRoom();
      if (!store.state.seats?.[m.you.id]) dispatch({ t: 'SEAT', seat: m.you.id, name: m.you.name }, false);
      break;
    }
    case 'act': {
      if (!store.online || !store.state || resync) break;
      if (m.seq !== store.online.seq + 1) { resync = true; dropPending(); store.net.send({ t: 'join', clientId: clientId(), name: store.online.me.name, room: store.online.room }); break; }
      store.lastActAt = Date.now();
      store.online.seq = m.seq; store.online.canUndo = m.canUndo;
      const mine = pending.has(m.nonce);
      if (!mine && !store.ahead && m.a.t === 'END_COMBAT' && store.state.phase === 'combat') await strikeAnimation(m.a);
      if (!mine && !store.ahead && m.a.t === 'SURVIVOR_ATTACK') { if (store.state.step !== 'blocks') banner('THE SURVIVORS STRIKE'); await survivorStrike(m.a.ids || []); }
      const refs = [m.a, ...m.a.acts || []].flatMap(x => [x.t === 'CREATE' && x.ref, ...(x.plus || []).map(y => y.ref)]).filter(ref => ref && !db[ref]);
      if (refs.length) await ensure(refs).catch(() => {});
      if (m.a.t === 'SEAT_DECK') await ensure([...new Set(m.a.entries.map(e => e.ref))]).catch(() => {});
      if (store.ahead) {
        const before = store.ahead.base;
        store.ahead.base = stampLog(reduce(before, m.a), m.by.name);
        if (mine) { pending.get(m.nonce)({ before, after: store.ahead.base }); pending.delete(m.nonce); }
        catchUp();
        break;
      }
      const prev = store.state;
      store.state = stampLog(reduce(store.state, m.a), m.by.name);
      renderAll(prev);
      if (!mine) cueRemote(m.a, prev);
      if (mine) { pending.get(m.nonce)({ before: prev, after: store.state }); pending.delete(m.nonce); }
      break;
    }
    case 'state': {
      if (!store.online || resync) break;
      if (m.seq !== store.online.seq + 1) { resync = true; dropPending(); store.net.send({ t: 'join', clientId: clientId(), name: store.online.me.name, room: store.online.room }); break; }
      store.online.seq = m.seq; store.online.canUndo = m.canUndo; store.ahead = null;
      if (m.reason === 'reset') { beginWith(await withCards(m.state)); toast(`${m.by?.name || 'Someone'} started a new game.`); }
      else { const prev = store.state; dropRun(); store.state = upgrade(m.state); renderAll(prev); if (m.reason === 'undo') toast(`${m.by?.name || 'Someone'} pressed undo.`); }
      break;
    }
    case 'players': if (store.online) { store.online.players = m.players; renderRoom(); } break;
    case 'error':
      if (m.code === 'no-room') {
        store.online = null; store.net.rejoinWith(null);
        const u = new URL(location.href); u.searchParams.delete('room'); history_.replaceState(null, '', u);
        showSetup(); setNetMsg('That room doesn\'t exist (or has expired). Check the code.');
      } else if (m.code === 'room-full') setNetMsg('That room is full.');
      else if (m.code === 'no-undo') toast('Nothing to undo.');
      else if (m.code === 'busy') toast(m.msg);
      else if (m.code === 'bad-action') { if (pending.has(m.nonce)) { pending.get(m.nonce)({ before: null, after: null }); pending.delete(m.nonce); catchUp(); } else dropPending(); console.warn('server rejected an action:', m.msg); }
      else if (m.code === 'not-in-room') dropPending();
      else if (m.code === 'outdated') { store.net.close(); store.net = null; store.online = null; dropPending(); renderRoom(); showUpdateBar(); }
      else if (m.code === 'replaced') { store.net.close(); store.net = null; store.online = null; dropPending(); renderRoom(); showSetup(); setNetMsg('This game was opened in another tab.'); }
      else console.warn('server:', m);
      break;
  }
}

// What a player sees when someone else drives the game.
function cueRemote(a, prev) {
  if (a.t === 'START_HORDE_TURN' && prev.phase === 'horde-ready') banner(`HORDE TURN ${store.state.turn}`);
  if (a.t === 'END_COMBAT' && prev.phase === 'combat' && store.state.phase === 'survivors') banner("SURVIVORS' TURN");
  if (a.t === 'DECLARE_ATTACK' && prev.step !== 'blocks') banner('THE SURVIVORS STRIKE');
  if (a.t === 'BEGIN_COMBAT') closeAutoPanel();
  if (a.t === 'BEGIN_COMBAT' && a.ids.length && prev.phase !== 'combat') banner('THE HORDE ATTACKS');
  else if (a.t === 'END_SURVIVOR_TURN' && store.state.phase === 'setup') banner(`SETUP TURN ${4 - store.state.setupLeft}`);
  else if (a.t === 'PHASE' && a.phase === 'main' && madeTokenRefs().length && !todoCount()) openTokens('horde', 'auto');
}

// The server runs newer code than this tab: reloading picks it up (and rejoins the room from the link).
function showUpdateBar() {
  if ($('#update-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'update-bar';
  bar.innerHTML = '<span>A new version of Horde Table is out.</span><button class="btn">Reload</button>';
  bar.querySelector('button').addEventListener('click', () => location.reload());
  document.body.appendChild(bar);
}


function renderRoom() {
  const chip = $('#room-chip');
  chip.hidden = !store.online;
  document.body.classList.toggle('in-room', !!store.online);
  if (!store.online) return;
  chip.querySelector('.code').textContent = store.online.room;
  chip.querySelector('.dot').className = 'dot ' + (netStatus === 'online' ? 'ok' : 'bad');
  chip.querySelector('.dot').title = netStatus === 'online' ? 'Connected' : 'Reconnecting…';
  $('#room-players').innerHTML = store.online.players.map(p =>
    `<span class="pl ${p.online ? '' : 'off'} ${p.id === store.online.me.id ? 'me' : ''}" title="${esc(p.name)}${p.online ? '' : ' (offline)'}">${esc(p.name.slice(0, 1).toUpperCase())}</span>`).join('');
  $('#btn-start').textContent = 'Start a new game for the room';
  $('#join-row').hidden = true;
  $('#btn-leave').hidden = false;
  $('#net-in').textContent = `You're in room ${store.online.room} as ${store.online.me.name}.`;
}

function leaveRoom() {
  if (store.net) { store.net.close(); store.net = null; }
  store.online = null; dropPending();
  const u = new URL(location.href); u.searchParams.delete('room'); history_.replaceState(null, '', u);
  $('#btn-start').textContent = 'Create room';
  $('#join-row').hidden = false; $('#btn-leave').hidden = true;
  $('#net-in').textContent = '';
  renderRoom();
  showSetup();
}

function joinRoom(code) {
  code = code.trim().toUpperCase();
  if (!code) return;
  saveName();
  setNetMsg('Joining…');
  ensureNet().send({ t: 'join', clientId: clientId(), name: myName(), room: code });
}

// Called by startGame with a freshly built state.
export function launch(s) {
  if (store.online) { store.net.send({ t: 'reset', state: s }); return; }
  if (store.createWith) {
    store.createWith = null; saveName();
    setNetMsg('Creating room…');
    ensureNet().send({ t: 'create', clientId: clientId(), name: myName(), state: s });
    return;
  }
  beginWith(s);
}

$('#btn-join').addEventListener('click', () => joinRoom($('#net-code').value));
$('#net-code').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom($('#net-code').value); });
$('#btn-leave').addEventListener('click', () => { if (confirm('Leave this room? The game keeps going for the others.')) leaveRoom(); });
$('#room-chip').addEventListener('click', async () => {
  const code = store.online?.room || new URL(location.href).searchParams.get('room') || '';
  if (!code) return;
  try { await navigator.clipboard.writeText(code); toast(`Room code ${code} copied`); } catch { prompt('Room code:', code); }
});
try { $('#net-name').value = localStorage.getItem('horde.name') || ''; } catch {}
{
  const code = new URL(location.href).searchParams.get('room');
  if (code) { $('#net-code').value = code; if ($('#net-name').value) setTimeout(() => joinRoom(code), 0); else setNetMsg('Enter your name, then press Join.'); }
}
