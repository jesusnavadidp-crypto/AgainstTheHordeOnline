// What the next thing on the stack does and the choices it needs, drawn for the deck on the table (deck.js) and, on a phone, for the
// Stack tab, which lists all that waits (docs/STACK.md). What to show and when to open: todorules.js (pure). Resolving: stack.js.
import { db } from '../scryfall.js';
import { esc } from '../view.js';
import { zoneOf } from '../game.js';
import { started } from '../stack.js';
import { face } from '../rules.js';
import { WHENS, triggerOf } from '../triggers.js';
import { setOff } from '../effects.js';
import { stackKey } from '../copies.js';
import { $, $$ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch } from './dispatch.js';
import { editNumber } from './numedit.js';
import { openPanel } from './sidepanel.js';
import { afterStack } from './turn.js';
import { responses } from '../respond.js';
import { pulse } from './fx.js';
import { autoOn, autoResolve, byItself, choiceOf, counterSpell, finishAll, keepChoices, lineOf, mine, myPasses, pass, pauseAuto, present, resolve, resolveAll, resolving, runningAll, skip, stopAll, waitingFor } from './stack.js';
import { callDeck, deckOn, onTable, renderDeck, whyOf } from './deck.js';
import { badgeText, groupPool, modeText, normPrefs, resolvable, seatFor, stackGroups, toggleMode, togglePick } from './todorules.js';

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
// "Resolve by itself" belongs to the game too; a new one starts as this player last had it (in a room, its first player).
const AUTO = 'horde.auto';
const autoPref = () => { try { return localStorage.getItem(AUTO) === '1'; } catch { return false; } };
function setAuto(v) {
  try { localStorage.setItem(AUTO, v ? '1' : '0'); } catch {}
  if (store.state) dispatch({ t: 'SET_OPT', k: 'auto', v });
}
const holder = k => (k === 'mine' ? store.state?.seats?.[mySeat()] : store.state?.opts);
const setTriggers = (k, v) => dispatch({ t: 'SET_OPT', k: 'triggers', v, ...(k === 'mine' && { seat: mySeat() }) }, false);
function paintPrefs() {
  for (const g of $$('#td-remind .kw-seg')) {
    const on = g.dataset.opt === 'auto' ? (store.state ? autoOn(store.state) : autoPref()) : g.dataset.opt ? store.state?.opts[g.dataset.opt] !== false : (holder(g.dataset.pref)?.triggers ?? prefs[g.dataset.pref]) !== false;
    g.style.setProperty('--i', on ? 0 : 1);
    for (const b of g.querySelectorAll('button')) { const sel = (b.dataset.v === '1') === on; b.classList.toggle('on', sel); b.setAttribute('aria-checked', sel); }
  }
}
// A new game starts with what this player last chose (in a room, only for their own cards).
function carryPrefs() {
  for (const k in prefs) { const o = holder(k); if (o && o.triggers === undefined && !prefs[k] && (k === 'mine' || !store.online)) setTriggers(k, false); }
  if (store.state.opts.auto === undefined && autoPref() && (!store.online || present()[0] === mySeat())) setAuto(true);
}
$('#td-remind').addEventListener('click', e => {
  const b = e.target.closest('[data-v]'), g = b?.closest('.kw-seg');
  if (!g) return;
  if (g.dataset.opt === 'auto') { setAuto(b.dataset.v === '1'); return; }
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

let lastHtml = '', dragging = false;
const seen = new Set();   // already shown once: only new ones slide in
const actionable = (st, p) => !!p.ask || p.waits || p.missing || p.actions?.length > 0 || p.pick?.pool.length > 0;
// A choice still to make: Resolve waits for it.
export const undecided = p => !!p.pick && !p.pick.upTo && p.pick.chosen.length < p.pick.need;
export const safeLine = item => { try { return lineOf(item); } catch (err) { console.error(err); return { trig: null, steps: [], plans: [], keys: [], choice: { vals: {} }, check: true }; } };

// The cards to choose from, as small cards to click; nothing to click when all of them go.
const pickGroups = p => groupPool(p.pick.pool, id => { const c = store.state.cards[id]; return zoneOf(store.state, id) === 'battlefield' ? stackKey(db, c, c.owner, store.state) : `${c.ref}|${+!!c.flipped}`; });
function pickHtml(p, off, deck) {
  const { pool, need, upTo, chosen } = p.pick, fixed = !upTo && need === pool.length;
  // Beside the deck, cards that are on the table are clicked there.
  if (deck && onTable(pool)) return fixed ? '' : `<small class="td-hint td-onboard">${chosen.length ? `${esc(chosen.map(id => store.state.cards[id].name).join(', '))}${chosen.length < need ? `: ${chosen.length} of ${need} chosen` : ''}` : `Click ${need > 1 ? `${need} cards` : 'a card'} on the table${upTo ? ' (or none)' : ''}`}</small>`;
  const cards = pickGroups(p).map((g, k) => {
    const c = store.state.cards[g[0]], d = face(db, c), n = g.filter(id => chosen.includes(id)).length, img = d.img || d.art;
    return `<button class="vcard td-c${n ? ' on' : ''}${img ? '' : ' noimg'}" data-id="${g[0]}" data-g="${k}" aria-pressed="${!!n}" aria-label="${esc(d.name || c.name)}"${off || fixed ? ' disabled' : ''}>${img ? `<img src="${esc(img)}" alt="" draggable="false">` : `<span>${esc(d.name || c.name)}</span>`}${g.length > 1 ? `<b class="td-cn">${n && n < g.length ? `${n}/` : '×'}${g.length}</b>` : ''}</button>`;
  }).join('');
  const says = fixed ? '' : `${chosen.length} of ${need} chosen${upTo ? ' (or fewer)' : ''}`;
  return `<div class="td-pick">${says ? `<small class="td-hint">${says}</small>` : ''}<div class="td-cards">${cards}</div></div>`;
}

export const whoOf = item => { const seat = seatFor(item); return seat ? store.state.seats?.[seat]?.name || '' : 'Horde'; };
export const orderKey = x => `${x.b}|${x.owner || ''}|${x.kind}`;
// The handle to drag one of a player's own to another place among those put on with it.
const gripHtml = (g, gs) => (mine(g[0]) && !started(g[0]) && gs.filter(x => orderKey(x[0]) === orderKey(g[0]) && !started(x[0])).length > 1
  ? `<button type="button" class="td-grip" aria-label="Change the order: drag, or use the up and down arrows" title="Drag to change the order">⠿</button>` : '');
function headHtml(item, n, rest = '') {
  const s = store.state, d = face(db, { ref: item.ref, flipped: item.flipped }), art = d.art || d.img, card = item.srcs.find(id => s.cards[id]);
  return `<header class="td-head"><span class="vcard td-art" data-id="${card ?? ''}">${art ? `<img src="${esc(art)}" alt="" draggable="false">` : ''}</span>
      <div class="td-title"><b class="td-name">${esc(item.name)}${n > 1 ? ` <span class="td-x">×${n}</span>` : ''}</b>
        <span class="td-tags"><span class="td-when">${esc(item.kind === 'spell' ? 'Spell' : WHENS[item.when] || item.when)}</span><span class="td-who">${esc(whoOf(item))}</span></span></div>${rest}</header>`;
}
// One that waits under the top one: what it is, and its text.
function waitHtml(g, grip) {
  const item = g[0], text = triggerOf(db, item)?.line || '';
  return `<article class="td-line td-wait${seen.has(item.id) ? '' : ' new'}" data-id="${item.id}" data-o="${esc(orderKey(item))}">${headHtml(item, g.length, grip)}${text ? `<p class="td-text" title="${esc(text)}">${esc(text.split('\n')[0])}</p>` : ''}</article>`;
}
// The top one (and those like it right under it, `g`), with what each step would do now. `deck`: beside its card on the table, which
// already shows its text.
export function topHtml(g, off, grip, deck) {
  const item = g[0], pl = safeLine(item), { trig, steps, plans, check, modal, keys, gone } = pl, from = item.at;
  const rowsOf = steps.map((st, i) => {
    if (i < from) return '';                                  // done
    const p = plans[i], todo = actionable(st, p), n = p.n;
    const guess = p.guess && pl.choice.vals[keys[i]] === undefined;
    const stepper = p.edit && n != null ? `<span class="td-num"><button class="step sm" data-d="-1" aria-label="Less"${off ? ' disabled' : ''}>−</button><b class="td-n num-edit${guess ? ' guess' : ''}" title="Click to type a number">${Math.abs(n)}</b><button class="step sm" data-d="1" aria-label="More"${off ? ' disabled' : ''}>+</button></span>` : '';
    return `<div class="td-step${todo ? '' : ' none'}" data-i="${i}"><span class="td-lbl">${esc(p.label || '')}</span>${stepper}${guess ? '<small class="td-hint">Set the number</small>' : ''}${todo ? '' : `<small class="td-hint">${p.pick ? 'No such cards here' : 'Nothing to do'}</small>`}${p.pick?.pool.length && p.pick.need ? pickHtml(p, off, deck) : ''}</div>`;
  });
  const rows = modal ? '' : rowsOf.join('');
  // The options of a "choose one", each with its steps under it once chosen.
  const many = modal?.max > 1, short = !!pl.short, fixed = off || started(item);
  const modes = !modal ? '' : `<div class="td-modes" role="${many ? 'group' : 'radiogroup'}" aria-label="${esc(modeText(modal, 0))}"><small class="td-hint">${esc(modeText(modal, pl.on.length))}</small>${modal.modes.map((m, k) => {
    const on = pl.on.includes(k), own = rowsOf.filter((_, i) => pl.of[i] === k).join('');
    return `<button type="button" class="td-mode${on ? ' on' : ''}" data-mode="${k}" role="${many ? 'checkbox' : 'radio'}" aria-checked="${on}"${fixed ? ' disabled' : ''}>${esc(m.text)}</button>${on ? own ? `<div class="td-steps">${own}</div>` : '<p class="td-check">This one is up to you.</p>' : ''}`;
  }).join('')}</div>`;
  // "Target player": whom it is aimed at, when there is more than one to choose from.
  const aim = !gone && pl.aim?.options.length > 1 ? pl.aim : null;
  const players = !aim ? '' : `<div class="td-aim" role="radiogroup" aria-label="Choose a player"><small class="td-hint">Choose a player</small>${aim.options.map(k =>
    `<button type="button" class="chip${aim.chosen === k ? ' gold' : ''}" data-who="${esc(k)}" role="radio" aria-checked="${aim.chosen === k}"${fixed ? ' disabled' : ''}>${esc(k ? store.state.seats[k]?.name || 'Survivor' : 'Horde')}</button>`).join('')}</div>`;
  const does = plans.some((p, i) => i >= from && actionable(steps[i], p)), dis = off ? ' disabled' : '';
  const all = store.state.stack.length > 1 ? `<button class="ghost-btn" data-act="all" title="Resolve them all, one after another, until one needs you"${dis}>All</button>` : '';
  // The Horde's, and someone could respond: each of them passes first. The others can go on without them.
  const wait = waitingFor(item), me = myPasses(item), names = wait.map(x => store.state.seats[x]?.name || 'a player').join(' and ');
  const could = me.length ? [...new Set(me.flatMap(x => responses(store.state, db, x)))].join(', ') : '';
  const btns = runningAll() && !me.length ? `${wait.length ? `<button class="ghost-btn" data-act="resolve"${dis}>Don't wait</button>` : '<button class="primary td-apply" data-act="finish" title="The rest at once">Finish now</button>'}<button class="ghost-btn" data-act="stop">Stop</button>`
    : me.length ? `<button class="primary td-apply" data-act="pass"${dis}>Pass</button><button class="ghost-btn" data-act="pass-all" title="Until the turn ends"${dis}>Pass this turn</button>`
    : wait.length ? `<button class="ghost-btn" data-act="resolve"${dis}>Don't wait</button>`
    : mine(item) ? `<button class="primary td-apply" data-act="resolve"${off || short || unaimed(pl) || plans.some((p, i) => i >= from && undecided(p)) ? ' disabled' : ''}>${does || short || gone || item.kind === 'spell' ? 'Resolve' : 'Done'}</button>${all}<button class="ghost-btn td-skip" data-act="${item.kind === 'spell' ? 'counter' : 'skip'}"${dis}>${item.kind === 'spell' ? 'Countered' : 'Skip'}</button>`
    : `<p class="td-check">${esc(whoOf(item))} resolves this one.</p>`;
  const says = me.length ? `You could respond: ${could}.` : wait.length ? `Waiting for ${names} to pass.` : gone ? 'Its condition isn\'t met any more: it does nothing.' : !steps.length && !modal && check ? 'This one is up to you.' : check ? 'Check the card: the table can\'t tell if this applies, or part of it is up to you.' : '';
  return `<article class="td-line td-topmost${seen.has(item.id) ? '' : ' new'}" data-id="${item.id}" data-o="${esc(orderKey(item))}">${deck ? `<header class="dk-head"><small>${esc(item.owner || item.part ? whoOf(item) : 'The Horde')}</small><b>${esc(item.name)}</b><span>${esc(whyOf(item))}</span></header>` : headHtml(item, g.length, grip)}
    ${trig?.line && !deck ? `<p class="td-text">${esc(modal ? trig.line.split('•')[0].trim() : trig.line)}</p>` : ''}
    ${players}${modes}
    ${rows ? `<div class="td-steps">${rows}</div>` : ''}
    ${says ? `<p class="td-check">${esc(says)}</p>` : ''}
    <div class="td-btns">${btns}</div></article>`;
}
const groups = () => stackGroups(store.state.stack, x => triggerOf(db, x)?.effect);
export const stackOff = () => store.busy || resolving() || !resolvable(store.state);

// After a choice on the screen: wherever it is drawn.
export const redraw = () => { renderTodo(); renderDeck(); stackPrimary($('#btn-primary')); };
export function renderTodo() {
  const s = store.state;
  if (!s || dragging) return;
  const gs = groups(), off = stackOff();
  $('#td-skipall').hidden = s.stack.length < 2;
  $('#td-skipall').disabled = off;
  $('#td-auto').checked = autoOn(s);
  $('#td-sub').textContent = s.stack.length > 1 ? 'The first one resolves next.' : s.stack.length ? '' : 'Triggered abilities and spells wait here until they resolve, the last one first.';
  const html = gs.map((g, i) => (i ? waitHtml(g, gripHtml(g, gs)) : topHtml(g, off, gripHtml(g, gs)))).join('');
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
  const on = waitingFor(item);
  btn.textContent = myPasses(item).length ? `Pass: ${item.name}` : runningAll() ? 'Finish now' : on.length ? `Waiting for ${on.map(x => s.seats[x]?.name).join(' and ')}` : !mine(item) ? `Waiting for ${whoOf(item)}`
    : choosing(item) ? `Choose for ${item.name}` : byItself(item) ? `${item.name} resolves…` : `Resolve ${item.name}`;
  btn.disabled = resolving() && !runningAll();
  return true;
}
const unaimed = pl => pl.aim?.options.length > 1 && pl.aim.chosen === undefined;
const choosing = item => { const pl = safeLine(item); return !!pl.short || unaimed(pl) || pl.plans.some((p, i) => i >= item.at && undecided(p)); };
/** What the primary button does then: pass, show what it waits for, or resolve it. */
export function stackGo() {
  const item = store.state.stack.at(-1);
  if (myPasses(item).length) pass(item.id);
  else if (runningAll()) finishAll();
  else if (waitingFor(item).length || !mine(item) || choosing(item)) { if (deckOn()) callDeck(); else openPanel('todo'); }
  else resolve(item.id);
}

/** After each render: the badges, the deck, and going on: with the next one, or with the turn. */
export function watchTodo(prev) {
  const s = store.state;
  if (!s) return;
  keepChoices(); carryPrefs(); paintPrefs();
  updateBadges();
  const top = s.stack.at(-1);
  if (top && top.id !== prev?.stack?.at(-1)?.id && resolvable(s)) pulse(top.srcs);
  renderDeck(prev);
  autoResolve(); afterStack();
}

/* =================== the buttons =================== */
$('#td-skipall').addEventListener('click', () => skip(store.state.stack.filter(mine).map(x => x.id)));
for (const list of [$('#td-list'), $('#dk-say')]) list.addEventListener('click', e => {
  const el = e.target.closest('[data-act], [data-mode], [data-who], .step, .td-n, .td-c'), box = el?.closest('.td-line');
  if (!box || el.disabled) return;
  el.blur?.();                                        // or it would take the next Space for itself
  const id = +box.dataset.id, item = store.state?.stack.find(x => x.id === id);
  if (!item) return;
  switch (el.dataset.act) {
    case 'resolve': resolve(id); return;
    case 'pass': pass(id); return;
    case 'pass-all': pass(id, true); return;
    case 'all': resolveAll(); return;
    case 'finish': finishAll(); return;
    case 'stop': stopAll(); return;
    case 'skip': skip([id]); return;
    case 'counter': counterSpell(item.card); return;
  }
  const line = safeLine(item), chosen = choiceOf(id);
  if (el.dataset.mode !== undefined) {
    if (line.modal) { chosen.modes = toggleMode(line.on, +el.dataset.mode, line.modal.max); redraw(); }
    return;
  }
  if (el.dataset.who !== undefined) { if (!started(item)) { chosen.who = el.dataset.who; chosen.picks = {}; redraw(); } return; }
  const i = +el.closest('.td-step')?.dataset.i;
  if (Number.isNaN(i)) return;
  const p = line.plans[i], at = line.keys[i];
  if (el.classList.contains('td-c')) {
    const g = pickGroups(p)[+el.dataset.g];
    if (g?.includes(+el.dataset.id)) { chosen.picks[at] = togglePick(p.pick.chosen, g, p.pick.need); redraw(); }
    return;
  }
  if (p?.n == null) return;
  const sign = p.n < 0 ? -1 : 1, set = v => { chosen.vals[at] = sign * v; redraw(); };
  if (el.classList.contains('td-n')) editNumber(el, { get: () => Math.abs(p.n), set, min: 0, max: 999 });
  else set(Math.max(0, Math.min(999, Math.abs(p.n) + +el.dataset.d)));
});
$('#td-auto').addEventListener('change', e => { e.target.blur(); setAuto(e.target.checked); });

/* =================== the order of a player's own =================== */
// `boxes`: the lines that can swap places, as they are to be from the top down.
function sendOrder(boxes) {
  const gs = groups(), ids = boxes.flatMap(b => gs.find(g => g[0].id === +b.dataset.id)?.map(x => x.id) || []);
  dispatch({ t: 'STACK_ORDER', ids: ids.reverse() });
}
const mates = box => [...$$('#td-list .td-line')].filter(b => b.dataset.o === box.dataset.o && b.querySelector('.td-grip'));
$('#td-list').addEventListener('pointerdown', e => {
  const grip = e.target.closest('.td-grip'), box = grip?.closest('.td-line');
  if (!box || e.button) return;
  e.preventDefault();
  const list = mates(box), mid = list.map(b => { const r = b.getBoundingClientRect(); return r.top + r.height / 2; }), from = list.indexOf(box), y0 = e.clientY;
  let to = from;
  dragging = true; pauseAuto(true);
  grip.setPointerCapture(e.pointerId);
  box.classList.add('td-drag');
  const move = ev => {
    const at = mid[from] + ev.clientY - y0;
    to = mid.filter((m, k) => k !== from && m < at).length;
    box.style.transform = `translateY(${ev.clientY - y0}px)`;
    list.forEach((b, k) => { if (b !== box) b.style.transform = k < from && k >= to ? `translateY(${box.offsetHeight}px)` : k > from && k <= to ? `translateY(${-box.offsetHeight}px)` : ''; });
  };
  const end = ev => {
    grip.removeEventListener('pointermove', move);
    for (const b of list) b.style.transform = '';
    box.classList.remove('td-drag');
    dragging = false;
    if (ev.type === 'pointerup' && to !== from) { list.splice(from, 1); list.splice(to, 0, box); sendOrder(list); }
    renderTodo(); pauseAuto(false);
  };
  grip.addEventListener('pointermove', move);
  for (const t of ['pointerup', 'pointercancel']) grip.addEventListener(t, end, { once: true });
});
$('#td-list').addEventListener('keydown', e => {
  const box = e.target.closest('.td-grip')?.closest('.td-line'), by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!box || !by) return;
  e.preventDefault();
  const list = mates(box), k = list.indexOf(box);
  if (!list[k + by]) return;
  [list[k], list[k + by]] = [list[k + by], list[k]];
  sendOrder(list);
});
