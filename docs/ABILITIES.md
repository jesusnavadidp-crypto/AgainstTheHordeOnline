# Card abilities

How the table supports card abilities (cascade, scry, "reveal until…"), and how to add one.

The table is **assisted, not automatic**: it finds the right cards and offers the usual choices, and the players decide. It never enforces timing, costs or targets, and everything can be changed before confirming or undone after.

## The layers

Each layer only knows the one before it.

| Layer | File | What it does |
| --- | --- | --- |
| State | `horde/js/game.js`, action `DIG` | Moves cards off the top of a library to where the player chose, in one undo step |
| Library | `horde/js/library.js` (pure) | Finds cards: "from the top, until a land" |
| Abilities | `horde/js/abilities.js` (pure) | The list of abilities: name, how to spot it in card text, its recipe |
| Choices | `horde/js/ui/digrules.js` (pure) | The state of the open dialog: which cards are picked, where each group goes |
| Dialog | `horde/js/ui/dig.js` | Draws it |
| Menus | `horde/js/ui/abilitymenu.js` | Library menu and card menu items, built from the list |

**To add an ability** that looks at or reveals cards, add one entry to `ABILITIES` and a test. The menus and the dialog pick it up. One that does something else needs a new `does` kind, handled in `runAbility` (`abilitymenu.js`).

## Contracts

`seat` is a seat id, or null for the Horde, everywhere below.

### The `DIG` action

```js
{ t: 'DIG', seat: 'local', title: 'Cascade', open: true,
  piles: [{ ids: [12], to: 'battlefield' }, { ids: [9, 10, 11], to: 'library', pos: 'bottom' }] }
```

- `seat` is left out for the Horde's library. `title` is what the log calls it (at most 60 characters). `open`: the cards were revealed, so the log names them all.
- `piles`: 1 to 8, each with 1+ ids. `to`: `library` (with `pos` `top` or `bottom`), `hand`, `battlefield`, `stack`, `graveyard`, `exile`. A spell put on the `stack` waits there to resolve (`STACK.md`), a Survivor's too.
- All the ids together must be exactly the library's top cards (any order, no repeats). If not, the library changed meanwhile and the action does nothing.
- Order: the first id of a `top` pile ends up on top. The first id of a `bottom` pile ends up nearest the top of those put there. Anything random is shuffled by the client first.
- **Tokens**: a Horde's library holds tokens. Put back into the library or into the hand they must survive, so those two don't go through `put()` (which makes a token cease to exist). The other destinations do, as `MILL` does.
- The log never gives away hidden cards: with `open` false, cards going to the library or a Survivor's hand are only counted ("2 cards"); cards going to a public zone are named.
- In a room, only a seat's own player may send it for that seat; anyone may for the Horde (`refusal` in `actions.js`).

### `library.js`

```js
/** When to stop: { by: 'count', n } | { by: 'type', type } (a STOPS key) | { by: 'mv', max } */
export const STOPS = [{ key: 'land', label: 'Land' }, …];
export const libraryOf = (s, seat) => [ids];            // [] when there is none
export function matches(db, c, stop) → boolean;          // always false for 'count'
export function scan(s, db, seat, stop, from = 0) → { ids, hit };
```

- `STOPS`, in menu order: `land`, `nonland`, `creature`, `artifact`, `enchantment`, `planeswalker`, `instant`, `sorcery`, `spell` ("Instant or sorcery"), `permanent`.
- `scan` starts at library index `from` and returns the cards seen, in library order, the match included and last. `hit` is its id, or null when nothing matched (then `ids` is the rest of the library). With `count`: the next `n` cards, `hit` null.
- Types come from the front face (a double-faced card has only its front in a library). With no card data, `c.creature`, `c.spell` and `c.token` are the fallback.
- `mv`: a nonland card with mana value `max` or less. Tokens never match it: a token can't be cast.

### `abilities.js`

```js
export const DESTS = { top, bottom, random, hand, cast, graveyard, exile };   // key → label
export const ABILITIES = [{ key, name, inMenu, does, title(n), menuLabel(n), dig(n, horde) | token, read(text, card) }];
export const abilityByKey = key => …;
export function readAbilities(text, card = {}) → [{ key, n }];
export function untilDig(type, horde) → { title, spec };       // "Reveal until: creature"
export function topDig(n, horde) → { title, spec };            // "Reveal the top 3 cards"
```

- `does`: `'dig'` (opens the dialog; `dig(n, horde)` returns a spec) or `'token'` (`token: { name: 'Clue' }`: creates `n`).
- A **spec** is plain data:

  ```js
  { stop, open, hint, start: 'hit' | 'all' | 'none',
    found: { label, to, options: [dest keys] }, rest: { label, to, options: [dest keys] } }
  ```

  `start`: the cards that begin in the `found` group: the match, all, or none. `hint`: one plain sentence saying what to do. One option: no choice is shown.
- `readAbilities` returns each ability once, in text order. `n` is the number printed, or null when it can't be read ("scry X"). For cascade, `n` is the card's mana value (`card.cmc`). Reminder text (in brackets) and quoted text don't count, and neither do triggers about the ability ("Whenever you scry", "Whenever you investigate") or text that gives it to other cards.

| Key | `n` | Stops at | Open | Start | Found → | Rest → |
| --- | --- | --- | --- | --- | --- | --- |
| `cascade` | its mana value | mv ≤ n − 1 | yes | hit | **cast**, exile, hand, random | **random**, exile, graveyard |
| `discover` | N | mv ≤ n | yes | hit | **cast**, hand | **random**, exile, graveyard |
| `scry` | N | count n | no | all | **top** | **bottom** |
| `surveil` | N | count n | no | all | **top** | **graveyard** |
| `investigate` | times | creates Clues | | | | |
| `look` (text only) | N | count n | no | none | **hand**, cast, top, graveyard, exile | **bottom**, random, graveyard, top, exile |
| `reveal` (text only) | N | count n | yes | none | same as `topDig` | same as `topDig` |
| `until` (text only) | type key | type | yes | hit | same as `untilDig` | same as `untilDig` |

`untilDig` and `topDig`: found → **hand** for a Survivor, **cast** for the Horde, or any other destination; rest → **bottom**, or any other destination except cast. All seven destinations are offered, so nothing is shuffled unless "random" is chosen. `inMenu` is false for the text-only ones: the library menu has its own lines for them.

### `ui/digrules.js`

```js
export function newDig(s, db, seat, title, spec) → d | null;    // null: the library is empty
export function toggleCard(d, id) → d;                          // to the end of the other group
export function nudge(d, id, by) → d;                           // by −1 / +1 within its group
export function setDest(d, group, to) → d;                      // group 'found' | 'rest'; ignored if not an option
export function canMore(s, db, d) → boolean;                    // cards left below, and it stops at a match
export function more(s, db, d) → d;                             // reveal on, to the next match
export const ordered = to => to === 'top' || to === 'bottom';   // the order matters: show the arrows
export function isFresh(s, d) → boolean;                        // d.ids are still the library's top cards
export function digAction(s, db, d, shuffle) → action;          // the DIG action
```

`d = { seat, title, spec, ids, found: [ids], rest: [ids], foundTo, restTo }`, never mutated. `ids` is everything seen, in library order. `more` adds its match to `found` and the others to `rest`; it isn't offered for `mv` (cascade and discover stop at the first) or `count`. In `digAction`, `cast` sends the Horde's instants and sorceries to the stack and everything else to the battlefield; `random` is `bottom` with the ids shuffled; empty groups are left out. When both groups go to the top, the found ones go above.

### `ui/dig.js`

```js
export function openDig(seat, title, spec);    // toasts when the library is empty
export function renderDig();                   // after every state change: closes itself if the library changed
```

### `ui/abilitymenu.js`

```js
export function libraryItems(seat) → [menu items];         // "Reveal until ›" and "Abilities ›"
export function cardAbilityItems(c, zone) → [menu items];  // what c's text offers, for its controller's library
export function runAbility(key, n, seat);
```

## Triggered abilities and spells

When something happens that a card reacts to ("When this creature enters…", "Whenever this attacks…", a spell resolving), the table puts it on the stack, shown in the side panel's **Stack** tab: the card, its text, and **Resolve** for the part it understands. The top one resolves first, by itself if there is nothing to choose. The player can change the numbers, or skip it. What it can't read for sure it only shows, as a reminder. How the stack works: `STACK.md`.

| Layer | File | What it does |
| --- | --- | --- |
| Events | `horde/js/triggers.js` (pure) | Reads triggers from card text; compares the state before and after an action to see which happened |
| Effects | `horde/js/effects.js` (pure) | Reads an effect's text into steps; turns a step into ordinary actions |
| State | `stack.js` (pure), `game.js`: `STACK_*`, `DELAY`, `PUMP`, `CREATE` | The stack, shared by everyone in the room; "until end of turn" bonuses |
| Replacements | `horde/js/replace.js` (pure) | Cards that change what tokens an action makes, before it happens |
| Resolving | `horde/js/ui/stack.js` | The top one's next step, by itself or by hand |
| Panel | `horde/js/ui/todo.js` | The Stack tab |

The player whose action caused it (the one client that settles it, see `settle` in `dispatch.js`) works out the triggers and sends them, so a room gets each once, in the same undo step as the action.

### `triggers.js`

```js
export const WHENS = { spell: 'Resolves', cast: 'Cast', enters: 'Enters', attacks: 'Attacks', dies: 'Dies', damaged: 'Damaged',
  hits: 'Deals damage', upkeep: 'Upkeep', combat: 'Combat', end: 'End step', tokens: 'Tokens',
  gain: 'Life gained', draw: 'Card drawn', sacrifice: 'Sacrificed', counter: 'Counters' };
export function readTriggers(text, type = '', name = '') → [{ when, subj, turn, once, effect, line }];
export function triggerOf(db, item) → that entry for something on the stack, or null;
export function newTriggers(prev, s, db, a) → [item];
```

- An entry: `when` (a `WHENS` key). `subj`: whose event: null for the card itself, else `{ self, other, who, filter }`, a `parseSubject` result (`cardtext.js`) plus `self: true` when the card itself counts too ("this creature or another Zombie"). `turn`: for upkeep, combat and end: `'you'` or `'each'`. `once`: one event however many cards did it ("Whenever you attack", "Whenever one or more…"). `effect`: the text after the comma. `line`: the sentence or sentences as printed, without reminder text, for display.
- "Enters or attacks" is two entries. An instant or sorcery is one entry, `when: 'spell'`, its effect the whole text without its keyword lines (flashback, convoke, devoid, buyback, cycling, storm…).
- Keyword abilities that are triggers become entries with the text they stand for (annihilator, ingest, battle cry, melee, afterlife, persist, undying, cumulative upkeep…), from one table, easy to extend.
- `tokens`: an effect made tokens (`CREATE`, `CLONE`): "whenever you create…". Cards that change how many ("those tokens plus…", "twice that many") are replacement effects: `replaceTokens` in `replace.js` applies them to the action before it is sent (each doubler counts for the ones after it, the "plus" ones for all of them), so all the tokens enter together and set things off once. `why` in the action says which cards did it, for the log, and that it has been done.
- `gain`, `draw`, `sacrifice`, `counter`: what players do (`playerEvent`). `by` says who and when: `who` (`'you'`, `'opp'`, `'all'`), `nth` (`[2]`: "your second card each turn"), `during` (whose turn), `notStep` (not the turn's own draw), `each` (once per counter), `any` (any kind of counter).
  - `gain`: `LIFE` (its `seat` is who gained; without it, every Survivor) and `HORDE_LIFE`. `draw`: cards drawn, the turn's own included, never an opening hand. The reducer counts both per turn (`drew`, `gained`).
  - `sacrifice`: a `MOVE` to the graveyard with `sac: true` (the menu's Sacrifice, S, and effects that say so). Any other move to the graveyard isn't one.
  - `counter`: +1/+1 counters put on, entering with them included. Taking a -1/-1 counter off isn't. "You put" is read as "on one of yours".
  - Life and counters clicked in one at a time are one event: `dispatch.js` waits for the run of clicks to end (`sameRun`, `addToRun` in `todorules.js`).
- Left out: what isn't understood; effects that only add mana or only give haste (the table already does haste); "enters with" counters (`entryCounters` does them).
- An **item** for the stack: `{ ref, name, flipped, when, i, owner, srcs, of, amt, part, cap, next, text }`. One for each time it triggered: three attackers with Ognis are three items. `i`: the entry's index in `readTriggers`. `owner`: the controller's seat, left out for the Horde. `srcs`: the card it triggered on. `of`: the cards that caused it, when not the card itself (the creature that entered). `amt`: the damage dealt, or how many cards did it ("that many"). `part`: see `splitHands`. `cap`: the turn it happened in, for "triggers only once each turn" (the reducer drops the cards in `s.fired`). `next`: it belongs to the turn that just began. `text`: the effect of a trigger another effect made (`STACK.md`).

What counts as each event (a seat's cards: the Survivors; the others: the Horde):

| `when` | Happened when |
| --- | --- |
| `enters` | On a battlefield now, not before (tokens too). Watchers: the cards on a battlefield now. Not a change of control |
| `dies` | A creature on a battlefield before, now in a graveyard, or a token gone by `SBA`, `END_COMBAT`, `MILL`-like moves or a `MOVE`/`DIG` to the graveyard. Watchers: the cards on a battlefield before |
| `attacks` | Horde: attacking now, not before, by `BEGIN_COMBAT` or `ATTACK` in the combat phase (not tokens created attacking). Survivors: the `ids` of `SURVIVOR_ATTACK` |
| `hits` | Combat damage to a player: `combatStrikes(prev)` on `END_COMBAT`; the attackers with power of `SURVIVOR_ATTACK` |
| `damaged` | `END_COMBAT`, before: attackers blocked by creatures with power, and blockers of attackers with power |
| `cast` | Horde: the ids of `CAST_REVEALED`, or a card moved to the stack. Survivors: a nonland card from a hand, command zone or area to the battlefield |
| `spell` | Not an event: a spell is on the stack itself, while its card is in a `zones.stack` |
| `upkeep` | Horde: `turn` went up. Survivors: `sTurn` went up |
| `combat` | Horde: the phase became combat. Survivors: the step became combat |
| `end` | Horde: `END_COMBAT`. Survivors: `END_SURVIVOR_TURN` |

`turn: 'you'` needs the card's own side's turn. A face-down card has no triggers.

### `effects.js` and `effects/`

One job per file. `effects.js` only passes on what the rest of the app uses.

| File | Job | To add something |
| --- | --- | --- |
| `words.js` | Number words, colors, keywords | |
| `amounts.js` | "the greatest power among creatures you control" → a number, now | A line in `COUNTS` |
| `groups.js` | "all creatures with power 4 or greater" → cards; who "you" and "that player" are | |
| `read.js` | Text → steps, "choose one" → options | A line in `PATTERNS` |
| `steps.js` | A step → ordinary actions, or a dialog to open (`ask`) | An entry in `STEPS` |
| `hands.js`, `tokens.js` | Who chooses from a private hand; a token's card data | |
| `conditions.js` | "if you control three or more artifacts": true, false, or it can't tell | A line in `CONDITIONS` |
| `line.js` | What an item on the stack would do now: all its steps, planned | |
| `resolve.js` | Its next step, as one action | |
| `setoff.js` | What an action set off, as a `STACK_PUSH` | |

**Resolving** (`nextStep(item, line)`, `line` from `planLine(s, db, item, choice)`): each step is planned when its turn comes, so it sees what the ones before it did, and goes out as one `STACK_STEP` with all its actions. The item keeps how far it is and what was chosen, so anyone can go on with it after a reload. What a step sets off waits until the item is done. "…, where X is …": the steps of that sentence share one X (`same`), worked out before the first. `repeat` does an ability that many times with the same number. So "cascade X four times, where X is the highest power among creatures you control" is: count once, then four cascades. It knows nothing of the page or the room.

```js
export function readEffects(effect, name = '') → { steps: [step], check };
export function planStep(s, db, item, step, n, picked) → { label, n, edit, guess, actions, missing, pick, ask };   // ask: { key, n, runs }
export function readModes(effect, name) → { min, max, modes: [{ text, steps, check }], check } | null;   // "choose one —"
export function splitHands(s, db, items) → items;      // a line per Survivor who chooses from their own hand
export const stepsOf = (item, steps) → steps;          // the steps that line shows
export function pickToken(s, db, item, step) → ref | null;
```

- `check`: true when part of the text isn't covered by the steps, or depends on something the table doesn't judge (a condition, a choice, a target, "may", "instead"). The panel then says "Check the card".
- Steps: `{ do, … }`, with `n` a number, `{ x: 'words' }` for a count ("the number of Zombies you control"), or null when unknown:
  - `token` `{ n, name, p, t, tapped, attacking }`, `copy` `{ n }` (copies of the card itself)
  - `life` `{ who, n }` (negative: loses; damage to a player counts as losing life), `poison` `{ who, n }`, `draw` `{ who, n }`, `mill` `{ who, n }`
  - `counters` `{ on, n, kind }` (kind `''` for +1/+1 and, negative, −1/−1; `'generic'` for any other)
  - `pump` `{ on, p, t, kw: [] }` until end of turn
  - `destroy`, `exile`, `bounce`, `tap` `{ on }` for groups, and for the card itself ("sacrifice this creature")
  - `damage` `{ on, n }` to a group of creatures: those with that much toughness or less die
  - `control` `{ on, eot, untap, kw }`: gain control (`TAKE`, with `eot`: the reducer gives them back when the turn ends, from `c.back`), then untap them and give them keywords.
  - `pick` `{ on | hand, who, n, upTo, each, then }`: a player chooses `n` cards, and `then` (any step above, or `sacrifice`, `discard`, `fight`) is done to them. Targets have `on` (which cards qualify); sacrifices, discards and "exiles two permanents they control" have `who` (whose cards) too. `each`: every Survivor, not one of them
  - `exiletop` `{ who, n }`: the top of a library
  - `delay` `{ when, turn, text, them }`, `when` `{ text, them }`: a trigger of its own, later or right after (`STACK.md`); `return` `{ on, tapped }`: back to the battlefield
  - `proliferate` `{}`, `ability` `{ key, n, repeat }` (an `abilities.js` key: scry, cascade, reveal the top 4…)
- `who`: `'you'`, `'opp'`, `'each'` or `'that'` ("that player": on an upkeep, combat or end step the one whose turn it is, else the opponent). `on`: `'self'`, `'of'` (the card that caused it), or a group: `{ other, who, filter, not, types }`: a `parseSubject` result; `not`: subtypes left out ("non-Dinosaur", "except for Krakens"); `types`: `'creature'` (default), `'permanent'`, `'nonland'`, `'artifact'`, `'enchantment'`.
- Life is shared: what makes the Survivors lose life is `LIFE`; what makes the Horde lose life is `DAMAGE_HORDE`. "Each" is both sides. The Horde gains life only if it has a life total.
- A `pick` step's plan has `pick: { pool, need, upTo, chosen }`: the cards that qualify, how many are needed (never more than there are), and the valid ones of `picked`. No `actions` until enough are chosen; when every card has to go, all are chosen already. The table doesn't judge hexproof, ward or who may choose.
- Hands are private, so `splitHands` gives each Survivor with cards in hand their own line (`part`: their seat) and leaves the rest of the effect on a line with `part: ''`.
- `planStep`: what the step does now. `n`: the number to use; left out, the printed or counted one times `item.srcs.length`. `edit`: it has a number worth a stepper. `guess`: the number isn't known and starts at 1. `actions`: ordinary actions, in order; empty when there's nothing to do. `label`: plain English for the button line, with the number in it ("Create 3 Eldrazi Spawn", "Survivors lose 4 life"). `missing`: the token's card data isn't loaded: the panel finds it and passes the step again with `ref`.
- `pickToken`: the token among the card's related ones (`db[ref].parts`) that fits by name, power and toughness; the same token already used by the Horde's deck or on the board is preferred, so they stack.

### Actions

The stack's own (`STACK_PUSH`, `STACK_STEP`, `STACK_POP`, `STACK_PASS`, `STACK_ORDER`, `DELAY`) are in `STACK.md`.

- `{ t: 'PUMP', ids, dp, dt, kw }`: +N/+N and keywords until end of turn (`c.eot = { p, t, kw }`), adding up. It ends with the turn (`END_COMBAT`, `END_SURVIVOR_TURN`, `START_HORDE_TURN`) and when the card leaves the battlefield. It counts in power, toughness, combat and the hover preview.
- `CREATE` takes `tapped` and `attacking` (the Horde's tokens, in its combat).
- What still waits is dropped when a turn ends, before that moment's own triggers are added. (The Survivors' end step ones stay: the Horde's turn waits for them.)

### `ui/stack.js` and `ui/todo.js`

```js
export async function resolve(id, byHand = true) → done;   // stack.js: the top one, to its end or to a choice
export async function pass(id, all);                       // let the Horde's resolve (all: for the rest of the turn)
export function autoResolve();                             // after every change: the top one resolves soon, if it can by itself
export function noteTriggers(steps);                       // todo.js: [{ before, after, a }] from settle, sends one STACK_PUSH
export function renderTodo();                              // the tab
export function watchTodo(prev);                           // after each render: opens the tab when the top one needs this player
```

## What to support next

Counted over the 538 different cards in the bundled Horde decks (2026-12-14). Cascade, discover, surveil and investigate appear in none of them, so those are for the Survivors' decks.

Read now: triggers for enter, attack, die, damage, cast, upkeep, combat and end step, and instants and sorceries. Of about 300 such effects, nearly two thirds are read whole; the others say "Check the card" or "This one is up to you".

| What the cards do | Now |
| --- | --- |
| Create tokens, life loss and gain, poison, counters, bonuses until end of turn, proliferate | Resolves by itself |
| Destroy, exile, return or damage a whole group (also "with flying", "with power 4 or greater", "attacking") | Resolves by itself |
| Targets: destroy, exile, return, tap, damage, counters, bonuses, fights | Choose the card, Resolve |
| Sacrifice (annihilator), discard, exile from hand | Choose the cards, Resolve |
| Draw, mill, scry, "reveal the top…", ingest, "that many" from damage | Resolves by itself (scry and the like: a dialog) |
| "At the beginning of the next end step", "when you do" | A trigger of its own, later |
| "Choose a creature type", copies of other cards, returning cards from a graveyard | Reminder |
| "Any target", "divided as you choose" | Damage to a player only, or a reminder |
| Activated abilities ("{2}, {T}: …") | By hand |

Suggested order: "choose a creature type" (a choice on the line), then returning cards from a graveyard, then activated abilities in the card's menu.
