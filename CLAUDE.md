# Horde Table

A browser table for playing Magic: The Gathering "Against the Horde" online with friends. Plain JavaScript modules, no build step and no framework. Card data comes live from Scryfall. The room server is Node + `ws`, hosted on Render's free tier.

## Working rules

- **`main` is live.** Render deploys every push to `main`. Work on a branch, run `npm run check`, and merge only when it passes (the GitHub `check` workflow runs the same thing). Never push to `main` without the owner's OK.
- **Run `npm run check` before every commit.** It runs the linter (`npm run lint`) and all tests (`npm test`). Run `npm install` at the root once for the linter, and `npm run build` for the server's dependency.
- **Every bug fix or rules change gets a test** in `test/`. A test should fail without the fix.
- **The UI should look like a modern digital card game** (MTG Arena, Yu-Gi-Oh Master Duel): clean, simple and animated. Colors and sizes come from the CSS variables at the top of `horde/styles.css`. Don't hard-code new colors.

## What's planned

`docs/BACKLOG.md` lists the playtest changes in waves, with the UX decisions already made (click model, shortcuts, keyword toggles). Follow those decisions, and tick items off as they land.

## How the code fits together

- **`horde/js/game.js`: game state and the reducer.** Every change to a game is a plain, serializable action (`{ t: 'MOVE', ids, to }`). `reduce(state, action)` returns a new state and never mutates its input. The room server runs this same file, so it must stay pure: no DOM, no Node APIs, no randomness, no clock. Anything random (shuffles) is decided by the client and sent inside the action (`order`).
- **`horde/js/rules.js`: card rules that need Scryfall data** (`db`): faces, keywords, haste, power/toughness, entry counters. Also pure, like `cardtext.js` (reads bonuses, keywords and the keywords a card gives from a card's text alone; new kinds of text to understand go here) and `combat.js` (`combatHits` builds the `END_COMBAT` payload).
- **`horde/js/abilities.js`: the list of card abilities** (scry, surveil, cascade, discover, investigate, "reveal until…"), and `library.js`, which finds the cards. Both pure and tested. `docs/ABILITIES.md` explains the layers and how to add an ability: usually one entry in `ABILITIES` and a test.
- **`horde/js/triggers.js` and `effects.js`: triggered abilities and spells.** `triggers.js` reads them from card text and finds which ones an action set off (state before against state after); `effects.js` (its parts are in `effects/`, one job each) reads what they do into steps (`read.js`: `PATTERNS`), counts numbers (`amounts.js`: `COUNTS`), turns a step into ordinary actions (`steps.js`: `STEPS`) and gives the next one to do (`line.js`, `resolve.js`). Both pure and tested. They feed the stack. When text can't be read for sure, leave it to the player ("Check the card"): a wrong step is worse than none.
- **`horde/js/stack.js`: the stack** (`docs/STACK.md`), in the game state: triggers and spells in the rulebook's order, resolved from the top, one `STACK_STEP` at a time. `replace.js` applies replacement effects ("instead create… plus") to an action before it's sent; `respond.js` says which Survivors could respond. All pure and tested.
- **`horde/js/actions.js`: the list of actions and the server's checks on them.** To add an action: handle it in `reduce`, add its line to `RULES` (what it can't do without), add any new field to `FIELDS`, and test it. `test/actions.test.js` fails if `game.js` and `actions.js` disagree. Offline play logs an error for any action a server would reject.
- **`horde/js/view.js`** renders the board as keyed card elements with FLIP animations. **`horde/js/app.js`** is the entry point: it imports the browser UI modules in `horde/js/ui/` (each wires up its own listeners on load) and boots the setup screen.
- **`horde/js/ui/`: the browser UI, one module per area.** Shared mutable state (`store.state`, `store.busy`, `store.online`, …) lives in `store.js`, since an importer can't reassign an exported `let`. `dom.js` has `$`, `$$`, `wait`. `setup.js` start screen and Horde picker; `dispatch.js` `dispatch`/`undo`; `room.js` online client; `render.js` `renderAll`, results, HUD; `fx.js` strikes, banners, toasts; `turn.js` the Horde's turn, combat, primary button; `cards.js` playing, flipping and attaching cards, their buttons and clicks; `cardmenu.js` a card's menu and its submenus (every option per zone); `pilemenus.js` library and graveyard menus; `abilitymenu.js` the ability lines in the library and card menus; `dig.js` the reveal dialog (its choices: `digrules.js`, pure, tested; it sends one `DIG` action); `stack.js` resolving what is on the stack, by itself or by hand, and passing; `todo.js` the Stack tab: the top one with Resolve and Skip, the others under it (what shows and when it opens: `todorules.js`, pure, tested); `menu.js` the pop-up menu (grouping options into submenus: `menurules.js`, pure, tested); `panels.js` viewer (its search: `viewersearch.js`, pure, tested), log and tokens drawers; `layout.js` view prefs and card sizing; `dock.js` Survivor boards, Survivor attacks; `blocking.js` choosing blockers by clicking creatures, and which ones a click picks (`blockrules.js`, pure, tested); `areas.js` drop areas (named piles on a board: the "+ New area" strip, renaming, the pile tile; state and naming in `game.js`, tested); `mydeck.js` your deck, commanders, mulligans; `zoom.js`, `drag.js` drag anything anywhere (also turns a plain click into the card's main action; what a drop does: `droprules.js`, pure, tested), `select.js` box selection (what is selected: `selrules.js`, pure, tested; drag, click, menu and keys act on `selIds`), `keys.js` (which keys work when: `keyrules.js`, tested); `clickrules.js` (pure, tested) what a left click does per zone and phase; `numedit.js` click-a-number-to-type, used by every +/− stepper. `prep.js` the start page's "Download all card images"; `horde/js/cardrefs.js` (pure, tested) lists every card in every deck; `reveal.js` the big one-at-a-time reveal with Continue (`REVEAL_OK`, anyone in a room can press it); `showcard.js` full-screen card (double click / F); `handhover.js` the big card in your hand (which one: `handrules.js`, pure, tested); `phasebar.js` the turn's phase bar (steps, walking and clicks: `phaserules.js`, pure, tested); `hordelife.js` the big Horde-life counter. `sidepanel.js` the right-edge panel (Stack, Tokens, Abilities, Game log, Shortcuts; add a tab with one `TABS` entry plus a section in index.html). `horde/js/counts.js` (pure, tested) counts reveals. Pure and tested: `horde/js/copies.js` (which cards stack together, and every copy of one for the menu's "All N"), `horde/js/stacks.js` (how far identical cards spread before stacking) and `horde/js/strikes.js` (splitting combat damage into hits). `horde/sw.js` is a service worker that serves Scryfall card images cache-first (only those: the app's own files always come from the server). Modules import each other in cycles, so cross-module names may only be used inside functions, not at load time.
- **`server/server.js`** serves `horde/` and runs the rooms (protocol in `server/PROTOCOL.md`). It writes a build hash into `index.html`. Clients send it on create/join, and a tab with an old build is told to reload. After editing files under `horde/`, restart the server.
- Code shared by browser and server (`game.js`, `rules.js`, `cardtext.js`, `combat.js`, `actions.js`, …: `SHARED` in `eslint.config.js`) is linted without browser or Node globals, so a stray `document` or `process` fails the lint.

## Style

- Match the existing code: compact, plain functions, short comments that say *why*. ESLint's recommended rules apply. There's no formatter, so don't reformat lines you aren't changing.
- Saved games and rooms outlive code changes. A new field on the state or a card needs a fallback for old states, in `migrate` in `game.js` (e.g. `s.seats ||= {}`).
- Text players see is plain English, in sentence case.

## Commands

```bash
npm start            # server on http://localhost:8787 (needs `npm run build` once)
npm run check        # lint + all tests
npm test             # tests only (live deck-import checks skipped; `npm run test:live` runs them)
python3 horde/serve.py   # offline only, no Node: http://localhost:5173
```
