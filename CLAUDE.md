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
- **`horde/js/rules.js`: card rules that need Scryfall data** (`db`): faces, keywords, power/toughness, combat (`combatHits` builds the `END_COMBAT` payload). Also pure.
- **`horde/js/actions.js`: the list of actions and the server's checks on them.** To add an action: handle it in `reduce`, add it to `ACTIONS`, add checks for any new fields in `validAction`, and test it. `test/actions.test.js` fails if `game.js` and `actions.js` disagree. Offline play logs an error for any action a server would reject.
- **`horde/js/view.js`** renders the board as keyed card elements with FLIP animations. **`horde/js/app.js`** handles everything else in the browser: setup screen, the Horde's turn, menus, drag and drop, layout, the online client. `app.js` is too big: when a change touches one area of it, move that area into its own module.
- **`server/server.js`** serves `horde/` and runs the rooms (protocol in `server/PROTOCOL.md`). It writes a build hash into `index.html`. Clients send it on create/join, and a tab with an old build is told to reload. After editing files under `horde/`, restart the server.
- Code shared by browser and server (`game.js`, `rules.js`, `actions.js`, `stamp.js`, `decklist.js`) is linted without browser or Node globals, so a stray `document` or `process` fails the lint.

## Style

- Match the existing code: compact, plain functions, short comments that say *why*. ESLint's recommended rules apply. There's no formatter, so don't reformat lines you aren't changing.
- Saved games and rooms outlive code changes. A new field on the state or a card needs a fallback for old states (e.g. `s.seats ||= {}` at the top of `reduce`).
- Text players see is plain English, in sentence case.

## Commands

```bash
npm start            # server on http://localhost:8787 (needs `npm run build` once)
npm run check        # lint + all tests
npm test             # tests only (live deck-import checks skipped; `npm run test:live` runs them)
python3 horde/serve.py   # offline only, no Node: http://localhost:5173
```
