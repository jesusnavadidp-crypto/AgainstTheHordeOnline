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
- `piles`: 1 to 8, each with 1+ ids. `to`: `library` (with `pos` `top` or `bottom`), `hand`, `battlefield`, `stack`, `graveyard`, `exile`. Only the Horde has a stack: for a seat, `stack` means `battlefield`.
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

## What to support next

Counted over the 538 different cards in the bundled Horde decks (2026-12-14). Cascade, discover, surveil and investigate appear in none of them, so those are for the Survivors' decks.

| What the cards do | Cards | Now |
| --- | --- | --- |
| Create tokens | 121 | By hand, from the Tokens tab |
| "When this enters…" | 57 | By hand |
| "Whenever this attacks…" | 56 | By hand |
| Draw cards | 41 | By hand |
| "When this dies…" | 33 | By hand |
| Destroy | 32 | By hand |
| "At the beginning of…" | 28 | By hand |
| Make players lose life | 19 | By hand |
| Discard | 13 | By hand |
| Annihilator | 8 | By hand |
| Proliferate | 3 | By hand |

Suggested order: reminders for enter, attack and die triggers (they cover the most cards), then token creation from card text, then life loss and discard.
