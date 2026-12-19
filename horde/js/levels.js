// Cards that level up: Classes, "Level up" creatures and Station (Spacecraft, Planets), and crewing a Vehicle. Pure. `face` in
// rules.js gives the card as it is at its level, so all that reads a card follows. A Class's level is c.level (1 when there is none);
// level and charge counters are the any-kind ones (c.marks).
const cache = new Map();

function parse(text, type) {
  const lines = text.replace(/[–—]/g, m => (m === '–' ? '-' : m)).split('\n');
  if (/\bClass\b/.test(type)) {
    const base = [], steps = [];
    for (const l of lines) {
      const m = l.match(/^((?:\{[^}]+\})+): Level (\d+)\.?$/i);
      if (m) steps.push({ n: +m[2], cost: m[1], lines: [] }); else (steps.at(-1)?.lines || base).push(l);
    }
    return steps.length ? { kind: 'class', base, steps } : null;
  }
  const up = lines.findIndex(l => /^Level up \{/i.test(l));
  if (up >= 0) {
    const base = lines.slice(0, up), steps = [];
    for (const l of lines.slice(up + 1)) {
      const m = l.match(/^LEVEL (\d+)(?:-\d+|\+)$/), pt = l.match(/^([\d*]+)\/([\d*]+)$/), at = steps.at(-1);
      if (m) steps.push({ n: +m[1], lines: [] });
      else if (at && !at.lines.length && pt && !at.power) { at.power = pt[1]; at.toughness = pt[2]; } else (at?.lines || base).push(l);
    }
    return steps.length ? { kind: 'leveler', base, steps, cost: lines[up].match(/^Level up ((?:\{[^}]+\})+)/i)[1] } : null;
  }
  const st = lines.findIndex(l => /^Station\b/.test(l));
  if (st < 0) return null;
  const base = lines.slice(0, st), steps = [];
  for (const l of lines.slice(st + 1)) {
    const m = l.match(/^(\d+)\+ \| (.+)$/);
    if (m) steps.push({ n: +m[1], lines: [m[2]] }); else (steps.at(-1)?.lines || base).push(l);
  }
  const cre = lines[st].match(/\bcreature at (\d+)\+/i);
  return { kind: 'station', base, steps, creature: cre ? +cre[1] : /\bSpacecraft\b/.test(type) ? steps.at(-1)?.n ?? null : null };
}
/** How a face levels up: { kind: 'class' | 'leveler' | 'station', base, steps: [{ n, lines }] }, or null. */
export function readLevels(f) {
  if (!f?.text) return null;
  let r = cache.get(f.text);
  if (r === undefined) cache.set(f.text, r = /\bLevel (?:up|\d)|^Station\b/im.test(f.text) ? parse(f.text, f.type || '') : null);
  return r;
}
const levelNow = (r, c) => (r.kind === 'class' ? c?.level || 1 : c?.marks || 0);

const asCreature = type => (/\bCreature\b/.test(type) ? type : type.replace(/^([^—]*?)(\s*—.*)?$/, (m, a, b) => `${a.trim()} Creature${b || ''}`));
/** A face as card `c` has it now: the abilities, size and type of its level, and of a crewed Vehicle. `whole`: its full text. */
export function atLevel(f, c) {
  const r = readLevels(f);
  if (!r) return c?.anim ? { ...f, type: asCreature(f.type || '') } : f;
  const now = levelNow(r, c), on = r.steps.filter(x => x.n <= now), out = { ...f, whole: f.text };
  let lines;
  if (r.kind === 'class') {
    const next = r.steps.find(x => x.n === now + 1);
    lines = [...r.base, ...on.flatMap(x => x.lines), ...(next ? [`${next.cost}: This Class becomes level ${next.n}. Activate only as a sorcery.`] : [])];
  } else if (r.kind === 'leveler') {
    const band = on.at(-1);
    lines = [`${r.cost}: Put a level counter on this creature. Activate only as a sorcery.`, ...r.base, ...(band?.lines || [])];
    if (band?.power) { out.power = band.power; out.toughness = band.toughness; }
  } else lines = [...r.base, ...on.flatMap(x => x.lines)];
  out.text = lines.join('\n');
  if (c?.anim || isCharged(r, c)) out.type = asCreature(f.type || '');
  return out;
}
const isCharged = (r, c) => r?.kind === 'station' && r.creature != null && (c?.marks || 0) >= r.creature;
/** Whether a Station card has the counters to be a creature; undefined for any other card. `f`: its printed face. */
export const charged = (f, c) => { const r = readLevels(f); return r?.kind === 'station' && r.creature != null ? isCharged(r, c) : undefined; };

/** What the table shows: { kind, now, next (the number its next abilities come at, or null), max }, or null. */
export function levelOf(f, c) {
  const r = readLevels(f);
  if (!r) return null;
  const now = levelNow(r, c), ns = r.steps.map(x => x.n);
  if (r.creature) ns.push(r.creature);
  return { kind: r.kind, now, next: ns.filter(n => n > now).sort((a, b) => a - b)[0] ?? null, max: Math.max(0, ...ns) };
}
/** What something on the stack must remember of its card, so that its text is still the one of then. */
export const levelMark = (f, c) => (readLevels(f) ? { ...(c.level > 1 && { level: c.level }), ...(c.marks > 0 && { marks: Math.min(c.marks, 9999) }) } : {});

/** A Vehicle's crew number, or null. */
export const crewOf = f => { const m = /\bVehicle\b/.test(f?.type || '') && (f.text || '').match(/^Crew (\d+)\b/m); return m ? +m[1] : null; };
/** Who could crew for `n`, from `list` ([{ id, name, p }], untapped): each creature that can alone, the weakest first (one of each kind), then the
 * smaller ones together when that is needed or saves a bigger one. [{ ids, names, p }] */
export function crews(list, n) {
  const seen = new Set(), by = [...list].filter(x => x.p > 0 || !n).sort((a, b) => a.p - b.p), out = [];
  for (const x of by) {
    const k = `${x.name}|${x.p}`;
    if (x.p >= n && !seen.has(k)) { seen.add(k); out.push({ ids: [x.id], names: [x.name], p: x.p }); }
  }
  let sum = 0, team = [];
  for (const x of by.filter(y => y.p < n).reverse()) if (sum < n) { team.push(x); sum += x.p; }
  for (const x of [...team].reverse()) if (sum - x.p >= n) { team = team.filter(y => y !== x); sum -= x.p; }
  if (sum >= n && team.length) out.push({ ids: team.map(x => x.id), names: team.map(x => x.name), p: sum });
  return out;
}
