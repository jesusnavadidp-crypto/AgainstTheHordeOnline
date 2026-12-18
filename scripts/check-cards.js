// How the card engine reads the Horde decks' cards: run it before and after a change to the engine and compare (`npm run cards > before.txt`).
// Needs the internet (Scryfall). For each card: its text, then what each ability does. FULL: the table does it all; PART: it does the
// steps shown and says "Check the card"; NONE: left to the players. Card names as arguments check those cards instead.
import { readFileSync } from 'node:fs';
import { DECKS, parseDeck } from '../horde/js/deck.js';
import { deckRefs } from '../horde/js/cardrefs.js';
import { slim } from '../horde/js/scryfall.js';
import { readTriggers } from '../horde/js/triggers.js';
import { readActivated } from '../horde/js/activated.js';
import { boosts, kwGrants, starValues } from '../horde/js/cardtext.js';
import { readEffects, readModes } from '../horde/js/effects.js';

const asked = process.argv.slice(2), want = new Map();
if (asked.length) for (const name of asked) want.set(name, { name });
else for (const d of DECKS) {
  const { refs, unnamed } = deckRefs(parseDeck(readFileSync(new URL(`../horde/${d.file}`, import.meta.url), 'utf8')));
  for (const id of refs) want.set(id, { id });
  for (const { name } of unnamed) want.set(name, { name });
}
const ids = [...want.values()], cards = [];
for (let i = 0; i < ids.length; i += 75) {
  if (i) await new Promise(r => setTimeout(r, 150));
  const res = await fetch('https://api.scryfall.com/cards/collection', { method: 'POST', body: JSON.stringify({ identifiers: ids.slice(i, i + 75) }),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'horde-table-card-check/1.0' } });
  if (!res.ok) throw new Error(`Scryfall error ${res.status}`);
  const { data, not_found: none = [] } = await res.json();
  cards.push(...data.map(slim));
  for (const x of none) console.log('Not found:', x.name || x.id);
}
const tally = { FULL: 0, PART: 0, NONE: 0, 'CHOOSE ONE': 0 }, seen = new Set(), line = x => JSON.stringify(x);
const effect = (what, text, name) => {
  const modes = readModes(text, name), { steps, check } = readEffects(text, name), how = modes ? 'CHOOSE ONE' : !steps.length ? 'NONE' : check ? 'PART' : 'FULL';
  tally[how]++;
  console.log(`  ${how} [${what}] ${line(modes ? modes.modes.map(m => m.steps) : steps)}`);
};
for (const d of cards) for (const f of [d, d.back]) {
  if (!f?.text || seen.has(f.name + f.text)) continue;
  seen.add(f.name + f.text);
  console.log(`\n${f.name} | ${f.type}\n${f.text.replace(/^/gm, '  > ')}`);
  for (const { when, effect: text } of readTriggers(f.text, f.type, f.name)) effect(when, text, f.name);
  for (const a of readActivated(f.text, f.type, f.name)) if (!a.mana) effect(a.cost, a.resolves, f.name);
  for (const [label, x] of [['bonus', boosts(f.text, f.name)], ['keywords', kwGrants(f.text, f.name)], ['power and toughness', [starValues(f.text, f.name)].filter(v => Object.keys(v).length)]]) if (x.length) console.log(`  ${label}: ${line(x)}`);
}
console.log(`\n${seen.size} card texts. ${Object.entries(tally).map(([k, n]) => `${k}: ${n}`).join(', ')}`);
