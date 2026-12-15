// The To do tab: what cards' triggered abilities and spells ask for, with a button to apply the part the table
// understands (docs/ABILITIES.md). What to show and when to open: todorules.js (pure). Reading and planning: triggers.js, effects.js.
import { db, ensure } from '../scryfall.js';
import { esc } from '../view.js';
import { zoneOf } from '../game.js';
import { face } from '../rules.js';
import { WHENS, newTriggers, triggerOf } from '../triggers.js';
import { pickToken, planStep, readEffects, splitHands, stepsOf, handSeats, readModes, resolveSteps } from '../effects.js';
import { stackKey } from '../copies.js';
import { $, $$ } from './dom.js';
import { mySeat, store } from './store.js';
import { dispatch, era } from './dispatch.js';
import { toast } from './fx.js';
import { editNumber } from './numedit.js';
import { closeAutoPanel, openPanel, panelInfo, panelOpen } from './sidepanel.js';
import { findToken, runAbility } from './abilitymenu.js';
import { afterResolve } from './cards.js';
import { badgeText, emptied, groupPool, mustWait, newLines, normPrefs, numKey, pruneKept, shouldAutoOpen, togglePick, visible, modeText, toggleMode } from './todorules.js';

/* =================== finding what an action set off =================== */
const QUIET = new Set(['TRIGGER', 'TRIGGER_DONE', 'NOTE']);   // these never set anything off
const CHUNK = 60;

/** From settle (dispatch.js): the steps it took, [{ before, after, a }]. Adds what they set off to the list, in TRIGGER actions.
 *  A failure here must never break the action that caused it. */
export async function noteTriggers(steps) {
  try {
    const items = [];
    for (const { before, after, a } of steps) if (before && after && a && !QUIET.has(a.t)) items.push(...splitHands(after, db, newTriggers(before, after, db, a)));
    for (let i = 0; i < items.length; i += CHUNK) await dispatch({ t: 'TRIGGER', items: items.slice(i, i + CHUNK) }, false);
  } catch (err) { console.error('Reading triggers failed:', err); }
}

/* =================== reminder switches (the Abilities tab) =================== */
const PREFS = 'horde.remind';
let prefs = normPrefs((() => { try { return JSON.parse(localStorage.getItem(PREFS)); } catch { return null; } })());
function paintPrefs() {
  for (const g of $$('#td-remind [data-pref]')) {
    const on = prefs[g.dataset.pref];
    g.style.setProperty('--i', on ? 0 : 1);
    for (const b of g.querySelectorAll('button')) { const sel = (b.dataset.v === '1') === on; b.classList.toggle('on', sel); b.setAttribute('aria-checked', sel); }
  }
}
$('#td-remind').addEventListener('click', e => {
  const b = e.target.closest('[data-v]'), g = b?.closest('[data-pref]');
  if (!g) return;
  prefs = { ...prefs, [g.dataset.pref]: b.dataset.v === '1' };
  try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch {}
  paintPrefs(); refresh();
});
paintPrefs();

/* =================== the list =================== */
const lines = s => visible(s?.todo, mySeat(), !!store.online, prefs);
/** How many lines wait for this player (the badge). */
export const todoCount = () => lines(store.state).length;

let kept = {};            // numbers typed by the player: numKey(line id, step) → number
let picks = {};           // cards chosen for a step: numKey(line id, step) → [card ids]
let working = false;      // applying a line: the buttons wait
let lastHtml = '';
const seen = new Set();   // lines already shown once: only new ones slide in
const effects = new Map();

// What a line says and what each of its steps would do now.
function planLine(item) {
  const trig = triggerOf(db, item);
  if (!trig) return { trig: null, steps: [], plans: [], check: true };
  const key = `${item.name}\n${trig.effect}`;
  if (!effects.has(key)) effects.set(key, readEffects(trig.effect, item.name));
  const modal = readModes(trig.effect, item.name);
  if (modal) return planModes(item, trig, modal);
  const { steps: all, check } = effects.get(key), steps = stepsOf(item, all);
  return { trig, steps, keys: steps.map((st, i) => i), item, check: check && !item.part, plans: steps.map((st, i) => plan(item, st, i)) };
}
// "Choose one —": the steps of the options chosen, each with a number of its own (`keys`), so choosing another option doesn't
// move what was set on this one. `ends`: after which step each option's end.
let chose = {};
const chosenModes = item => chose[numKey(item.id, 'm')] || [];
function planModes(item, trig, modal) {
  const on = [...chosenModes(item)].sort((a, b) => a - b), seats = Object.keys(store.state.seats || {}), steps = [], keys = [], of = [];
  let check = modal.check, unread = false;
  // "Each opponent discards", with one Survivor: theirs to choose, right here. With several, it's up to them.
  if (!item.owner && seats.length === 1) item = { ...item, part: seats[0] };
  for (const k of on) {
    const m = modal.modes[k];
    check ||= m.check; unread ||= !m.steps.length;
    m.steps.forEach((st, i) => {
      if (handSeats(store.state, item, st).length > 1) { check = true; return; }
      steps.push(st); keys.push(100 * (k + 1) + i); of.push(k);
    });
  }
  return { trig, modal, on, steps, keys, of, item, unread, check: on.length > 0 && check, plans: steps.map((st, i) => plan(item, st, keys[i])) };
}
const plan = (item, st, i) => planStep(store.state, db, item, st, kept[numKey(item.id, i)], picks[numKey(item.id, i)]);
const actionable = (st, p) => !!p.ask || p.missing || p.actions?.length > 0 || p.pick?.pool.length > 0;
// A choice still to make: Apply waits for it.
const undecided = p => !!p.pick && !p.pick.upTo && p.pick.chosen.length < p.pick.need;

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

function lineHtml(item, off) {
  const s = store.state;
  let pl;
  try { pl = planLine(item); } catch (err) { console.error(err); pl = { trig: null, steps: [], plans: [], check: true }; }
  const { trig, steps, plans, check, modal, keys = [] } = pl;
  const d = face(db, { ref: item.ref, flipped: item.flipped });
  const art = d.art || d.img, card = item.srcs.find(id => s.cards[id]);
  const who = item.owner && !store.online ? s.seats?.[item.owner]?.name : '';
  const rowsOf = steps.map((st, i) => {
    const p = plans[i], todo = actionable(st, p), n = p.n;
    const guess = p.guess && kept[numKey(item.id, keys[i])] === undefined;
    const stepper = p.edit && n != null ? `<span class="td-num"><button class="step sm" data-d="-1" aria-label="Less"${off ? ' disabled' : ''}>−</button><b class="td-n num-edit${guess ? ' guess' : ''}" title="Click to type a number">${Math.abs(n)}</b><button class="step sm" data-d="1" aria-label="More"${off ? ' disabled' : ''}>+</button></span>` : '';
    return `<div class="td-step${todo ? '' : ' none'}" data-i="${i}"><span class="td-lbl">${esc(p.label || '')}</span>${stepper}${guess ? '<small class="td-hint">Set the number</small>' : ''}${todo ? '' : `<small class="td-hint">${p.pick ? 'No such cards here' : 'Nothing to do'}</small>`}${p.pick?.pool.length && p.pick.need ? pickHtml(p, off) : ''}</div>`;
  });
  const rows = modal ? '' : rowsOf.join('');
  const go = plans.some((p, i) => actionable(steps[i], p));
  // The options of a "choose one", each with its steps under it once chosen.
  const many = modal?.max > 1, short = modal && pl.on.length < Math.max(1, modal.min);
  const modes = !modal ? '' : `<div class="td-modes" role="${many ? 'group' : 'radiogroup'}" aria-label="${esc(modeText(modal, 0))}"><small class="td-hint">${esc(modeText(modal, pl.on.length))}</small>${modal.modes.map((m, k) => {
    const on = pl.on.includes(k), own = rowsOf.filter((_, i) => pl.of[i] === k).join('');
    return `<button type="button" class="td-mode${on ? ' on' : ''}" data-mode="${k}" role="${many ? 'checkbox' : 'radio'}" aria-checked="${on}"${off ? ' disabled' : ''}>${esc(m.text)}</button>${on ? own ? `<div class="td-steps">${own}</div>` : '<p class="td-check">This one is up to you.</p>' : ''}`;
  }).join('')}</div>`;
  const btns = modal ? `<button class="primary td-apply" data-act="${go ? 'apply' : 'skip'}"${off || short || plans.some(undecided) ? ' disabled' : ''}>${go || short ? 'Apply' : 'Done'}</button><button class="ghost-btn td-skip" data-act="skip"${off ? ' disabled' : ''}>Skip</button>`
    : steps.length
    ? `${go ? `<button class="primary td-apply" data-act="apply"${off || plans.some(undecided) ? ' disabled' : ''}>Apply</button>` : ''}<button class="ghost-btn td-skip" data-act="skip"${off ? ' disabled' : ''}>Skip</button>`
    : `<button class="ghost-btn td-skip" data-act="skip"${off ? ' disabled' : ''}>Done</button>`;
  const cls = `td-line${seen.has(item.id) ? '' : ' new'}`;
  return `<article class="${cls}" data-id="${item.id}">
    <header class="td-head"><span class="vcard td-art" data-id="${card ?? ''}">${art ? `<img src="${esc(art)}" alt="" draggable="false">` : ''}</span>
      <div class="td-title"><b class="td-name">${esc(item.name)}${item.srcs.length > 1 ? ` <span class="td-x">×${item.srcs.length}</span>` : ''}</b>
        <span class="td-tags"><span class="td-when">${esc(WHENS[item.when] || item.when)}</span>${who ? `<span class="td-who">${esc(who)}</span>` : ''}</span></div></header>
    ${trig?.line ? `<p class="td-text">${esc(modal ? trig.line.split('•')[0].trim() : trig.line)}</p>` : ''}
    ${modes}
    ${rows ? `<div class="td-steps">${rows}</div>` : ''}
    ${!steps.length && !modal ? '<p class="td-check">This one is up to you.</p>' : check ? '<p class="td-check">Check the card: the table can\'t tell if this applies, or part of it is up to you.</p>' : ''}
    <div class="td-btns">${btns}</div></article>`;
}

const stackN = s => (s.phase === 'resolve' ? s.zones.stack.length : 0);
// A Horde spell still on the stack: what it does, and the same two buttons as under the card. Resolved, it becomes a line.
function spellHtml(id) {
  const c = store.state.cards[id], d = face(db, c), art = d.art || d.img, off = store.busy ? ' disabled' : '';
  return `<article class="td-line td-spell" data-spell="${id}">
    <header class="td-head"><span class="vcard td-art" data-id="${id}">${art ? `<img src="${esc(art)}" alt="" draggable="false">` : ''}</span>
      <div class="td-title"><b class="td-name">${esc(c.name)}</b><span class="td-tags"><span class="td-when">On the stack</span></span></div></header>
    ${d.text ? `<p class="td-text">${esc(d.text)}</p>` : ''}
    <div class="td-btns"><button class="primary td-apply" data-spell-act="resolve"${off}>Resolved</button><button class="ghost-btn" data-spell-act="counter"${off}>Countered</button></div></article>`;
}

export function renderTodo() {
  const s = store.state;
  if (!s) return;
  kept = pruneKept(kept, s.todo); picks = pruneKept(picks, s.todo); chose = pruneKept(chose, s.todo);
  const list = lines(s), off = store.busy || working || s.phase === 'horde';
  $('#td-skipall').hidden = list.length < 2;
  $('#td-skipall').disabled = off;
  $('#td-sub').textContent = list.length || stackN(s) ? '' : 'Triggered abilities and spells will show here when they happen, with a button to apply what they do.';
  const stack = s.phase === 'resolve' ? s.zones.stack : [];
  const html = stack.map(id => spellHtml(id)).join('') + list.map(x => lineHtml(x, off)).join('');
  if (html !== lastHtml) $('#td-list').innerHTML = lastHtml = html;
  for (const x of list) seen.add(x.id);
}
// A change to the list or the switches: redraw what shows.
function refresh() {
  updateBadges();
  if (store.state && panelOpen('todo')) renderTodo();
}

function updateBadges() {
  const t = badgeText(store.state ? todoCount() : 0);
  for (const b of [$('#td-badge'), $('#sp-tabs [data-tab="todo"] .td-badge')]) if (b) { if (b.textContent === t) continue; if (t) b.classList.remove('pop'); b.textContent = t; b.hidden = !t; if (t) { void b.offsetWidth; b.classList.add('pop'); } }
}

let held = false;   // lines arrived while the tab had to wait (mustWait)
/** After each render: the badges, opening the tab when something triggered or a spell went on the stack, closing it when the
 *  list is empty again. On a phone it would cover the whole table: there only the badge tells. */
export function watchTodo(prev) {
  const s = store.state;
  if (!s) return;
  updateBadges();
  const open = matchMedia('(min-width: 761px)').matches && shouldAutoOpen(prev, s, mySeat(), !!store.online, prefs, panelInfo(), held);
  held = mustWait(s) && (held || newLines(prev, s, mySeat(), !!store.online, prefs).length > 0) && todoCount() > 0;
  if (open) openPanel('todo', 'auto');
  else if (prev && !s.zones.stack.length && (emptied(lines(prev).length, todoCount()) || (prev.zones.stack.length && !todoCount())) && panelOpen('todo')) closeAutoPanel();
}

/* =================== skipping and applying =================== */
const find = id => store.state?.todo.find(x => x.id === id);

async function skip(ids) {
  if (working || !ids.length) return;
  working = true; renderTodo();
  try { await dispatch({ t: 'TRIGGER_DONE', ids }); } finally { working = false; renderTodo(); }
}

// The token's card data, loaded: from the card's related tokens, else a search.
async function tokenRef(item, st) {
  await ensure(db[item.ref]?.parts || []).catch(() => {});
  return pickToken(store.state, db, item, st) || (await findToken(st.name, st.p, st.t))?.id || null;
}

async function apply(id) {
  if (working || store.busy || store.state.phase === 'horde') return;
  if (!find(id)) return;
  working = true; renderTodo();
  try {
    const { steps: found, plans, keys, item } = planLine(find(id));
    if (plans.some(undecided)) return;
    const steps = [], mine = plans.map(p => p.pick?.chosen);       // (the choices go with the line)
    for (let i = 0; i < found.length; i++) {
      let st = found[i];
      if (plan(item, st, keys[i]).missing) {
        const ref = await tokenRef(item, st.then || st).catch(() => null);
        if (!ref) { toast(`Couldn't load the ${(st.then || st).name || 'token'}: check the connection.`); return; }
        st = st.then ? { ...st, then: { ...st.then, ref } } : { ...st, ref };
      }
      steps.push(st);
    }
    const r = await dispatch({ t: 'TRIGGER_DONE', ids: [id] });          // first, so two players pressing at once apply it once
    if (!r.before?.todo?.some(x => x.id === id)) return;
    const now = era.n, set = steps.map((st, i) => kept[numKey(id, keys[i])]);
    await resolveSteps(steps, {
      plan: (i, n) => planStep(store.state, db, item, steps[i], set[i] ?? n, mine[i]),
      send: async a => !!(await dispatch(a, false)).before,
      ask: (x, at, of) => runAbility(x.key, x.n, item.owner, at, of),
      alive: () => !!store.state && era.n === now && !find(id),          // (back on the list: someone undid it)
    });
  } finally { working = false; renderTodo(); }
}

$('#td-skipall').addEventListener('click', () => skip(lines(store.state).map(x => x.id)));
$('#td-list').addEventListener('click', e => {
  const sp = e.target.closest('[data-spell-act]');
  if (sp) { dispatch({ t: 'RESOLVE_STACK', id: +sp.closest('[data-spell]').dataset.spell, ...(sp.dataset.spellAct === 'counter' ? { countered: true } : {}) }).then(afterResolve); return; }
  const el = e.target.closest('[data-act], [data-mode], .step, .td-n, .td-c'), line = el?.closest('.td-line');
  if (!line || el.disabled) return;
  const id = +line.dataset.id;
  if (el.dataset.act === 'apply') { apply(id); return; }
  if (el.dataset.act === 'skip') { skip([id]); return; }
  const item = find(id);
  if (item && el.dataset.mode !== undefined) {
    const { modal } = planLine(item);
    if (modal) { chose[numKey(id, 'm')] = toggleMode(chosenModes(item), +el.dataset.mode, modal.max); renderTodo(); }
    return;
  }
  const i = +el.closest('.td-step')?.dataset.i;
  if (!item || Number.isNaN(i)) return;
  const line1 = planLine(item), p = line1.plans[i], at = numKey(id, line1.keys[i]);
  if (el.classList.contains('td-c')) {
    const g = pickGroups(p)[+el.dataset.g];
    if (g?.includes(+el.dataset.id)) { picks[at] = togglePick(p.pick.chosen, g, p.pick.need); renderTodo(); }
    return;
  }
  if (p?.n == null) return;
  const sign = p.n < 0 ? -1 : 1, set = v => { kept[at] = sign * v; renderTodo(); };
  if (el.classList.contains('td-n')) editNumber(el, { get: () => Math.abs(p.n), set, min: 0, max: 999 });
  else set(Math.max(0, Math.min(999, Math.abs(p.n) + +el.dataset.d)));
});
