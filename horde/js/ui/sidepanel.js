// The side panel: a "<" handle on the right edge that slides open on hover (or a click or tap),
// with tabs for on-demand tools. It stays open while the pointer is over it or one of its text
// fields has focus, closes a moment after the pointer leaves, and can be pinned open.
import { $, $$ } from './dom.js';
import { store } from './store.js';
import { renderAbilities, renderLog, renderTokens } from './panels.js';
import { isTextEntry } from './keyrules.js';
import { renderTodo, todoCount } from './todo.js';

// The tabs, in order. To add one: add an entry here and a <section class="sp-tab" data-tab="id">
// inside #side-panel in index.html; `render` (optional) fills it when shown and after every change.
const TABS = [
  { id: 'todo', label: 'To do', icon: '✓', badge: true, render: () => renderTodo() },
  { id: 'tokens', label: 'Tokens', icon: '✦', render: () => renderTokens() },
  { id: 'abilities', label: 'Abilities', icon: '⚙', render: () => renderAbilities() },
  { id: 'log', label: 'Game log', icon: '☰', render: () => renderLog() },
  { id: 'keys', label: 'Shortcuts', icon: '⌨' },
];

const OPEN_DELAY = 120;   // hover this long on the handle before it opens (passing the edge doesn't)
const CLOSE_GRACE = 450;  // after the pointer leaves, so a slip past the edge doesn't flicker it shut
const panel = $('#side-panel'), handle = $('#sp-handle');
let tab = 'tokens', pinned = false, beside = false, openedBy = null, openedAt = 0, hovering = false, openT = 0, closeT = 0;

$('#sp-tabs').innerHTML = TABS.map(t =>
  `<button role="tab" data-tab="${t.id}" title="${t.label}"><span class="sp-ic" aria-hidden="true">${t.icon}</span><span class="sp-lb">${t.label}</span>${t.badge ? '<span class="td-badge" hidden></span>' : ''}</button>`).join('');
showTab(tab);

export const panelOpen = id => panel.classList.contains('on') && (!id || id === tab);
// For the game's own decisions about opening it: is it open, on which tab, who opened it, is it pinned.
export const panelInfo = () => ({ open: panel.classList.contains('on'), tab, by: openedBy, pinned });
export function renderPanel() {
  if (!panelOpen() || !store.state) return;
  TABS.find(t => t.id === tab)?.render?.();
}
function showTab(id) {
  tab = TABS.some(t => t.id === id) ? id : TABS[0].id;
  for (const b of $$('#sp-tabs [data-tab]')) { const on = b.dataset.tab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }
  for (const s of $$('#side-panel .sp-tab')) s.classList.toggle('on', s.dataset.tab === tab);
}
// `by`: 'hover', 'auto' (the game opened it) or 'user' (a button, a key, a tap).
export function openPanel(id = tab, by = 'user') {
  if (!store.state || !$('#setup').classList.contains('off')) return;
  clearTimeout(closeT); clearTimeout(openT);
  showTab(id);
  if (!panelOpen()) { openedBy = by; openedAt = Date.now(); }
  else if (by !== 'hover') openedBy = by;
  $$('.drawer.on').forEach(x => x.classList.remove('on'));   // the deck drawer sits in the same place
  if (id === 'todo' && by === 'auto') beside = true;
  panel.classList.add('on');
  dock();
  document.body.classList.add('sp-open');
  handle.setAttribute('aria-expanded', 'true');
  renderPanel();
}
export function closePanel() {
  clearTimeout(closeT); clearTimeout(openT);
  if (!panelOpen()) return;
  if (panel.contains(document.activeElement)) document.activeElement.blur();
  setPin(false); beside = false; dock();
  panel.classList.remove('on');
  document.body.classList.remove('sp-open');
  handle.setAttribute('aria-expanded', 'false');
  openedBy = null;
}
// The handle opens the last tab used, or To do while something waits there.
const handleTab = () => (todoCount() ? 'todo' : tab);
// J, K, L, ? and the top-bar buttons: open on that tab, or close it if it's already showing.
export function togglePanel(id) { if (panelOpen(id)) closePanel(); else openPanel(id); }
// To do stays beside the board while something waits in it, even if a player has used it and moved on.
const todoStays = () => beside && tab === 'todo' && (todoCount() > 0 || (store.state?.phase === 'resolve' && store.state.zones.stack.length > 0));
// The game opened it (tokens in the Horde's main phase, To do): close it again when the moment passes,
// unless a player has taken it over (pinned it or is using it).
export function closeAutoPanel() { if ((openedBy === 'auto' || (beside && tab === 'todo')) && !pinned && !hovering && !todoStays()) closePanel(); }

function setPin(on) {
  if (pinned === on) return;
  pinned = on;
  $('#sp-pin').classList.toggle('on', on);
  $('#sp-pin').setAttribute('aria-pressed', on);
  $('#sp-pin').title = on ? 'Unpin' : 'Keep the panel open';
  dock();
}
export const roomBeside = () => matchMedia('(min-width: 1280px)').matches;   // same width as .sp-docked in styles.css
// On a wide screen the panel takes its own column instead of covering the board: when pinned, and when the game opened
// To do (`beside`), since its lines are worked through while looking at the board.
function dock() {
  const on = pinned || beside;
  if (document.body.classList.contains('sp-docked') === on) return;
  document.body.classList.toggle('sp-docked', on);
  dispatchEvent(new Event('resize'));
}
const typing = () => isTextEntry(document.activeElement) && panel.contains(document.activeElement);
function laterClose() {
  clearTimeout(closeT);
  closeT = setTimeout(() => { if (!pinned && !hovering && !typing() && openedBy !== 'auto' && !todoStays()) closePanel(); }, CLOSE_GRACE);
}

// Hover (mouse and pen only: a tap fires these too, and is handled as a click).
for (const el of [handle, panel]) {
  el.addEventListener('pointerenter', e => {
    if (e.pointerType === 'touch') return;
    hovering = true;
    clearTimeout(closeT);
    if (openedBy === 'auto') openedBy = 'user';   // a player is using it now
    if (el === handle && !panelOpen()) { clearTimeout(openT); openT = setTimeout(() => openPanel(handleTab(), 'hover'), OPEN_DELAY); }
  });
  el.addEventListener('pointerleave', e => {
    if (e.pointerType === 'touch') return;
    hovering = false;
    clearTimeout(openT);
    if (panelOpen() && openedBy !== 'auto') laterClose();
  });
}
handle.addEventListener('click', () => {
  // A click right after hover opened it means "open", not "close again".
  if (!panelOpen()) openPanel(handleTab(), 'user');
  else if (openedBy === 'hover' && Date.now() - openedAt < 700) openedBy = 'user';
  else closePanel();
});
// Leaving a text field (clicking the board) lets the panel close if the pointer has gone too.
panel.addEventListener('focusout', () => setTimeout(() => { if (panelOpen() && !hovering && openedBy === 'hover') laterClose(); }));
// Esc in one of its text fields (the board's keys ignore text fields, so this one is handled here).
panel.addEventListener('keydown', e => { if (e.key === 'Escape' && isTextEntry(e.target)) closePanel(); });
$('#sp-tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]');
  if (b) { showTab(b.dataset.tab); renderPanel(); }
});
$('#sp-pin').addEventListener('click', () => setPin(!pinned));
$('#sp-close').addEventListener('click', closePanel);
