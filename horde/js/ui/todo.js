// The Stack tab: the triggered abilities and spells waiting to resolve, the next one first, with a button that does the part the table
// understands (docs/STACK.md). What to show and when to open: todorules.js (pure). Resolving: stack.js.
import { db } from '../scryfall.js';
import { esc } from '../view.js';
import { zoneOf } from '../game.js';
import { started } from '../stack.js';
import { face } from '../rules.js';
import { WHENS, triggerOf } from '../triggers.js';
import { automatic, setOff } from '../effects.js';
import { stackKey } from '../copies.js';
import { $, $$ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { editNumber } from './numedit.js';
import { closeAutoPanel, openPanel, panelInfo, panelOpen } from './sidepanel.js';
import { afterStack } from './turn.js';
import { choiceOf, counterSpell, keepChoices, lineOf, mine, resolve, resolveAll, resolving, skip } from './stack.js';
import { arrived, badgeText, emptied, groupPool, modeText, normPrefs, resolvable, seatFor, shouldAutoOpen, stackGroups, toggleMode, togglePick } from './todorules.js';

/** From settle (dispatch.js): the steps it took, [{ before, after, a }]. Puts what they set off on the stack. A failure here must
 *  never break the action that caused it. */
export async function noteTriggers(steps) {
  try {
    const a = setOff(steps.filter(x => x.before && x.after && x.a), db);
    if (a) await dispatch(a, false);
  } catch (err) { console.error('Reading triggers failed:', err); }
}

/* =================== the switches for triggered abilities (the Abilities tab) =================== */
// They belong to the game, so everyone sees the same stack; the player's choice is kept for their next games.
const PREFS = 'horde.remind';
const prefs = normPrefs((() => { try { return JSON.parse(localStorage.getItem(PREFS)); } catch { return null; } })());
const holder = k => (k === 'mine' ? store.state?.seats?.[mySeat()] : store.state?.opts);
const setTriggers = (k, v) => dispatch({ t: 'SET_OPT', k: 'triggers', v, ...(k === 'mine' && { seat: mySeat() }) }, false);
function paintPrefs() {
  for (const g of $$('#td-remind .kw-seg')) {
    const on = g.dataset.opt ? store.state?.opts[g.dataset.opt] !== false : (holder(g.dataset.pref)?.triggers ?? prefs[g.dataset.pref]) !== false;
    g.style.setProperty('--i', on ? 0 : 1);
    for (const b of g.querySelectorAll('button')) { const sel = (b.dataset.v === '1') === on; b.classList.toggle('on', sel); b.setAttribute('aria-checked', sel); }
  }
}
// A new game starts with what this player last chose (in a room, only for their own cards).
function carryPrefs() {
  for (const k in prefs) { const o = holder(k); if (o && o.triggers === undefined && !prefs[k] && (k === 'mine' || !store.online)) setTriggers(k, false); }
}
$('#td-remind').addEventListener('click', e => {
  const b = e.target.closest('[data-v]'), g = b?.closest('.kw-seg');
  if (!g) return;
  if (g.dataset.opt) { if (store.state) dispatch({ t: 'SET_OPT', k: g.dataset.opt, v: b.dataset.v === '1' }); return; }
  const k = g.dataset.pref;
  prefs[k] = b.dataset.v === '1';
  try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch {}
  if (holder(k)) setTriggers(k, prefs[k]);
  paintPrefs();
});
paintPrefs();

/* =================== the list =================== */
/** How many things wait on the stack (the badge). */
export const todoCount = () => store.state?.stack.length || 0;

let lastHtml = '';
const seen = new Set();   // already shown once: only new ones slide in
const actionable = (st, p) => !!p.ask || p.missing || p.actions?.length > 0 || p.pick?.pool.length > 0;
// A choice still to make: Resolve waits for it.
const undecided = p => !!p.pick && !p.pick.upTo && p.pick.chosen.length < p.pick.need;
const safeLine = item => { try { return lineOf(item); } catch (err) { console.error(err); return { trig: null, steps: [], plans: [], keys: [], choice: { vals: {} }, check: true }; } };

// The cards to choose from, as small cards to click; nothing to click when all of them go.
const pickGroups = p => groupPool(p.pick.pool, id => { const c = store.state.cards[id]; return zoneOf(store.state, id) === 'battlefield' ? stackKey(db, c, c.owner, store.state) : `${c.ref}|${+!!c.flipped}`; });
function pickHtml(p, off) {
  const { pool, need, upTo, chosen } = p.pick, fixed = !upTo && need === pool.length;
  const cards = pickGroups(p).map((g, k) => {
    const c = store.state.cards[g[0]], d = face(db, c), n = g.filter(id => chosen.includes(id)).length, img = d.img || d.art;
    return `<button class="vcard td-c${n ? ' on' : ''}${img ? '' : ' noimg'}" data-id="${g[0]}" data-g="${k}" aria-pressed="${!!n}" aria-label="${esc(d.name || c.name)}"${off || fixed ? ' disabled' : ''}>${img ? `<img src="${esc(img)}" alt="" draggable="false">` : `<span>${esc(d.name || c.name)}</span>`}${g.length > 1 ? `<b class="td-cn">${n && n < g.length ? `${n}/` : '×'}${g.length}</b>` : ''}</button>`;
  }).join('');
  const says = fixed ? '' : `${chosen.length} of ${need} chosen${upTo ? ' (or fewer)' : ''}`;
  return `<div class="td-pick">${says ? `<small class="td-hint">${says}</small>` : ''}<div class="td-cards">${cards}</div></div>`;
}

const whoOf = item => { const seat = seatFor(item); return seat ? store.state.seats?.[seat]?.name || '' : 'Horde'; };
function headHtml(item, n, rest = '') {
  const s = store.state, d = face(db, { ref: item.ref, flipped: item.flipped }), art = d.art || d.img, card = item.srcs.find(id => s.cards[id]);
  return `<header class="td-head"><span class="vcard td-art" data-id="${card ?? ''}">${art ? `<img src="${esc(art)}" alt="" draggable="false">` : ''}</span>
      <div class="td-title"><b class="td-name">${esc(item.name)}${n > 1 ? ` <span class="td-x">×${n}</span>` : ''}</b>
        <span class="td-tags"><span class="td-when">${esc(item.kind === 'spell' ? 'Spell' : WHENS[item.when] || item.when)}</span><span class="td-who">${esc(whoOf(item))}</span></span></div>${rest}</header>`;
}
// One that waits under the top one: what it is, and its text.
function waitHtml(g) {
  const item = g[0], text = triggerOf(db, item)?.line || '';
  return `<article class="td-line td-wait${seen.has(item.id) ? '' : ' new'}" data-id="${item.id}">${headHtml(item, g.length)}${text ? `<p class="td-text" title="${esc(text)}">${esc(text.split('\n')[0])}</p>` : ''}</article>`;
}
// The top one (and those like it right under it, `g`), with what each step would do now.
function topHtml(g, off) {
  const item = g[0], pl = safeLine(item), { trig, steps, plans, check, modal, keys, gone } = pl, from = item.at;
  const rowsOf = steps.map((st, i) => {
    if (i < from) return '';                                  // done
    const p = plans[i], todo = actionable(st, p), n = p.n;
    const guess = p.guess && pl.choice.vals[keys[i]] === undefined;
    const stepper = p.edit && n != null ? `<span class="td-num"><button class="step sm" data-d="-1" aria-label="Less"${off ? ' disabled' : ''}>−</button><b class="td-n num-edit${guess ? ' guess' : ''}" title="Click to type a number">${Math.abs(n)}</b><button class="step sm" data-d="1" aria-label="More"${off ? ' disabled' : ''}>+</button></span>` : '';
    return `<div class="td-step${todo ? '' : ' none'}" data-i="${i}"><span class="td-lbl">${esc(p.label || '')}</span>${stepper}${guess ? '<small class="td-hint">Set the number</small>' : ''}${todo ? '' : `<small class="td-hint">${p.pick ? 'No such cards here' : 'Nothing to do'}</small>`}${p.pick?.pool.length && p.pick.need ? pickHtml(p, off) : ''}</div>`;
  });
  const rows = modal ? '' : rowsOf.join('');
  // The options of a "choose one", each with its steps under it once chosen.
  const many = modal?.max > 1, short = !!pl.short, fixed = off || started(item);
  const modes = !modal ? '' : `<div class="td-modes" role="${many ? 'group' : 'radiogroup'}" aria-label="${esc(modeText(modal, 0))}"><small class="td-hint">${esc(modeText(modal, pl.on.length))}</small>${modal.modes.map((m, k) => {
    const on = pl.on.includes(k), own = rowsOf.filter((_, i) => pl.of[i] === k).join('');
    return `<button type="button" class="td-mode${on ? ' on' : ''}" data-mode="${k}" role="${many ? 'checkbox' : 'radio'}" aria-checked="${on}"${fixed ? ' disabled' : ''}>${esc(m.text)}</button>${on ? own ? `<div class="td-steps">${own}</div>` : '<p class="td-check">This one is up to you.</p>' : ''}`;
  }).join('')}</div>`;
  const does = plans.some((p, i) => i >= from && actionable(steps[i], p)), dis = off ? ' disabled' : '';
  const all = g.length > 1 && automatic(pl) ? `<button class="ghost-btn" data-act="all"${dis}>All ${g.length}</button>` : '';
  const btns = mine(item) ? `<button class="primary td-apply" data-act="resolve"${off || short || plans.some((p, i) => i >= from && undecided(p)) ? ' disabled' : ''}>${does || short || gone || item.kind === 'spell' ? 'Resolve' : 'Done'}</button>${all}<button class="ghost-btn td-skip" data-act="${item.kind === 'spell' ? 'counter' : 'skip'}"${dis}>${item.kind === 'spell' ? 'Countered' : 'Skip'}</button>`
    : `<p class="td-check">${esc(whoOf(item))} resolves this one.</p>`;
  const says = gone ? 'Its condition isn\'t met any more: it does nothing.' : !steps.length && !modal && check ? 'This one is up to you.' : check ? 'Check the card: the table can\'t tell if this applies, or part of it is up to you.' : '';
  return `<article class="td-line td-topmost${seen.has(item.id) ? '' : ' new'}" data-id="${item.id}" data-n="${g.length}">${headHtml(item, g.length)}
    ${trig?.line ? `<p class="td-text">${esc(modal ? trig.line.split('•')[0].trim() : trig.line)}</p>` : ''}
    ${modes}
    ${rows ? `<div class="td-steps">${rows}</div>` : ''}
    ${says ? `<p class="td-check">${says}</p>` : ''}
    <div class="td-btns">${btns}</div></article>`;
}
const groups = () => stackGroups(store.state.stack, x => triggerOf(db, x)?.effect);
export const stackOff = () => store.busy || resolving() || !resolvable(store.state);

export function renderTodo() {
  const s = store.state;
  if (!s) return;
  paintPrefs();
  const gs = groups(), off = stackOff();
  $('#td-skipall').hidden = s.stack.length < 2;
  $('#td-skipall').disabled = off;
  $('#td-sub').textContent = s.stack.length > 1 ? 'The first one resolves next.' : s.stack.length ? '' : 'Triggered abilities and spells wait here until they resolve, the last one first.';
  const html = gs.map((g, i) => (i ? waitHtml(g) : topHtml(g, off))).join('');
  if (html !== lastHtml) $('#td-list').innerHTML = lastHtml = html;
  for (const x of s.stack) seen.add(x.id);
}

function updateBadges() {
  const t = badgeText(todoCount());
  for (const b of [$('#td-badge'), $('#sp-tabs [data-tab="todo"] .td-badge')]) if (b) { if (b.textContent === t) continue; if (t) b.classList.remove('pop'); b.textContent = t; b.hidden = !t; if (t) { void b.offsetWidth; b.classList.add('pop'); } }
}

// The primary button while something waits on the stack: it resolves the top one. Returns false when nothing does.
export function stackPrimary(btn) {
  const s = store.state, g = !store.busy && resolvable(s) && groups()[0], item = g?.[0];
  if (!item) return false;
  const pl = safeLine(item), wait = !!pl.short || pl.plans.some((p, i) => i >= item.at && undecided(p));
  btn.textContent = !mine(item) ? `Waiting for ${whoOf(item)}` : wait ? `Choose for ${item.name}` : `Resolve ${item.name}`;
  btn.disabled = resolving() || !mine(item) || wait;
  return true;
}
/** What the primary button does then. */
export function stackGo() { const item = store.state.stack.at(-1); if (mine(item)) resolve(item.id); }

let held = false;   // something arrived while the tab had to wait (resolvable)
/** After each render: the badges, opening the tab when something was put on the stack, closing it when it is empty again, and going on with
 *  the turn then. On a phone it would cover the whole table: there only the badge tells. */
export function watchTodo(prev) {
  const s = store.state;
  if (!s) return;
  keepChoices(); carryPrefs();
  updateBadges();
  const open = matchMedia('(min-width: 761px)').matches && shouldAutoOpen(prev, s, panelInfo(), held);
  held = s.stack.length > 0 && !resolvable(s) && (held || arrived(prev, s).length > 0);
  if (open) openPanel('todo', 'auto');
  else if (prev && emptied(prev.stack?.length || 0, s.stack.length) && panelOpen('todo')) closeAutoPanel();
  afterStack();
}

/* =================== the buttons =================== */
$('#td-skipall').addEventListener('click', () => skip(store.state.stack.filter(mine).map(x => x.id)));
$('#td-list').addEventListener('click', e => {
  const el = e.target.closest('[data-act], [data-mode], .step, .td-n, .td-c'), box = el?.closest('.td-line');
  if (!box || el.disabled) return;
  el.blur?.();                                        // or it would take the next Space for itself
  const id = +box.dataset.id, item = store.state?.stack.find(x => x.id === id);
  if (!item) return;
  switch (el.dataset.act) {
    case 'resolve': resolve(id); return;
    case 'all': resolveAll(groups()[0].map(x => x.id)); return;
    case 'skip': skip([id]); return;
    case 'counter': counterSpell(item.card); return;
  }
  const line = safeLine(item), chosen = choiceOf(id);
  if (el.dataset.mode !== undefined) {
    if (line.modal) { chosen.modes = toggleMode(line.on, +el.dataset.mode, line.modal.max); renderTodo(); }
    return;
  }
  const i = +el.closest('.td-step')?.dataset.i;
  if (Number.isNaN(i)) return;
  const p = line.plans[i], at = line.keys[i];
  if (el.classList.contains('td-c')) {
    const g = pickGroups(p)[+el.dataset.g];
    if (g?.includes(+el.dataset.id)) { chosen.picks[at] = togglePick(p.pick.chosen, g, p.pick.need); renderTodo(); }
    return;
  }
  if (p?.n == null) return;
  const sign = p.n < 0 ? -1 : 1, set = v => { chosen.vals[at] = sign * v; renderTodo(); };
  if (el.classList.contains('td-n')) editNumber(el, { get: () => Math.abs(p.n), set, min: 0, max: 999 });
  else set(Math.max(0, Math.min(999, Math.abs(p.n) + +el.dataset.d)));
});
