# The stack: design for the rework

Not built yet. This is the plan for replacing the To do list's loose order with a real stack. Read `ABILITIES.md` first for the parts that exist. Rule numbers are from Magic's Comprehensive Rules (November 6, 2026).

## The algorithm

1. **Read the card** into abilities, once per text (cached). Only the face that is up; no reminder or flavor text.
2. **Something happens**: one action, which can be several events (`times`).
3. **Replacement effects change the event first** ("instead": Xorn, Chatterfang, "enter tapped"). They are not triggers and never use the stack (614.1). Each applies at most once to an event (614.5).
4. **State-based actions**: 0 toughness dies, and so on, until nothing more happens (704.3).
5. **Find what triggered**: go through the whole board, before and after the event.
6. **Put the triggers on the stack** (603.3b): first those of the side whose turn it is, then the other side's. Each player orders their own.
7. **Resolve the top one**, its steps in order (608.2c). Each step is an event: back to 2 for each, but triggers wait until this one has finished resolving.
8. Repeat from 4 until the stack is empty. Only then can the turn go on.

Last in, first out: what a resolving ability sets off goes on top and resolves before what was already waiting.

## What exists and what is missing

| Part | Today | To do |
| --- | --- | --- |
| Reading cards | `triggers.js`, `effects/read.js` | Nothing new needed |
| Finding triggers | `newTriggers(prev, s, db, a)`: whole board, before against after | Keep |
| Steps in order | `effects/resolve.js` | Keep; its progress should move into the state |
| State-based actions | `settle` in `ui/dispatch.js` | Keep; run before triggers are put on the stack |
| Order of triggers | None: `s.todo` is a list, the player applies any line | A real stack |
| Same trigger several times | Merged in one line (`srcs`) | Separate objects, drawn as one group |
| Replacement effects | To do lines like triggers (`add`, flagged `extra`) | Apply to the event itself |
| The Horde's spells | Their own zone, `zones.stack` | The same stack as the abilities |
| The Survivors' spells | Go to the battlefield, with a line | Go on the stack, then to the graveyard |
| Cascade found by a cascade | Waits for all the first card's cascades | Right by itself once each is an object |
| "When you do" (603.12), "at the beginning of the next end step" (603.7) | Left to the player | Delayed triggers, kept in the state |
| "If" between the event and the effect (603.4) | "Check the card" | Check twice: when it triggers and when it resolves |

## Decisions

- **Go through the whole board at each event; don't keep a queue of active triggers.** A queue must be updated whenever a card enters, leaves, flips, is copied, loses its text or changes sides, and each miss is a bug. The board is always right. "Dies" abilities must look at the board as it was just before (603.10), which comparing before and after gives for free. Texts are parsed once, so it is cheap.
- **Abilities are data, not functions.** "Callbacks" are steps such as `{ do: 'draw', n: 2 }`. They can be saved, sent to a room, undone and tested; a function can't. `STEPS` has the code for each kind.
- **The stack lives in the game state**, changed only by actions, so every player sees the same, undo works, and closing a tab halfway loses nothing.
- **Reading stays in the browser.** The server orders and checks; it has no card texts, and offline play needs the reader in the browser.
- **Assisted, not automatic**, as now: everything can be skipped, changed or done by hand. Text that can't be read for sure still goes on the stack, as "Check the card".

## Shape

```js
s.stack = [                                   // the last one is the top
  { id, kind: 'trigger' | 'spell', ref, name, src, owner,    // src: the card; no owner: the Horde's
    when, i, of, amt,                         // what set it off, as in a to-do item now
    at: 0, vals: {} } ];                      // the step it is at, and numbers already worked out (X)
```

Actions: `STACK_PUSH { items }`, `STACK_STEP { id, at }` (does nothing unless the top is at that step, so two players pressing at once do it once), `STACK_POP { id, countered }`, `STACK_ORDER { ids }` (only among a player's own, just put on). `migrate` must turn an old `s.todo` and `zones.stack` into a stack.

## Open questions for the owner

1. **Passing priority.** Real rules ask every player before each thing resolves (405.5). Suggested: no. One "Resolve" button for the top, and anyone can respond by playing a card first, which then goes on top.
2. **Things with nothing to choose** (gain 1 life, a Treasure). Suggested: an "Auto-resolve" switch, on by default, with a short animation for each.
3. **The order of your own triggers.** Suggested: the table picks one, and you can drag to change it.
4. **Replacement effects** (Xorn). Suggested: applied by themselves, with a log line. They are never optional unless the card says "may".

## Order of work

Each is a change of its own that leaves the game playable.

1. `s.stack`, its actions and `migrate`, with tests. Pure: nothing on screen changes.
2. Triggers go on it in the right order, and the To do tab shows it with the top first.
3. Resolving from the state (`at`, `vals`), one step at a time.
4. The Horde's spells, then the Survivors', on the same stack.
5. Replacement effects applied to the event.
6. Auto-resolve and reordering.
7. Delayed and "when you do" triggers.

## Tests to write first

- Apex Devastator finds Bloodbraid Elf with its first cascade: the Elf's cascade resolves before the other three.
- Ognis, Xorn and three hasty attackers: three triggers, two Treasures each.
- Blood Artist and a board wipe: one trigger for each creature that died, itself included.
- A trigger of each side at once on the Horde's turn: the Survivors' resolves first, since it went on last.
- Soul Warden and three creatures at once, with "whenever you gain life" in play: one gain resolves, then what it set off, then the next gain.
- Undo halfway, a tab closed halfway, and two players pressing Resolve at once.
