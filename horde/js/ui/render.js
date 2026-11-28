// Drawing the table after every change (life totals, phase, the primary button), the result screen and the HUD buttons.
import { db } from '../scryfall.js';
import { status } from '../game.js';
import { render, stalePlan } from '../view.js';
import { allAttackers, attackTaps, autoKw, combatHits as computeCombat } from '../rules.js';
import { $, $$ } from './dom.js';
import { mySeat, SAVE, store } from './store.js';
import { showSetup } from './setup.js';
import { dispatch } from './dispatch.js';
import { floatNum, toast } from './fx.js';
import { renderLog, renderTokens, renderViewer } from './panels.js';
import { fitBoards, layoutTable, planStacks } from './layout.js';
import { numberField } from './numedit.js';
import { renderDock, survivorAttackDamage, survivorAttackers } from './dock.js';
import { sideSettings } from './cards.js';
import { renderReveal, revealPending } from './reveal.js';
import { renderHordeLife } from './hordelife.js';
import { refreshZoom } from './zoom.js';

/* =================== rendering =================== */
const PHASE_TEXT = {
  setup: s => `Setup · Survivors turn ${4 - s.setupLeft} of 3`,
  'horde-ready': s => `Horde turn ${s.turn + 1} is coming`,
  horde: s => `Horde turn ${s.turn}`,
  resolve: s => `Horde turn ${s.turn} · resolve spells`,
  main: s => `Horde turn ${s.turn} · main phase · add tokens and effects, then attack`,
  combat: s => `Horde turn ${s.turn} · combat · declare blockers`,
  survivors: s => `Survivors turn ${s.turn}`,
};

// What combat does (see rules.js): the END_COMBAT payload for the current state.
export const combatHits = () => computeCombat(store.state, db);

// The Horde's turn is mid-way but nobody is driving it (this player isn't, and no action
// has arrived for a few seconds): offer to resume it.
let stallTimer = 0;
export function hordeStalled() { return store.state?.phase === 'horde' && !store.busy && Date.now() - store.lastActAt > 4000; }
let refitRaf = 0, settling = false;
export function renderAll(prev) {
  const s = store.state;
  // Classes and boxes that change the layout come first, so card sizes are fitted to the final space.
  document.body.className = document.body.className.replace(/\bphase-\S+/g, '').trim();
  document.body.classList.add('phase-' + s.phase);
  document.body.classList.toggle('has-board', s.zones.battlefield.length + s.zones.hand.length > 0 || s.turn > 0);
  $('#poison-box').classList.toggle('on', s.deck.poison || s.poison > 0);
  $('#hlife-box').classList.toggle('on', s.hordeLife !== null);
  renderDock(s);
  layoutTable();
  render(s, db, { me: mySeat(), seat: store.viewSeat || mySeat(), plan: planStacks, beforeMeasure: fitBoards });
  refreshZoom();
  // Some sizes (the hand row, fonts) settle only after the first paint: fit once more then.
  // If the space changed enough to split stacks differently, draw again (once).
  clearTimeout(refitRaf);
  refitRaf = setTimeout(() => { if (!settling && stalePlan()) { settling = true; renderAll(store.state); } else { settling = false; fitBoards(); } }, 80);
  for (const el of $$('#seat-hand .card')) el.classList.toggle('picked', !!store.mullPick?.has(el._ids[0]));
  document.body.classList.toggle('mull-picking', !!store.mullPick);
  store.strikeAnims = store.strikeAnims.filter(({ el, anim }) => {
    if (anim.playState !== 'finished') return true;   // still flying: leave it
    anim.cancel(); el.style.zIndex = ''; return false;
  });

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
  if (prev && prev.hordeLife != null && s.hordeLife != null && prev.hordeLife !== s.hordeLife) floatNum($('#hlife-num'), s.hordeLife - prev.hordeLife, true);
  $('#anthem-num').textContent = (s.anthem >= 0 ? '+' : '') + s.anthem;
  $('#dmg-sub').textContent = s.hordeLife ? `Hits Horde life first (${s.hordeLife})` : `Mills 1 card per damage · ${s.zones.library.length} left`;

  // phase + primary button
  $('#phase').textContent = PHASE_TEXT[s.phase]?.(s) || '';
  const btn = $('#btn-primary');
  btn.classList.remove('danger');
  btn.disabled = false;
  clearTimeout(stallTimer);
  if (revealPending(s)) btn.textContent = 'Continue';      // the big reveal waits for a player
  else if (!store.busy && s.phase === 'horde' && hordeStalled()) btn.textContent = 'Resume the Horde\'s turn';
  else if (store.busy || s.phase === 'horde') {
    btn.textContent = 'The Horde is playing…'; btn.disabled = true;
    if (!store.busy && s.phase === 'horde') stallTimer = setTimeout(() => store.state && renderAll(store.state), 1500);
  }
  else if (s.phase === 'setup') btn.textContent = s.setupLeft > 1 ? `End setup turn ${4 - s.setupLeft}` : 'End setup — the Horde awakens';
  else if (s.phase === 'resolve') { btn.textContent = 'Resolve the spells to continue'; btn.disabled = s.zones.stack.length > 0; if (!s.zones.stack.length) btn.textContent = 'Continue'; }
  else if (s.phase === 'main') btn.textContent = 'To combat ⚔';
  else if (s.phase === 'combat') {
    const { damage: n, poison: pz } = combatHits();
    const atk = s.zones.battlefield.some(id => s.cards[id].attacking);
    const parts = [n && `${n} damage`, pz && `${pz} poison`].filter(Boolean).join(' + ');
    btn.textContent = !atk ? 'No attackers — your turn' : parts ? `Take ${parts}` : 'All blocked — your turn';
    if (parts) btn.classList.add('danger');
  }
  else if (s.phase === 'survivors') {
    const n = survivorAttackers().length;
    btn.textContent = n ? `Attack the Horde (${survivorAttackDamage()} damage)` : 'End turn — the Horde moves';
  }
  else if (s.phase === 'horde-ready') btn.textContent = 'Start Horde turn';

  const hk = autoKw(s), hb = $('#btn-horde-set');
  hb.classList.toggle('off', !hk);
  hb.lastChild.textContent = `Horde abilities: ${hk ? 'auto' : 'by hand'}`;

  // spotlight
  const z = s.zones;
  $('#spot-title').textContent = z.reveal.length ? 'The Horde reveals…' : z.stack.length ? (z.stack.length > 1 ? 'Spells on the stack' : 'Spell on the stack') : '';
  renderReveal();

  if ($('#drawer-log').classList.contains('on')) renderLog();
  if ($('#drawer-tokens').classList.contains('on')) renderTokens();
  if ($('#viewer').classList.contains('on')) renderViewer();
  $('#btn-undo').disabled = (store.busy && !(revealPending() && !store.online)) || (store.online ? !store.online.canUndo || s.phase === 'horde' : !store.history.length);

  const st = status(s);
  if (st && !store.dismissed[st] && !store.busy) showResult(st);
}

function showResult(st) {
  $('#result-title').textContent = st === 'win' ? 'The Horde is defeated' : 'The Survivors have fallen';
  $('#result-title').style.color = st === 'win' ? 'var(--gold2)' : 'var(--blood2)';
  $('#result-text').textContent = st === 'win'
    ? `The library is empty and no attackers remain. You held out for ${store.state.turn} Horde turns.`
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
  if (b.dataset.life) dispatch({ t: 'LIFE', d: +b.dataset.life * mult });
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
$('#btn-horde-set').addEventListener('click', e => {
  if (!store.state) return;
  const r = e.currentTarget.getBoundingClientRect();
  sideSettings(r.right + 8, r.top, null);
});
$('#top-dmg').addEventListener('click', hudClick);
$('#hlife-box').addEventListener('click', hudClick);
// Click a number to type it. Changes go out as a difference (like the +/− buttons), so they animate and log the same way.
const typed = (get, t, min, max) => ({ min, max,
  get: () => store.state ? get(store.state) : null,
  set: v => { const d = v - get(store.state); if (d) dispatch({ t, d }); } });
numberField($('#life-num'), typed(s => s.life, 'LIFE', -999, 9999));
numberField($('#hlife-num'), typed(s => s.hordeLife, 'HORDE_LIFE', 0, 999));
numberField($('#poison-num'), typed(s => s.poison, 'POISON', 0, 99));
numberField($('#anthem-num'), typed(s => s.anthem, 'ANTHEM', -99, 99));
$('#life-box').addEventListener('wheel', e => { e.preventDefault(); if (store.state) dispatch({ t: 'LIFE', d: e.deltaY < 0 ? 1 : -1 }); }, { passive: false });
