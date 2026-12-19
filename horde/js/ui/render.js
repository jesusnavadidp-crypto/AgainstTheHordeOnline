// Drawing the table after every change (life totals, phase, the primary button), the result screen and the HUD buttons.
import { db } from '../scryfall.js';
import { MOD_MAX, status, survivorsTurn } from '../game.js';
import { render, stalePlan } from '../view.js';
import { allAttackers, attackTaps, handsOver, hordeBlockers } from '../rules.js';
import { myDiscard } from './mydeck.js';
import { combatHits as computeCombat } from '../combat.js';
import { $, $$ } from './dom.js';
import { mySeat, SAVE, store } from './store.js';
import { showSetup } from './setup.js';
import { dispatch } from './dispatch.js';
import { floatNum, toast } from './fx.js';
import { renderViewer } from './panels.js';
import { renderPanel } from './sidepanel.js';
import { stackPrimary, watchTodo } from './todo.js';
import { fitBoards, layoutTable, planStacks } from './layout.js';
import { numberField } from './numedit.js';
import { renderDock, survivorAttackDamage, survivorAttackers, survivorHasCreature } from './dock.js';
import { renderPhaseBar } from './phasebar.js';
import { SURVIVOR_PRIMARY_TEXT, survivorPrimary } from './phaserules.js';
import { pruneAreas, renderAreas } from './areas.js';
import { renderReveal, revealPending } from './reveal.js';
import { resolvable } from './todorules.js';
import { renderDig } from './dig.js';
import { lifeStruck, renderHordeLife } from './hordelife.js';
import { refreshZoom } from './zoom.js';
import { paintSel } from './select.js';
import { paintPicks } from './blocking.js';
import { watchRoll } from './dice.js';

/* =================== rendering =================== */
// The small hint under the phase bar (the bar itself says whose turn it is and the step).
const PHASE_HINT = {
  resolve: 'Resolve the stack',
  main: 'Add tokens and effects, then attack',
  combat: 'Click an attacker, then your blockers',
};

// What combat does (see rules.js): the END_COMBAT payload for the current state.
export const combatHits = () => computeCombat(store.state, db);

// The Horde's turn is mid-way but nobody is driving it (this player isn't, and no action
// has arrived for a few seconds): offer to resume it.
let stallTimer = 0;
export function hordeStalled() { return store.state?.phase === 'horde' && !store.state.stack.length && !store.busy && Date.now() - store.lastActAt > 4000; }
let refitRaf = 0, settling = false;
// While many things happen at once ("Finish now"), nothing is drawn: then the end result, as one change.
let hushed = null;
export function hush(on) {
  if (on) { hushed ||= {}; return; }
  const h = hushed;
  hushed = null;
  if (h && store.state) renderAll('prev' in h ? h.prev : store.state);
}
export function renderAll(prev) {
  if (hushed) { if (!('prev' in hushed)) hushed.prev = prev; return; }
  const s = store.state;
  // Classes and boxes that change the layout come first, so card sizes are fitted to the final space.
  document.body.className = document.body.className.replace(/\bphase-\S+/g, '').trim();
  document.body.classList.add('phase-' + s.phase);
  document.body.classList.toggle('has-board', s.zones.battlefield.length + s.zones.hand.length > 0 || s.turn > 0);
  $('#poison-box').classList.toggle('on', s.deck.poison || s.poison > 0);
  $('#hlife-box').classList.toggle('on', s.hordeLife !== null);
  renderDock(s);
  renderAreas(s);
  renderPhaseBar(s);
  layoutTable();
  render(s, db, { me: mySeat(), seat: store.viewSeat || mySeat(), plan: planStacks, beforeMeasure: () => { pruneAreas(); fitBoards(); } });
  paintSel();
  paintPicks();
  refreshZoom();
  // Some sizes (the hand row, fonts) settle only after the first paint: fit once more then.
  // If the space changed enough to split stacks differently, draw again (once).
  clearTimeout(refitRaf);
  refitRaf = setTimeout(() => { if (!settling && stalePlan()) { settling = true; renderAll(store.state); } else { settling = false; fitBoards(); } }, 80);
  for (const el of $$('#seat-hand .card')) el.classList.toggle('picked', !!store.mullPick?.has(el._ids[0]));
  document.body.classList.toggle('mull-picking', !!store.mullPick);
  document.body.classList.toggle('discarding', myDiscard(s) > 0);

  // life. While the Horde's strikes land one by one (fx.js), the counters show the countdown; the
  // state change that ends it (END_COMBAT) was already shown hit by hit, so it gets no extra float.
  let counted = store.counting;
  if (counted && counted.base !== s) { store.counting = null; if (prev !== counted.base) counted = null; }
  const shown = store.counting || s;
  const ln = $('#life-num');
  ln.textContent = shown.life;
  ln.classList.toggle('low', shown.life <= Math.max(5, s.opts.life * 0.25));
  if (prev && prev.life !== s.life && counted?.life !== s.life) floatNum(ln, s.life - prev.life);

  $('#poison-num').textContent = shown.poison;
  if (prev && prev.poison !== s.poison && counted?.poison !== s.poison) floatNum($('#poison-num'), s.poison - prev.poison, true);

  renderHordeLife(s, !!prev);
  $('#hlife-num').textContent = s.hordeLife ?? '';
  if (prev && prev.hordeLife != null && s.hordeLife != null && prev.hordeLife !== s.hordeLife && !lifeStruck(prev, s)) floatNum($('#hlife-num'), s.hordeLife - prev.hordeLife, 'signed');
  $('#anthem-num').textContent = (s.anthem >= 0 ? '+' : '') + s.anthem;
  $('#dmg-sub').textContent = s.hordeLife ? `Hits Horde life first (${s.hordeLife})` : `Mills 1 card per damage · ${s.zones.library.length} left`;

  // phase + primary button
  $('#phase').textContent = survivorsTurn(s) && s.step === 'combat' && survivorHasCreature() ? 'Click your creatures to attack'
    : survivorsTurn(s) && s.step === 'blocks' ? (hordeBlockers(s).length ? 'To block for the Horde: click an attacker, then its blockers' : '') : PHASE_HINT[s.phase] || '';
  const btn = $('#btn-primary');
  btn.classList.remove('danger');
  btn.disabled = false;
  clearTimeout(stallTimer);
  if (revealPending(s)) btn.textContent = 'Continue';      // the big reveal waits for a player
  else if (!store.busy && s.phase === 'horde' && hordeStalled()) btn.textContent = 'Resume the Horde\'s turn';
  else if (stackPrimary(btn)) { /* something on the stack resolves first */ }
  else if (store.busy || s.phase === 'horde') {
    btn.textContent = 'The Horde is playing…'; btn.disabled = true;
    if (!store.busy && s.phase === 'horde') stallTimer = setTimeout(() => store.state && renderAll(store.state), 1500);
  }
  else if (s.phase === 'resolve') { btn.textContent = 'Continue'; }
  else if (s.phase === 'main') btn.textContent = 'To combat ⚔';
  else if (s.phase === 'combat') {
    const { damage: n, poison: pz } = combatHits();
    const atk = s.zones.battlefield.some(id => s.cards[id].attacking);
    const parts = [n && `${n} damage`, pz && `${pz} poison`].filter(Boolean).join(' + ');
    btn.textContent = !atk ? 'No attackers — your turn' : parts ? `Take ${parts}` : 'All blocked — your turn';
    if (parts) btn.classList.add('danger');
  }
  else if (survivorsTurn(s) && s.step === 'end' && handsOver(s, db).length) {
    const n = myDiscard(s), who = handsOver(s, db).map(x => s.seats[x.seat].name).join(' and ');
    btn.textContent = n ? `Discard ${n} card${n > 1 ? 's' : ''}` : `End turn without waiting for ${who}`;
    btn.disabled = n > 0 && store.mullPick?.size !== n;
    if (!n) $('#phase').textContent = `Waiting for ${who} to discard`;
  }
  else if (survivorsTurn(s)) {
    const k = survivorPrimary(s.step, survivorAttackers().length, survivorHasCreature());
    btn.textContent = k === 'attack' ? `Attack the Horde (${survivorAttackDamage()} damage)`
      : k === 'damage' ? (survivorAttackDamage() ? `Deal ${survivorAttackDamage()} damage` : 'All blocked — go on')
      : k === 'end' && s.phase === 'setup' ? (s.setupLeft > 1 ? `End setup turn ${4 - s.setupLeft}` : 'End setup — the Horde awakens') : SURVIVOR_PRIMARY_TEXT[k];
  }
  else if (s.phase === 'horde-ready') btn.textContent = 'Start Horde turn';

  // spotlight
  const z = s.zones, spells = s.stack.filter(x => x.kind === 'spell').length;
  $('#spot-title').textContent = z.reveal.length ? 'The Horde reveals…' : spells ? (spells > 1 ? 'Spells on the stack' : 'Spell on the stack') : '';
  renderReveal();

  renderPanel();
  watchRoll(prev);
  watchTodo(prev);
  if ($('#viewer').classList.contains('on')) renderViewer();
  renderDig();
  $('#btn-undo').disabled = (store.busy && !(revealPending() && !store.online)) || (store.online ? !store.online.canUndo || (s.phase === 'horde' && !resolvable(s)) : !store.history.length);

  const st = status(s);
  if (st && !store.dismissed[st] && !store.busy) showResult(st);
}

function showResult(st) {
  $('#result-title').textContent = st === 'win' ? 'The Horde is defeated' : 'The Survivors have fallen';
  $('#result-title').style.color = st === 'win' ? 'var(--gold2)' : 'var(--blood2)';
  $('#result-text').textContent = st === 'win'
    ? `${store.state.overkill != null ? `It has no life left${store.state.overkill ? `, with ${store.state.overkill} damage to spare` : ''}.` : 'The library is empty and no attackers remain.'} You held out for ${store.state.turn} Horde turn${store.state.turn === 1 ? '' : 's'}.`
    : `The Horde overran you on turn ${store.state.turn}.`;
  $('#result').classList.add('on');
  $('#result').dataset.st = st;
}
$('#btn-keep').addEventListener('click', () => { store.dismissed[$('#result').dataset.st] = true; $('#result').classList.remove('on'); });
$('#btn-again').addEventListener('click', () => { $('#result').classList.remove('on'); localStorage.removeItem(SAVE); showSetup(); });

/* =================== HUD controls =================== */
function hudClick(e) {
  const b = e.target.closest('button');
  if (!b || !store.state) return;
  const mult = e.shiftKey ? 5 : 1;
  if (b.dataset.life) dispatch({ t: 'LIFE', d: +b.dataset.life * mult, seat: mySeat() || undefined });
  else if (b.dataset.poison) dispatch({ t: 'POISON', d: +b.dataset.poison });
  else if (b.dataset.hlife) dispatch({ t: 'HORDE_LIFE', d: +b.dataset.hlife * mult });
  else if (b.dataset.anthem) dispatch({ t: 'ANTHEM', d: +b.dataset.anthem });
  else if (b.dataset.dmg) { const i = $('#dmg-num'); i.value = Math.max(1, (+i.value || 1) + +b.dataset.dmg * mult); }
  else if (b.id === 'btn-mill') { const n = Math.max(1, +$('#dmg-num').value || 1); dispatch({ t: 'MILL', n }); $('#dmg-num').value = 1; }
  else if (b.id === 'btn-dmg') { const n = Math.max(1, +$('#dmg-num').value || 1); dispatch({ t: 'DAMAGE_HORDE', n }); $('#dmg-num').value = 1; }
  else if (b.id === 'btn-all-attack') {
    const ids = allAttackers(store.state, db);
    if (!ids.length) toast('No other untapped Horde creature can join the attack.');
    else dispatch({ t: 'ATTACK', ids, v: true, tap: attackTaps(store.state, db, ids) });
  }
  else if (b.id === 'btn-block-all') dispatch({ t: 'BLOCK', ids: store.state.zones.battlefield.filter(id => store.state.cards[id].attacking), v: true });
  else if (b.id === 'btn-block-none') dispatch({ t: 'BLOCK', ids: store.state.zones.battlefield.filter(id => store.state.cards[id].attacking), v: false });
}
document.querySelector('.hud').addEventListener('click', hudClick);
$('#survivor-life').addEventListener('click', hudClick);
$('#top-dmg').addEventListener('click', hudClick);
$('#hlife-box').addEventListener('click', hudClick);
// Click a number to type it. Changes go out as a difference (like the +/− buttons), so they animate and log the same way.
const typed = (get, t, min, max) => ({ min, max,
  get: () => store.state ? get(store.state) : null,
  set: v => { const d = v - get(store.state); if (d) dispatch({ t, d, ...(t === 'LIFE' && mySeat() && { seat: mySeat() }) }); } });
numberField($('#life-num'), typed(s => s.life, 'LIFE', -999, 9999));
numberField($('#hlife-num'), typed(s => s.hordeLife, 'HORDE_LIFE', 0, 999));
numberField($('#poison-num'), typed(s => s.poison, 'POISON', 0, 99));
numberField($('#anthem-num'), typed(s => s.anthem, 'ANTHEM', -MOD_MAX, MOD_MAX));
$('#life-box').addEventListener('wheel', e => { e.preventDefault(); if (store.state) dispatch({ t: 'LIFE', d: e.deltaY < 0 ? 1 : -1, seat: mySeat() || undefined }); }, { passive: false });
