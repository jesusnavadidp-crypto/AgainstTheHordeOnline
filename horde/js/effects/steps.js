// What each kind of step does: planStep() turns a step into ordinary actions for the state as it is now. The list is STEPS.
import { MOD_MAX, seatOf, signedPT } from '../game.js';
import { abilityByKey } from '../abilities.js';
import { kwOn, power } from '../rules.js';
import { triggerOf } from '../triggers.js';
import { plural } from './words.js';
import { count, isAmount } from './amounts.js';
import { describe, isCreature, kindWord, onBoard, select, sideName, targets, thatPlayer } from './groups.js';
import { pickToken, roleToken } from './tokens.js';

/* ---------- planning ---------- */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Spread `total` over the ids (one share each, an id listed twice gets two), the remainder to the first: [[d, ids]].
function spread(total, ids) {
  if (!ids.length || !total) return [];
  const each = Math.trunc(total / ids.length), extra = total - each * ids.length, by = new Map();
  ids.forEach((id, i) => by.set(id, (by.get(id) || 0) + each + (i === 0 ? extra : 0)));
  const groups = new Map();
  for (const [id, d] of by) if (d) groups.set(d, [...(groups.get(d) || []), id]);
  return [...groups];
}

/** What a step does now: { label, n, edit, guess, actions, missing, ask }. `n`: the number to use (left out: the printed or counted one,
 * times how many times it triggered). `step.ref`: the token's card, found by the panel when `missing`. */
export function planStep(s, db, item, step, n, picked = []) {
  const r = plan1(s, db, item, step, n, picked);
  // Tokens that come from "those tokens plus…" or "twice that many" don't bring more by the same rules.
  if (item.when === 'tokens' && triggerOf(db, item)?.add) r.actions = r.actions.map(a => (a.t === 'CREATE' ? { ...a, extra: true } : a));
  r.actions = r.actions.flatMap(a => apart(a, item.srcs?.length || 1, step.do === 'pick'));
  return r;
}
// A line that triggered `k` times does it all in one action, with `times` for what watches: each time is an event of its own.
function apart(a, k, picked) {
  if (k < 2 || a.times) return [a];
  if (picked && a.t === 'COUNTER' && a.ids.length > 1) return a.ids.map(id => ({ ...a, ids: [id] }));
  const most = ['CREATE', 'CLONE', 'DRAW', 'SEAT_DRAW'].includes(a.t) ? a.n : ['LIFE', 'HORDE_LIFE', 'COUNTER'].includes(a.t) ? Math.abs(a.d) : a.t === 'MOVE' && picked ? a.ids.length : 1;
  return [most > 1 ? { ...a, times: Math.min(k, most) } : a];
}
function plan1(s, db, item, step, n, picked) {
  if (step.do === 'pick') return planPick(s, db, item, step, n, picked);
  if (step.who === 'that') step = { ...step, who: thatPlayer(s, item) };
  const times = item.srcs?.length || 1, owner = item.owner, seat = owner ? seatOf(s, owner) : null;
  const r = { label: '', n: 0, edit: false, guess: false, actions: [], missing: false };
  if (owner && !seat) { r.label = 'Skipped: the player left'; return r; }
  // The number of a step: written, counted from the table, or 1 as a guess.
  const value = spec => {
    if (typeof spec === 'number') return spec;
    const v = spec?.x ? count(s, db, item, spec.x) : null;
    if (v === null || v === undefined) { r.guess = true; return spec?.x?.startsWith('-1 times ') ? -1 : 1; }        // ("loses life equal to…" stays a loss)
    return v;
  };
  const total = (spec, mult = times) => (n ?? value(spec) * (isAmount(spec) ? 1 : mult));
  const sides = who => who === 'you' ? [owner] : who === 'opp' ? (owner ? [undefined] : Object.keys(s.seats || {})) : [undefined, ...Object.keys(s.seats || {})];
  const survivorsHit = who => (who === 'you' ? !!owner : who === 'opp' ? !owner : true);
  const hordeHit = who => (who === 'you' ? !owner : who === 'opp' ? !!owner : true);
  const names = who => who === 'each' ? 'Both sides' : who === 'you' ? sideName(s, owner) : owner ? 'Horde' : 'Survivors';
  const pl = (who, one, many) => (who === 'opp' && !owner) || who === 'each' ? many : one;     // "Survivors lose", "Horde loses"
  const act = r.actions;
  const known = STEPS[step.do];
  if (!known) { r.label = 'Check the card'; return r; }
  known.plan({ s, db, item, step, n, times, owner, seat, r, act, value, total, sides, survivorsHit, hordeHit, names, pl });
  return r;
}

// A step whose cards a player chooses: `picked` so far. Adds r.pick = { pool: the cards that qualify, need, upTo, chosen }.
function planPick(s, db, item, step, n, picked) {
  const chosenWord = STEPS[step.then.do]?.chosen;
  const then = step.then, own = !!step.who, who = step.who === 'that' ? thatPlayer(s, item) : step.who, owner = item.owner;
  const times = item.srcs?.length || 1, seats = Object.keys(s.seats || {});
  const side = who === 'you' ? [owner] : owner ? [undefined] : item.part ? [item.part] : seats;
  const zones = side.map(k => (k ? seatOf(s, k)?.zones : s.zones)).filter(Boolean);
  let pool;
  if (step.hand) pool = who === 'opp' && !owner && !item.part ? [] : zones.flatMap(z => z.hand);
  else if (own) { const all = new Set(select(s, db, item, { ...step.on, who: 'all' }, true)); pool = zones.flatMap(z => z.battlefield).filter(id => all.has(id)); }
  else pool = select(s, db, item, step.on);
  if (then.do === 'destroy') pool = pool.filter(id => !kwOn(s, db, s.cards[id], 'indestructible'));
  if (then.do === 'fight') pool = pool.filter(id => !(item.srcs || []).includes(id));
  // The number on the stepper: how much (damage, counters), else how many cards.
  const much = then.n !== undefined, printed = typeof step.n === 'number' ? step.n : step.n?.x ? count(s, db, item, step.n.x) : null;
  const sharing = step.each && !item.part ? Math.max(1, zones.filter(z => z.battlefield.length).length) : 1;
  const want = !much && n !== undefined ? n : (printed ?? 1) * (isAmount(step.n) ? 1 : then.do === 'fight' ? 1 : times) * sharing;
  const need = Math.min(want, pool.length);
  let chosen = [...new Set(picked)].filter(id => pool.includes(id)).slice(0, need);
  if (!step.upTo && need === pool.length) chosen = pool;      // no choice to make
  const r = planStep(s, db, { ...item, srcs: (item.srcs || []).slice(0, 1) }, { ...then, on: chosen }, much ? n : undefined);
  const ready = step.upTo || chosen.length >= need;
  if (!ready || !chosen.length) r.actions = [];
  const kind = step.hand ? 'card' : kindWord(step.on), verb = { sacrifice: 'sacrifice', discard: 'discard', exile: 'exile' }[then.do];
  const subject = who === 'you' ? sideName(s, owner) : owner ? 'Horde' : item.part ? sideName(s, item.part) : 'Survivors';
  if (own) r.label = `${subject} ${verb}${subject === 'Survivors' ? '' : 's'} ${plural(want, kind)}${step.hand ? ' from their hand' : ''}`;
  else if (!much && chosenWord) r.label = `${chosenWord} ${step.upTo ? 'up to ' : ''}${plural(want, kind)}`;
  if (step.hand && then.do === 'discard') r.label = r.label.replace(' from their hand', '');
  if (!much) { r.n = want; r.edit = !!chosenWord; r.guess = printed === null; }
  // Sacrificed by choice of one of several Survivors, or a Survivor without cards here: they know who.
  return { ...r, pick: { pool, need, upTo: !!step.upTo, chosen } };
}

/* ---------- the steps ---------- */
// One more of each counter that helps the one who proliferates: its own +1/+1 and other counters, the other side's -1/-1,
// and the Survivors' poison when the Horde does it.
function proliferate(s, db, item, v, act) {
  if (!v) return;
  const mine = item.owner ? Object.values(s.seats || {}).flatMap(x => x.zones.battlefield) : s.zones.battlefield;
  const theirs = item.owner ? s.zones.battlefield : Object.values(s.seats || {}).flatMap(x => x.zones.battlefield);
  const has = (ids, f) => ids.filter(id => s.cards[id] && f(s.cards[id]));
  const plus = has(mine, c => (c.counters || 0) > 0), marks = has(mine, c => (c.marks || 0) > 0), minus = has(theirs, c => (c.counters || 0) < 0);
  if (plus.length) act.push({ t: 'COUNTER', ids: plus, d: v });
  if (marks.length) act.push({ t: 'COUNTER', ids: marks, d: v, kind: 'generic' });
  if (minus.length) act.push({ t: 'COUNTER', ids: minus, d: -v });
  if (!item.owner && (s.poison || 0) > 0) act.push({ t: 'POISON', d: v });
}
function planCards({ s, step, times, r, act, total, sides, names, pl }) {
  const v = clamp(total(step.n, times), 0, 500); r.n = v; r.edit = true;
  const verb = step.do === 'draw' ? ['draws', 'draw'] : ['mills', 'mill'];
  r.label = `${names(step.who)} ${pl(step.who, verb[0], verb[1])} ${plural(v, 'card')}`;
  if (!v) return;
  for (const side of sides(step.who)) {
    const zs = side ? seatOf(s, side)?.zones : s.zones;
    if (!zs) continue;
    if (step.do === 'draw') act.push(side ? { t: 'SEAT_DRAW', seat: side, n: v } : { t: 'DRAW', n: v });
    else if (side) { const ids = zs.library.slice(0, v); if (ids.length) act.push({ t: 'MOVE', ids, to: 'graveyard' }); }
    else act.push({ t: 'MILL', n: v });
  }
}
function planToken({ s, db, item, step, times, owner, r, act, total }) {
  const v = clamp(total(step.n, times), 0, step.do === 'copy' ? 100 : 500); r.n = v; r.edit = true;
  if (step.do === 'copy') {
    r.label = `Create ${v} ${v === 1 ? 'copy' : 'copies'} of ${item.name}`;
    const src = item.srcs.find(id => s.cards[id]);
    if (v && src) { const a = { t: 'CLONE', id: src, n: v }; if (db[s.cards[src].ref]?.back) a.dfc = true; if (owner) a.owner = owner; act.push(a); }
    else if (v && db[item.ref]) act.push({ t: 'CREATE', ref: item.ref, name: item.name, n: v, creature: isCreature(db, { ref: item.ref }), ...(owner && { owner }) });   // a token that's gone
    return;
  }
  const ref = step.ref || pickToken(s, db, item, step), d = ref && db[ref];
  r.label = `Create ${v} ${[step.name || 'token', step.p != null && `${step.p}/${step.t}`].filter(Boolean).join(' ')}${step.attacking ? ', tapped and attacking' : step.tapped ? ', tapped' : ''}`;
  if (!d) { r.missing = true; return; }
  if (v) {
    const a = { t: 'CREATE', ref, name: d.name, n: v, creature: /\bCreature\b/.test(d.type || '') };
    if (step.tapped || step.attacking) a.tapped = true;
    if (step.attacking) a.attacking = true;
    if (owner) a.owner = owner;
    act.push(a);
  }
}
function planMove({ s, db, item, step, r, act }) {
  let ids = targets(s, db, item, step.on);
  if (step.do === 'destroy' && typeof step.on !== 'string') ids = ids.filter(id => !kwOn(s, db, s.cards[id], 'indestructible'));
  ids = [...new Set(ids)];
  r.n = ids.length;
  const verb = { destroy: typeof step.on === 'string' ? 'Sacrifice' : 'Destroy', sacrifice: 'Sacrifice', discard: 'Discard', exile: 'Exile', bounce: 'Return to hand', tap: 'Tap' }[step.do];
  r.label = `${verb} ${describe(s, item, step.on, ids)}`;
  if (!ids.length) return;
  act.push(step.do === 'tap' ? { t: 'TAP', ids, v: true } : { t: 'MOVE', ids, to: step.do === 'exile' ? 'exile' : step.do === 'bounce' ? 'hand' : 'graveyard', ...(verb === 'Sacrifice' && { sac: true }) });
}
/** Every kind of step: `plan(k)` says what it does now: it sets k.r (label, n, edit, guess, missing) and adds ordinary actions to
 * k.act. `k`: { s, db, item, step, n, times, owner, seat, r, act } and the helpers of plan1. `chosen`: its verb when a player picks
 * the cards ("Destroy 2 creatures"); without it the step writes its own label. To add a kind of step: an entry here, and a
 * pattern in read.js that makes it. */
export const STEPS = {
  life: { plan({ s, step, times, owner, r, act, total, survivorsHit, hordeHit, names, pl }) {
    const v = total(step.n, times); r.n = v; r.edit = true;
    const d = v, subject = names(step.who);
    r.label = `${subject} ${d < 0 ? pl(step.who, 'loses', 'lose') : pl(step.who, 'gains', 'gain')} ${Math.abs(d)} life`;
    if (!d) return;
    if (survivorsHit(step.who)) act.push({ t: 'LIFE', d, ...(step.who === 'you' && owner && { seat: owner }) });
    if (hordeHit(step.who)) {
      if (d < 0) act.push({ t: 'DAMAGE_HORDE', n: clamp(-d, 0, 1e6) });
      else if (s.hordeLife !== null && s.hordeLife !== undefined) act.push({ t: 'HORDE_LIFE', d });
    }
  } },
  poison: { plan({ step, times, owner, r, act, total, survivorsHit, names }) {
    const v = total(step.n, times); r.n = v; r.edit = true;
    r.label = `${names(step.who)} ${step.who === 'opp' && !owner ? 'get' : 'gets'} ${plural(v, 'poison counter')}`.replace(/^Survivors gets/, 'Survivors get');
    if (v && survivorsHit(step.who)) act.push({ t: 'POISON', d: v });
  } },
  draw: { plan: planCards },
  mill: { plan: planCards },
  token: { plan: planToken },
  copy: { plan: planToken },
  control: { plan({ s, db, item, step, owner, r, act }) {
    // One step for all of it, on the cards as they are now: taking them changes who "an opponent controls" is.
    const ids = targets(s, db, item, step.on), theirs = ids.filter(id => (s.cards[id].owner || '') !== (owner || ''));
    const more = [step.untap && `untap ${ids.length === 1 ? 'it' : 'them'}`, step.kw?.length && `give ${ids.length === 1 ? 'it' : 'them'} ${step.kw.join(' and ')}`].filter(Boolean);
    r.n = ids.length;
    r.label = [`Gain control of ${describe(s, item, step.on, theirs)}${step.eot ? ' until end of turn' : ''}`, ...more].join(', ').replace(/, (?=[^,]*$)/, more.length ? ' and ' : ', ');
    if (!ids.length) return;
    if (theirs.length) act.push({ t: 'TAKE', ids: theirs, to: 'battlefield', ...(owner && { seat: owner }), ...(step.eot && { eot: true }) });
    if (step.untap) act.push({ t: 'TAP', ids, v: false });
    if (step.kw?.length) act.push({ t: 'PUMP', ids, dp: 0, dt: 0, kw: step.kw });
  } },
  role: { plan({ s, db, item, step, owner, r, act }) {
    // An Aura token, made on the creature: one face of a double-faced token card.
    const ids = targets(s, db, item, step.on), ref = step.ref || roleToken(db, item, step.name), d = ref && db[ref];
    r.label = `Put a ${step.name} Role on ${describe(s, item, step.on, ids)}`;
    if (!d) { r.missing = true; return; }
    const back = d.name?.split(' // ')[0].toLowerCase() !== step.name.toLowerCase();
    for (const id of ids) act.push({ t: 'CREATE', ref, name: step.name, n: 1, creature: false, host: id, ...(back && { flipped: true }), ...(owner && { owner }) });
  } },
  again: { plan({ s, item, n, owner, r, act }) {
    // More of the tokens just made, kind by kind, as they are now: tapped, attacking.
    const made = onBoard(s, item.of || []).map(id => s.cards[id]), kinds = new Map();
    for (const c of made) { const k = [c.ref, c.tapped, c.attacking].join('|'); kinds.set(k, [...(kinds.get(k) || []), c]); }
    const times1 = (item.amt || 0) / (item.of?.length || 1);
    const groups = [...kinds.values()].map(cs => [cs[0], Math.round(cs.length * times1)]);
    r.edit = groups.length === 1;
    if (r.edit && n !== undefined) groups[0][1] = n;
    r.n = clamp(groups.reduce((t, g) => t + g[1], 0), 0, 500);
    r.label = groups.length ? `Create ${groups.map(([c, k]) => `${k} more ${c.name}`).join(', ')}` : 'Create more of those tokens: they are gone';
    for (const [c, k] of groups) if (k > 0) act.push({ t: 'CREATE', ref: c.ref, name: c.name, n: clamp(k, 1, 500), creature: !!c.creature,
      ...(c.tapped && { tapped: true }), ...(c.attacking && { attacking: true }), ...(owner && { owner }) });
  } },
  counters: { plan({ s, db, item, step, n, times, r, act, value }) {
    const ids = targets(s, db, item, step.on), self = typeof step.on === 'string';
    const v = n ?? value(step.n) * (isAmount(step.n) ? 1 : self ? ids.length || 1 : times); r.n = v; r.edit = true;
    const what = !step.kind ? (v < 0 ? '-1/-1' : '+1/+1') : step.word || '';
    r.label = `Put ${Math.abs(v)} ${what} counter${Math.abs(v) === 1 ? '' : 's'} on ${describe(s, item, step.on, ids)}`.replace('  ', ' ');
    if (!v || !ids.length) return;
    const put = (d, list, k) => act.push({ t: 'COUNTER', ids: list, d, ...(step.kind ? { kind: step.kind } : {}), ...(k > 1 && Math.abs(d) > 1 && { times: Math.min(k, Math.abs(d)) }) });
    if (self) for (const [d, list] of spread(v, ids)) put(d, list, ids.filter(x => x === list[0]).length); else put(v, ids, times);
  } },
  pump: { plan({ s, db, item, step, n, times, r, act, value }) {
    const ids = targets(s, db, item, step.on), self = typeof step.on === 'string';
    const mult = self ? ids.length || 1 : times;
    const pv = value(step.p), tv = value(step.t), cnt = step.p?.x || step.t?.x;
    let dp = n !== undefined && step.p?.x ? Math.sign(pv || 1) * Math.abs(n) : pv * mult, dt = n !== undefined && step.t?.x ? Math.sign(tv || 1) * Math.abs(n) : tv * mult;
    dp = clamp(dp, -MOD_MAX, MOD_MAX); dt = clamp(dt, -MOD_MAX, MOD_MAX);
    r.n = Math.abs(dp || dt); r.edit = !!cnt || r.guess;
    const bits = [(dp || dt) && signedPT(dp, dt), ...step.kw].filter(Boolean).join(' and ');
    r.label = `${bits ? `Give ${bits} to` : 'Give nothing to'} ${describe(s, item, step.on, ids)} until end of turn`;
    if (!ids.length || (!dp && !dt && !step.kw.length)) return;
    const one = (list, a, b) => act.push({ t: 'PUMP', ids: list, dp: a, dt: b, ...(step.kw.length ? { kw: step.kw } : {}) });
    if (self && (dp || dt) && ids.length > 1) for (const [d, list] of spread(dp, ids)) one(list, d, dt ? Math.round(dt * d / dp) : 0);
    else one(self ? [...new Set(ids)] : ids, dp, dt);
  } },
  destroy: { chosen: 'Destroy', plan: planMove },
  sacrifice: { chosen: 'Sacrifice', plan: planMove },
  discard: { chosen: 'Discard', plan: planMove },
  exile: { chosen: 'Exile', plan: planMove },
  bounce: { chosen: 'Return to hand', plan: planMove },
  tap: { chosen: 'Tap', plan: planMove },
  damage: { plan({ s, db, item, step, times, r, act, total }) {
    const v = total(step.n, times); r.n = v; r.edit = true;
    const all = targets(s, db, item, step.on).filter(id => !kwOn(s, db, s.cards[id], 'indestructible'));
    const dies = all.filter(id => power(s, db, s.cards[id]).t <= v);
    r.label = `Deal ${v} damage to ${describe(s, item, step.on, all)}${dies.length ? `: ${dies.length} die` : ''}`;
    if (v > 0 && dies.length) act.push({ t: 'MOVE', ids: dies, to: 'graveyard' });
  } },
  fight: { plan({ s, db, item, step, r, act }) {
    const src = s.cards[onBoard(s, item.srcs || [])[0]], foe = s.cards[targets(s, db, item, step.on)[0]];
    r.label = `${item.name} fights ${foe?.name || 'it'}`;
    if (!src || !foe) return;
    const a = power(s, db, src), b = power(s, db, foe), falls = (c, hit, t) => hit > 0 && t <= hit && !kwOn(s, db, c, 'indestructible');
    const ids = [...(falls(foe, a.p, b.t) ? [foe.id] : []), ...(falls(src, b.p, a.t) ? [src.id] : [])];
    r.label += ids.length === 2 ? ': both die' : ids.length ? `: ${s.cards[ids[0]].name} dies` : ': both live';
    if (ids.length) act.push({ t: 'MOVE', ids, to: 'graveyard' }); else act.push({ t: 'NOTE', msg: r.label });
  } },
  exiletop: { plan({ s, step, times, owner, r, act, total, hordeHit, names }) {
    // Whose library, when several Survivors have one, is up to them: no step then.
    const v = clamp(total(step.n, times), 0, 500), horde = hordeHit(step.who), libs = Object.keys(s.seats || {}).filter(k => s.seats[k].zones.library.length);
    const side = step.who === 'you' && owner ? owner : horde ? undefined : libs.length === 1 ? libs[0] : null;
    r.n = v; r.edit = true;
    r.label = `${side ? sideName(s, side) : names(step.who)} exile${horde || side ? 's' : ''} the top ${v === 1 ? 'card' : v + ' cards'} of ${horde || side ? 'its' : 'their'} library`.replace(/^(?!Horde)(.+) its library$/, '$1 their library');
    const ids = side === null ? [] : (side ? seatOf(s, side).zones : s.zones).library.slice(0, v);
    if (ids.length) act.push({ t: 'MOVE', ids, to: 'exile' });
  } },
  proliferate: { plan({ s, db, item, n, times, r, act }) {
    const v = n ?? times; r.n = v; r.label = 'Proliferate';
    proliferate(s, db, item, v, act);
  } },
  // One the players do in a dialog (scry, cascade…): `ask` says which, with what number, how many times in a row.
  ability: { plan({ step, n, times, r, value }) {
    const a = abilityByKey(step.key), word = typeof step.n === 'string', runs = Math.min(20, (step.repeat || 1) * times);      // (a word: "until a creature")
    r.n = n ?? (word ? step.n : value(step.n)); r.edit = !word;
    r.label = (a?.menuLabel(r.n) || step.key) + (runs > 1 ? `, ${runs} times` : '');
    if (a && (word || r.n > 0 || step.key === 'discover')) r.ask = { key: step.key, n: r.n, runs };
  } },
};
