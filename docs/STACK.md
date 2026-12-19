# The stack

Triggered abilities and spells wait on one stack and resolve from the top, as in the rulebook. This is how it works and why. Read `ABILITIES.md` first for how cards are read. Rule numbers are from Magic's Comprehensive Rules (November 6, 2026).

## The algorithm

1. **Read the card** into abilities, once per text (cached). Only the face that is up; no reminder or flavor text.
2. **Something happens**: one action. A step of something resolving can be several (`eventsOf`).
3. **Replacement effects change the event first** ("instead": Xorn, Chatterfang). They are not triggers and never use the stack (614.1). Each applies at most once to an event (614.5).
4. **State-based actions**: 0 toughness dies, and so on, until nothing more happens (704.3).
5. **Find what triggered**: go through the whole board, before and after the event, and the delayed triggers waiting for it.
6. **Put the triggers on the stack** (603.3b): first those of the side whose turn it is, then the other side's. Each player orders their own.
7. **Resolve the top one**, its steps in order (608.2c). Each step is an event: back to 2 for each, but triggers wait until this one has finished resolving.
8. Repeat from 4 until the stack is empty. Only then does the turn go on.

In combat, attacking (`BEGIN_COMBAT`, `DECLARE_ATTACK`), the blocks being final (`BLOCKERS`) and the damage (`END_COMBAT`, `SURVIVOR_ATTACK`) are separate events, so what each sets off resolves before the next.

Last in, first out: what a resolving ability sets off goes on top and resolves before what was already waiting.

## Where each part is

| Part | File |
| --- | --- |
| The stack's rules: putting on, order, steps, passing, old states | `horde/js/stack.js` (pure, in the reducer) |
| The actions | `game.js`; their checks in `actions.js` |
| Replacement effects for tokens | `horde/js/replace.js` (pure), applied in `dispatch` before the action is sent |
| What triggered | `horde/js/triggers.js`: `newTriggers`; `effects/setoff.js` makes the `STACK_PUSH` |
| "If …" between the event and the effect (603.4) | `effects/conditions.js`: looked at when it triggers and when it resolves |
| What an item does now | `effects/line.js`: `planLine`; `automatic` says whether it needs nobody |
| The next action | `effects/resolve.js`: `nextStep` |
| Who could respond | `horde/js/respond.js` (pure): `responses`, `mustPass` |
| Resolving on the page, by itself or by hand | `horde/js/ui/stack.js` |
| How long each one stays, and the summary after All | `horde/js/ui/runrules.js` (pure) |
| The deck on the table, its targets and order | `horde/js/ui/deck.js` |
| What the next one does, with its buttons (beside the deck; on phones, the Stack tab) | `horde/js/ui/todo.js`, rules for both in `todorules.js` |

## Decisions

- **Go through the whole board at each event; don't keep a queue of active triggers.** A queue must be updated whenever a card enters, leaves, flips, is copied, loses its text or changes sides, and each miss is a bug. The board is always right. "Dies" abilities must look at the board as it was just before (603.10), which comparing before and after gives for free. Texts are parsed once, so it is cheap.
- **Abilities are data, not functions.** "Callbacks" are steps such as `{ do: 'draw', n: 2 }`. They can be saved, sent to a room, undone and tested; a function can't. `STEPS` has the code for each kind.
- **The stack lives in the game state**, changed only by actions, so every player sees the same, undo works, and closing a tab halfway loses nothing.
- **Reading stays in the browser.** The server orders and checks; it has no card texts, and offline play needs the reader in the browser.
- **Assisted, not automatic**: everything can be skipped, changed or done by hand. Text that can't be read for sure still goes on the stack, as "Check the card".

The owner's answers (2026-12-15):

1. **Passing priority.** Everyone passes, but only those who could do something are asked: a player who holds an instant or a flash card, or has an activated ability, that their untapped mana can pay for. If nobody can, it resolves by itself. Only the Horde's things wait: the Survivors don't respond to each other. A player can pass once, or for the rest of the turn. The check doesn't look at colors, so it may ask for nothing, but never skips someone for their colors.
2. **Resolving many** (changed 2026-12-18). Resolve does the next one, All goes on until one needs a choice. 0.7 seconds each; a long run gets faster, down to half of that, and copies of the same trigger in a row go by quickly. While All runs the buttons are Finish now (the rest at once, only the end result is drawn) and Stop. All is one undo step. After 200 in a row it stops and asks. A switch in the Abilities tab (off by default) does the same without pressing anything.
   "Target player loses 1 life" with only one opponent needs no choice; anything good for its target still asks.
3. **The order of your own triggers.** The table picks one (what happened first resolves first); open the deck and drag, or click a card to put it first.
4. **Where it shows** (2026-12-18). In the middle of the table, as one deck seen from the side, the next one in front and the only one that glows, right of the Survivors' life so that stays in sight. Every trigger is its own card, new ones go in front. Phones have no room for it and keep the Stack tab.
5. **Replacement effects** apply by themselves, with a log line. Only a "may" goes on the stack, for the player to decide. A switch in the Abilities tab turns them off.

## Shape

```js
s.stack = [                                   // the last one is the top
  { id, kind: 'trigger' | 'spell', ref, name, flipped, srcs, owner,   // srcs: the card; no owner: the Horde's
    when, i, of, amt, part,                   // what set it off (ABILITIES.md)
    text,                                     // of a trigger another effect made: in no card
    card,                                     // a spell's card, in a stack zone as long as this is here
    b,                                        // put on together with the others that have this number
    at, run, vals, picks, modes,              // the step it is at (and which time of it); the numbers and cards chosen
    made, on, did,                            // the tokens it made, the cards its last step acted on, whether that did anything
    passed } ];                               // the seats that let it resolve
s.pending = [];                               // set off while the top one resolves: they go on after it
s.delayed = [];                               // "at the beginning of the next end step": { …, text, when, turn }
```

| Action | What it does |
| --- | --- |
| `STACK_PUSH { items, side }` | Triggers that happened, in the order they did. `side`: whose turn it was. `stack.js` puts them in order |
| `STACK_STEP { id, at, run, acts, more, vals, picks, modes }` | Does one step with everything in it (`acts`, ordinary actions), only if the top is at that step: two players pressing at once do it once |
| `STACK_POP { ids, how }` | Resolved (the top only), or `how: 'skipped'` / `'countered'` (any). A spell's card goes on to its graveyard, exile… |
| `STACK_PASS { id, seat, all }` | That player lets the top one resolve. `all`: and the rest of this turn's |
| `STACK_ORDER { ids }` | From the bottom up: only a side's own, put on together and not started |
| `DELAY { items }` | Keeps triggers for a later step |

`settle` runs at the end of every `reduce`: a spell is on the stack exactly while its card is in a `zones.stack`, however it got there. `migrateStack` turns the old `s.todo` into a stack.

In a room, only a seat's player may resolve, skip or order that seat's items. Once they leave, anyone may.

One player's tab resolves what goes by itself: the owner's, or the first player's for the Horde. The others step in after a pause if it doesn't. Sending a step twice is harmless.

Finish now doesn't wait for the server after each step, which could take a minute for a long run: the page works ahead and sends everything (`runAhead` in `dispatch.js`), keeps what the server has confirmed apart (`store.ahead.base`), and switches to it once all has come back (`catchUp` in `room.js`). So the server's order always wins, also when somebody else does something meanwhile.

## Delayed and "when you do" triggers

- "At the beginning of the next end step, …" / "your next upkeep" (603.7): the step `delay` keeps its text in `s.delayed`; `newTriggers` finds it when that step comes, and `STACK_PUSH` takes it off (`from`).
- "When you do, …" (603.12): the step `when` puts a trigger on the stack after this one, so others can respond to it. Not if the step before did nothing.
- "It", "them", "those tokens" in their text become `<them>`: the tokens just made, the cards the step before acted on, or the card that caused it. When that can't be told it becomes `<it>`, and the trigger says "Check the card" when it comes.

## Activated abilities

`activated.js` (pure) reads "cost: effect" lines and a planeswalker's loyalty abilities. The card's menu offers them (`ui/activate.js`).

- The item (`when: 'activated'`, `i`: which of `readActivated`) goes on the stack first, then the table pays: tap, life, counters and loyalty, sacrificing or exiling the card itself. So what the costs set off goes above it (602.2). It's one undo step, and the stack doesn't resolve by itself meanwhile.
- A cost with a choice ("Sacrifice two other creatures", "Discard a card") is the ability's first step as it resolves, so it uses the same card picker as everything else. In the rulebook it comes earlier; here nobody is waiting on that moment.
- Mana, and costs the table can't read, are the player's: a message says what to pay.
- Mana abilities never use the stack: they only pay. A plain "{T}: Add {G}" isn't offered, as tapping the card is the same.
- The switches for triggered abilities don't affect them: a player asked for this one.

## Dice

`ROLL { die, rolls, seat, coin }`: the page rolls, the action carries what came up, and `s.roll` keeps the last one with a number, so each table shows it once. For a card, the `roll` step asks the page for it (`ask` with `die`), and the total stays on the item (`roll`): "the result" in what follows. Result tables ("1—9 | …"), "if you win the flip" (heads wins) and "if the result is 10 or higher" are `table` steps: the row that came up goes on the stack as a trigger of its own.

## Not done

- "When that creature dies this turn", "at end of combat", and other delayed triggers with another event.
- "Enter tapped" is still done just after entering (`settle` in `dispatch.js`), not as part of it.
- Costs a player chooses for are paid as the ability resolves, not before (see Activated abilities); mana isn't tracked.
- The Horde's activated abilities are used by the players, from the card's menu: it never does so by itself.
- Colors and additional costs when checking who could respond.

`test/scenarios.test.js` plays whole situations with real card texts: Apex Devastator into Bloodbraid Elf, Ognis with Xorn, Blood Artist and a board wipe, both sides at once, Soul Warden with "whenever you gain life", undo and reload halfway, two players pressing at once.
