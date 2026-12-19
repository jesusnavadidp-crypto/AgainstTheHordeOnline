# Backlog

Changes from the first playtest with friends (2026-11-27), grouped into waves. Waves are ordered by dependency and risk: each one builds on the one before. Tick items off as they land, and add decisions as they're made.

## Decisions

- **Click model (Arena-style).** Left click does a card's main action: a battlefield card taps or untaps, a hand card is played, an attacker during combat asks for its blockers, your creature in your combat step attacks (Wave 7). Right click (long press on touch) opens the full menu. Undo fixes misclicks.
  - Choices made (`ui/clickrules.js`, tested): "Block" is the card's Block button (choose which of your creatures blocks); a Horde attacker already blocked opens the menu (Unblock, Kill…) instead. Your commander plays on a left click, like P; a card in a drop area asks how (see Drop areas). The reveal, the stack (its Resolved / Countered buttons stay on the card), pile viewers and the other piles have no single obvious action, so a left click opens the menu or pile as before (graveyard: its menu; exile and Survivor piles: the viewer; your library: its menu). The Horde library opens its menu on a click too (owner, 2026-11-29: a click milling was too easy to hit; M mills one).
  - Shift-click taps or untaps the whole pile (as shift-drag moves it); Ctrl/⌘ click opens the menu like right click. (Since box selection, Shift and Ctrl/⌘ click on a battlefield card select it instead: see Box selection.) A long press (500 ms, held still) now opens the menu instead of the hover preview; double tap shows the card full screen.
- **Drag model (drag anything anywhere).** Every table card, every pile (the Horde's library, graveyard and exile, a Survivor's library, graveyard, exile and command zone) and every card in a pile viewer can be dragged; a press that moves less than 5 px is still a click. What a drop does lives in `ui/droprules.js` (pure, tested) and reuses existing actions, as one undo step:
  - Targets: the Horde's battlefield, hand, library, graveyard and exile; the shown Survivor board's lanes, hand, library, graveyard, exile and command zone; a card on the battlefield (an Aura or Equipment attaches to it, a permanent of the same side moves beside it). Drop areas and each board's "+ New area" strip (see Drop areas). A library pile's lower part puts cards on the bottom. Same-side battlefield drops play the card (P); onto the other side's board, that side takes control (TAKE). The Horde's top cards onto its graveyard are a mill.
  - Owners: cards go to their owner's graveyard or exile (with a note). Hands, libraries and command zones take only their owner's cards, and another player's hand, library and command zone only they can fill (refused, with the reason). A Horde card dropped on your hand goes to a new drop area of yours, where you may play it (the Horde owns it).
  - How many: a pile lifts its top N, N starting at the top bar's number (the Deal/Mill stepper, reset to 1 after use like Deal and Mill); a stack of identical cards starts at 1 (shift: the whole stack). While dragging, the mouse wheel, + / − or a digit change N, shown as ×N on the ghost. Library cards stay face down in the ghost.
  - Feedback: every place it may land has a soft gold outline, the one under the pointer glows gold with a label under the ghost ("Exile", "Gain control", "Bottom of the library"); a refused place turns red with the reason, and dropping there shows it as a toast. Cards fly from where they were dropped. Esc cancels a drag. Touch: moving starts a drag, holding still 500 ms opens the menu (cards and piles don't scroll the page). Box selection hands its ids to the same drag.
- **Box selection.** Press on an empty spot of a battlefield (the Horde's, or the Survivor board the dock shows) and drag: a gold box selects every card it touches there, live, and only there (one battlefield at a time, all its lanes). Shift or Ctrl/⌘ click on a battlefield card adds it or takes it out (on another battlefield it starts a new selection there); Shift + box adds. A selected card then acts for the whole selection, led by that card: a drag carries them all (×N, one drop, one undo), a left click does its main action for all (tap / untap all, as the clicked card goes; a Horde attacker's Block stays single), right click or long press opens a "Selected cards" menu applied to all of them (its one-card items, Transform, Attach, Return to command zone and Create more of this token, are left out), and the hovered card's keys (T, D, E, H, A, +, −) reach all. A click on empty table, Esc, or the cards leaving that battlefield clears it (cards that leave drop out). It lives in this screen only (`store.sel`), never in the game state. Touch: a swipe on the table still scrolls; holding still 500 ms on an empty spot starts the box. Under 5 px it's a click. Since Shift and Ctrl/⌘ click now select, Shift-click no longer taps a whole pile (select it and click, or the menu's "All N"). `ui/selrules.js` (pure, tested), `ui/select.js`.
- **Drop areas (replace "Exiled by you").** A drop area is a named, ordered pile of cards on one board: the Horde's, or a Survivor's; a board has any number. Cards keep their owner (a Horde card in your area is still the Horde's and goes to its graveyard or exile when it leaves) and are controlled by the area's board; any card in an area can be played from it (the players judge what's legal): a click or P opens a small chooser at the card, "Play" (face up), then "Play transformed" for a double-faced card or "Play face down" (a 2/2) for any other; one undo step (a FLIP, then the play), Esc or a click away cancels, P again plays it face up. The card menu lists the same choices (with "Apply to N"). Dragging it onto a battlefield plays it face up (`playChoices` in `ui/clickrules.js`, owner's playtest 2026-11-29), and tokens stay while in one. State: zone `area:<n>` in the board's zones, `s.areas[n] = { name, side }`, ids from `s.nextArea`; actions `AREA` (into area `area`, or a new area on `seat` / the Horde) and `AREA_NAME`; an area that loses its last card is removed by the reducer (`game.js`).
  - Making one: every board shows a slim dashed "+ New area" strip (the Horde's at the right of its hand row, which is always shown, slim with just its label and the strip while it holds no cards or areas; a Survivor's in the Lands / Other permanents row, where "Exiled by you" was). Dropping cards on it (any drag, ×N, a box selection) makes an area with them; on an area, adds to it. Default names: from an exile or a library's top "Exile 1", "Exile 2"… else "Area 1"…, the lowest free number on that board. While dragging the strip widens and glows ("New area"); an area's label is "To <name>". Menus too, for touch: cards, selections and viewer cards get "Move to area ›", and the Horde library "Exile the top N to ›" (N from the menu's amount, which starts at the top bar's number). Both open the same submenu (‹ or Backspace goes back), grouped by board: your board, the Horde's, and offline (hot seat) every other seat's; under each its areas with their card counts, then "New area" (`areaTargets` in `ui/droprules.js`, each line the drop it stands for).
  - Look: up to 3 cards side by side, small, gold-edged, name above; more collapse to a pile tile ("Suspended · 9") that opens the pile viewer (drag out, menus). Phones: areas wrap onto their own line. Click the name to rename it in place (Enter or click away saves, Esc cancels; trimmed, at most 24 characters, empty keeps the old name; logged).
  - Permissions: anyone manages the Horde's areas; only a Survivor puts cards into or renames their own (refused with the reason in drag and drop, and by the room server: `refusal` in actions.js). Taking cards out follows the usual drop rules.
  - Old games: a seat's "Exiled by you" cards become an area named "Exiled by you" (`upgrade` / the reducer); an old client's `TAKE … to: 'stolen'` lands there too.
- **Show a card to the table.** Double click a card to show it full screen with everything else blurred. Any click or Esc closes it. Single-click actions wait for the double-click window (about 250 ms) before acting, so a double click never mills or taps twice. (Playtest 2026-11-28: F goes back to Transform, since double click is enough for full screen.)
- **Stacking.** Identical cards sit side by side up to 5 copies; beyond that they group into even stacks (21 Zombies → 5 stacks of 4–5), still shrinking to fit the screen. Changing a card's counters never moves it: copies that differ only in counters keep their battlefield order (`inPlace` in `copies.js`, tested); tapped ones still group apart.
- **Side panel.** A "<" tab in the middle of the right edge opens a panel on hover (and stays open while used) with tabs: Tokens, Abilities (per side, one Auto / Active / Inactive control per ability), Game log, Shortcuts. It's the place for on-demand tools, and new ones go there.
- **Keyword abilities.** Flying, Reach, Menace, Trample, First strike, Double strike, Deathtouch, Lifelink, Indestructible, Infect, Wither, Vigilance, Haste, Defender (`KW_TOGGLES`). Each side shows the ones that do something for it: all of them (the Horde can block too, since 2026-12-18), but the Horde's Lifelink only with a Horde life total. A card has or lacks an ability by its text (the face that's up; a face-down card has none). Two levels of settings on top, and the last change wins:
  - Per side: side panel → Abilities has, for the Horde (anyone can change it) and for each Survivor (only that player), one Auto / Active / Inactive control per ability. Auto (the default): each card follows its text. Active: every creature on that side has it. Inactive: none has it. It's a standing rule, so creatures entering later are covered. Changing it (back to Auto too) clears the card switches for that ability on that side's battlefield. A rematch starts every side on Auto.
  - Per card: the right-click menu shows each ability as an On/Off switch with where it comes from ("card text", "the Horde's setting" / "<name>'s setting", "set by hand"); a click flips it for that card only, overriding its side. Landing back on what the side and text give unsets it. A card switch lasts while the card stays on the battlefield. The hover preview lists the abilities on with the same notes; no badges on the card.
  - On Auto a card has what its own keyword lines say (`ownKeywords`) and what other cards in play give it (`kwGrants`, `kwsGiven`): lords, Auras and Equipment, "attacking creatures", "with a +1/+1 counter on it", "during your turn". Other conditions ("as long as…"), activated and one-shot text aren't read: use the switches.
  - Combat follows all of them (`keywords` in `combat.js`), first strike step then regular step. Trample: lethal damage to each blocker (1 with deathtouch), the rest to the Survivors, in each step; a trampler killed by first strike deals none. Lifelink gains life by itself, and sets off "whenever you gain life". Flying: the block bar says when a blocker has neither flying nor reach, but doesn't refuse it.
  - Vigilance: attacking doesn't tap. Defender: left out of the Horde's automatic attack, "All attack" and the Survivor's Attack button; a defender switched off (by its side or by hand) joins all of them.
- **Haste and summoning sickness.** Haste is an ability like Vigilance (per side Auto / Active / Inactive, per card On / Off). On Auto it comes from the card's text, the Horde deck's rule (all creatures, or tokens) or another card in play: "Creatures you control have haste", by type, color or token, Equipment and Auras, and "whenever a creature enters, it gains haste" for the ones that enter after it (`kwGrants` in `cardtext.js`, `kwsGiven` in `rules.js`). Conditional, activated and one-shot text isn't read: use the switches.
  - A creature that came in this turn without haste is greyed out under a mist with a slow spiral, and its colour comes back when it can attack. It shows only on its own side's turn (a sick creature can still block), and not on defenders. Sick and ready tokens stack apart (`showsSick`).
- **Turn phases.** A phase bar in the footer shows the turn step by step (red for the Horde: Untap, Reveal, Spells, Main, Combat, End; gold for the Survivors: Untap, Draw, Main 1, Combat, Main 2, End; the three setup turns have the same steps: they're full turns, and Survivors may attack in them, owner's decision). A marker slides through every step it passes, so an automatic stretch is still seen; big jumps (undo, rejoin) go straight there. It's only a view: it never holds up play. Click a step to go to it: on the Survivors' turn any of theirs (End ends the turn), on the Horde's only the next one.
  - The Survivors' step is `s.step` (`main1` | `combat` | `main2`, action `STEP { step, from }`; not an undo step, like attack marks). Untap and draw stay automatic. Marking an attacker moves to Combat, attacking to the Horde's blocks (`blocks`, below) and the damage to Main 2, and going back to Combat (extra combats) is allowed. Leaving Combat unmarks attackers. The main button walks the steps; with no Survivor creature on the table (paper cards) it ends the turn at once. `ui/phaserules.js` (pure, tested), `ui/phasebar.js`.
- **Several blockers, Menace.** An attacker can have several blockers (`blockedBy`, then `blockedAlso`; `BLOCK { by, also }`). One with Menace asks for two; "Just mark it blocked" stays for creatures off the table. Any blocked attacker's menu has "Add a blocker…". The attacker deals lethal damage to its blockers in order. Menace is an ability switch like Vigilance.
- **The Horde blocks.** The Survivors' attack has two moments: the attack (`DECLARE_ATTACK`: they tap, "whenever this attacks" triggers, step `blocks`), then the damage (`SURVIVOR_ATTACK`). In between the players choose blockers for the Horde, as they do their own: click an attacker, then the Horde's creatures. Nobody blocks unless chosen. With no untapped Horde creature and nothing on the stack the damage follows at once. On either side's attack the main button first makes the blocks final (`BLOCKERS`): "blocks" and "becomes blocked" trigger, and the damage waits for them to resolve.
- **Clone.** A battlefield card's menu has "Clone ›": token copies on your board or the Horde's (N of them), or "Become a copy of…" (Clone, Vesuva): the card shows and plays as the other one, keeps its counters, and is itself again when it leaves the battlefield or by "Stop being a copy". Actions `CLONE`, `COPY` (`c.copy` holds what it really is).
- **Power and toughness bonuses.** Added to counters, in `power()` (`rules.js`):
  - Yours: "My creatures ⚔ ± 🛡 ±" in the footer, power and toughness apart, for every creature you control until you change it (`SEAT_MOD`, `seat.mod`). Other players see it when it isn't +0/+0. The Horde keeps its single Horde bonus.
  - From card text: static bonuses apply on their own, "Creatures you control…" (all) and "Other Zombies you control…" (others), by type, color, token or side (`boosts`, `textBonus`). Auras and Equipment give theirs to the creature they're attached to ("gets +2/+0"). "For each … counter on this creature" counts too and follows the counters as they change (Joraga Warcaller): +1/+1 and −1/−1 counters by kind, every other kind as the card's plain counters (◆). "On it" counts each creature's own (Clamavus), and "this creature gets…" its own (Evolving Adaptive). For "of the chosen type" (Door of Destinies) use "Gives a bonus": it keeps the per-counter numbers. Other text with a condition, a duration, X or "for each", isn't read: never guess. Don't add those bonuses by hand too.
  - A card's menu, "Gives a bonus ›", shows what was read and can override it: from its text, all your creatures, your other creatures, or nothing (`BOOST`, until it changes zone).
  - The hover preview says where each bonus comes from.
- **Card menus stay short.** The usual actions are on the first level (turn over, combat, tap, Destroy, Exile, play, full screen), with their keys; the rest are in "Counters ›", "Abilities and bonus ›", "Move to ›" and "Clone ›". A group with one option shows it directly (`ui/menurules.js`, tested). New options go in a group unless they're used every turn.
- **Searching a pile.** The viewer has a search box: every word must be in the card's name, type or text (accents and case don't matter; both faces of a double-faced card). A face-down card is found only by the label it shows. "Search the library" puts the cursor in it, except on touch. Esc clears it, then closes (`ui/viewersearch.js`, tested).
- **Your library's top.** Its menu plays the top card, looks at the top N (only on your screen) and can keep the top card revealed to everyone (`SEAT_TOP`). Nothing shuffles unless you press Shuffle.
- **Revealing cards and library abilities.** A library's menu has "Reveal until ›" (the top N cards, or the first land, creature, instant…) and "Abilities ›" (scry, surveil, cascade, discover, investigate, with a number). A card in play or on the stack offers what its own text says ("Cascade", "Scry 2", "Investigate"). Assisted, not automatic: the table finds the cards, the player decides. How it's built and how to add an ability: `docs/ABILITIES.md`.
  - One dialog for all of them: two groups (found / the rest), a click moves a card to the other one, and each group has its own destination (top, bottom, bottom in random order, hand, play, graveyard, exile). Nothing is shuffled unless "random order" is picked. One undo step (`DIG`).
  - Cascade and discover skip a Horde library's tokens: a token can't be cast. "Reveal until" counts them.
  - In a room only the player who opened it sees the dialog; the others read the result in the log, which never names hidden cards (scry, surveil).
- **The stack (triggers and spells).** Since 2026-12-18 it's a deck in the middle of the table, and nothing resolves by itself unless the switch is on (`docs/STACK.md`, Decisions 2 and 4); what follows describes the tab phones still have. When a card's text reacts to something that just happened (it enters, attacks, dies, an upkeep…), or a spell is cast, it goes on the stack in the rulebook's order, shown in the side panel's Stack tab (J): the top one in full, with Resolve for the part the table understands and numbers you can change, or Skip; the others under it. The Horde's wait for each Survivor who could respond. Your own, put on together, can be dragged into another order. Phones show a badge. The turn goes on when the stack is empty. What isn't certain (a condition, "may") says "Check the card". Each player can turn off the Horde's triggers or their own (Abilities tab). How it works: `docs/STACK.md`; how it reads cards: `docs/ABILITIES.md`. (It replaced the To do tab of waves 7 to 9.)
- **Playing a card puts it in its own lane** (creatures, lands, other), wherever on your board it's dropped; after that, drag it to any lane.
- **Your hand.** The big card is picked from the pointer's position over the cards' resting places (`ui/handrules.js`, tested), not `:hover`, so the next card is always the next one.
- **Card images are stored per browser.** "Download all card images" fills the browser's cache on that computer only. Each player who plays from their own device presses it on theirs.

## Wave 0: foundation (no visible change)

- [x] Split `horde/js/app.js` into modules by area, so several changes can be made in parallel without colliding.
- [x] Bug: combat reads keywords from a card's front face, so a transformed card's back-face keywords (e.g. trample) are ignored. `keywords()` (now in `combat.js`) should use `face()`.

## Wave 1: quick wins

- [x] Bug: many shortcuts don't work even while hovering a card. Find the clash and fix it.
- [x] Number selectors (Horde deck size, life, etc.): let players type a value directly. When a life total changes by a typed amount, show the heal/damage animation.
- [x] Random Horde button on the start page.
- [x] Flip (Transform) button: show it only on hover, and bigger.
- [x] Rematch: restart the current game in the same room with the same Horde and options, reshuffling everything.

## Wave 2: rules

- [x] Horde attackers tap when they attack (unless they have Vigilance), so players can see what's tapped.
- [x] Vigilance and Defender, automatic from card text, with the toggles above.
- [x] Flashback: mark cards the Horde casts from its graveyard so they're easy to tell apart from fresh ones.
- [x] "All attack" button during the Horde's main phase (like "Block all"): every Horde creature that can attack joins combat.

## Wave 3: table mode (readable on a shared screen)

- [x] A bigger Horde library: its size is the Horde's life (plus Horde life if that option is on), so it should be easy to read.
- [x] Revealing cards: show each card very big, one at a time, and wait for players to press Continue before closing the reel.
- [x] Show a card full screen (see Decisions).
- [x] Damage: unblocked attackers hit one by one, and the life total drops step by step.
- [x] Stacks of identical cards: spread out to use the free space first, and stack only when space runs out (or make cards bigger).
- [x] Seen while testing wave 2: at 1024 px wide, the Horde's battlefield row runs off the right edge of the screen (a fourth card was cut in half). Cards should shrink or wrap to fit.

## Wave 3 fixes (owner's playtest of waves 0–3, 2026-11-28)

- [x] Transform: the R shortcut didn't work, the flip button was hard to find, and double-faced cards in hand couldn't be flipped or played flipped. Transform goes back to F (keep R as a second key), the button must be visible on hover everywhere (hand included), and a hand card can be flipped and played on its other face.
- [x] Shortcuts: work better, but need an extensive check across every zone and state.
- [x] Horde life counter: after moving cards from the graveyard into the library, the number didn't update (it only counted down). Show one number only, the current count: drop the duplicate number behind it and the "of N".
- [x] Reveal count jumped ("2 of 4", then "3 of 5") as tokens appeared. Number only the real cards to reveal, and show tokens as extras that don't change the count.
- [x] Stacking: cap at 5 copies side by side (see Decisions).
- [x] Side panel with Tokens, Abilities, Game log and Shortcuts tabs (see Decisions); the per-side ⚙ chips move into its Abilities tab.

## Wave 3 fixes, round 2 (2026-11-29)

- [x] Any card can be turned face down (F / R, the ⟲ button on hover, or the menu's "Turn face down"), on the battlefield or in a hand: it shows the Magic card back and counts as a nameless 2/2 with no abilities. Double-faced cards still transform. The log says "turned face down" / "turned face up".
- [x] Abilities toggles "did nothing": they worked, but nothing showed on the card, right click didn't open the menu, and a long card menu ran off the bottom of the screen. Cards now show Vigilance / Defender chips (outlined when set by hand), right click opens the card's menu, and long menus fit and scroll.
- [x] M over the Horde library mills one card (it only worked with the library menu open).
- [x] Big reveal: the card is sized from the space left between the caption and Continue, so Continue never runs off the screen (it did on tall windows, e.g. 1080 px).
- [x] Removed the gold progress bar under the Horde library.

## Wave 3 fixes, round 3 (2026-11-29)

- [x] Flip: removed the ⟲ button from cards; turning a card over stays on F / R and the menu. Hovering a face-down card (not double-faced) shows its real front, and so does full screen (with a "Face down: plays as a 2/2" tag); the table still shows the card back. In the hand, a face-down card shows its front while hovered.
- [x] Abilities per card: the right-click menu shows Vigilance and Defender directly as on/off switches (no submenu), still honouring "Apply to N". The Vigilance / Defender chips on cards are gone.
- [x] Abilities per side: one "apply automatically from card text" switch per ability, for the Horde and for each Survivor (`autoKw` becomes `{ vigilance: false }`; old boolean states still read as all on or all off). `AUTO_KW` takes an optional `kw`.
- [x] Milling the Horde library floated a green "-1" like a heal. A loss of Horde cards or Horde life now floats red like damage; cards put back (or undo) still float green.

## Wave 3 fixes, round 4 (2026-11-29)

- [x] Side ability switches now mean "all creatures on this side have it": On gives the ability to every creature of the Horde or of that Survivor, Off adds nothing, and card text always counts (the "apply from card text" setting is gone). A card's own switch still wins. `AUTO_KW`/`autoKw` became `SIDE_KW { seat?, kw, on }` / `allKw: { vigilance: true }`; old `autoKw` values are dropped.
- [x] Face-down cards looked darker than the library's card back: a tapped (or summoning-sick) card's dimming filter applied to the back too. Face-down cards skip those filters now.

## Wave 3 fixes, round 5 (2026-11-29)

- [x] Face-down cards still looked darker than the library's card back: the pacifist ("can't attack", `grayscale`) and blocked (`brightness(.7)`) filters, and the flashback tint, still reached face-down cards. One rule after all card filters now clears every state filter on a face-down card (blocked still shows its blue ring and shield). Measured on screen: untapped, tapped, Horde and Survivor face-down cards match the library pile's colors.
- [x] Tokens open only from the side panel's Tokens tab: the top-bar "Tokens" button, the "Add tokens" chip next to the Horde bonus, the card menu's "Create its tokens…" and the unused Survivor-board tokens action are gone. K still opens the Tokens tab.
- [x] Side panel handle: taller (116px), gold like the primary button with a soft glow that brightens on hover, no animation. It stays inside the board's 20px side padding, so it never covers cards or buttons.

## Wave 3 fixes, round 6 (2026-11-29)

- [x] Bug: "cards that have defender inactive are not auto-joining the attack". A side's Off only meant "nothing extra", so a creature whose text has Defender still stayed home. Each side now sets each ability to Auto / Active / Inactive (`sideKw: { vigilance: true, defender: false }` on the state and each seat; `SIDE_KW { seat?, kw, v: true | false | null }`); Inactive takes the ability away even from card text. Tested: side Inactive or the card's own switch Off joins the automatic Horde attack and "All attack".
- [x] The last change wins: a side change clears that ability's card switches on that side's battlefield; a card switch made afterwards overrides the side for that card.
- [x] Card menu: each ability shows On/Off with its source ("card text", "the Horde's setting", "set by hand"); the hover preview lists the same.
- [x] Side panel Abilities tab: an Auto / Active / Inactive segmented control per ability and side, with a sliding gold pill.
- [x] Old saved states: `allKw` becomes Active, `autoKw` is dropped. A rematch starts every side on Auto. Old builds' `SIDE_KW { on }` is rejected (their tabs are told to reload).

## Wave 3 fixes, round 7 (2026-11-29)

- [x] Defender set to Inactive didn't send walls into the attack: Horde deck files mark them with their own "can't attack" flag, which ignored the switches. That flag now counts as printed Defender.
- [x] Side panel handle thicker (28px, 32px on phones) so it's easy to tap; the board and dock keep room for it on the right.

## Wave 4: interaction model

- [x] The new click model (see Decisions). Right click already opens a card's menu (round 2 fixes).
- [x] Drag anything anywhere, e.g. the top card of the Horde library into your hand or exile, using the number selector to drag several. See Decisions (drag model); `ui/droprules.js`, tested.
- [x] Box selection: drag on empty table to select several cards, then drag them together. See Decisions (box selection); `ui/selrules.js`, tested.
- [x] Drop areas: named piles on any board, made by dropping on "+ New area", renamed by clicking the name, gone when empty; they replace "Exiled by you". See Decisions (drop areas); `game.js` (AREA, AREA_NAME), `ui/areas.js`, tested in `test/areas.test.js`.
- [x] Since wave 3, identical cards spread into sub-stacks, so a menu's "Apply to N" only reaches the clicked sub-stack. Box selection (or an "all copies" option) should let one action hit every copy again. Done as "all copies": a stacked card's menu counts up past its pile, with "This pile" and "All N" chips (every copy on that battlefield, `horde/js/copies.js`, tested).

## Wave 4 leftovers (2026-11-29)

- [x] F (and the menu's Transform) works on the big reveal and in a pile viewer: both redraw the face a card shows when it's turned over, and F finds the card under the mouse there.
- [x] During the Horde's own turn K and L open the side panel (they waited for the turn to end), and the panel and its handle sit above the big reveal, so the log and tokens open over it too. Space/Enter still press Continue. Other board keys still wait for the Horde.
- [x] Top bar fits at 1024 px with every button (checked at 880, 1024, 1280, 1920 and phone width): tighter buttons below 1100 px, and below ~880 px it scrolls sideways as on phones rather than cutting off Mill. The Keys button is gone: Shortcuts is a side panel tab, and ? opens it.
- [x] Creatures that enter with +1/+1 counters get them, and creatures with 0 or less toughness die (`settleBoard` in rules.js; the client that sent the action sends `COUNTER` and the new `SBA` action, in the same undo step). Counted: a fixed number ("enters with three +1/+1 counters"), and "for each [other] <type> you control / <type> card in your graveyard" (Unbreathing Horde). X, kicker and other conditions are left to the players, with a toast. A printed 0/0 without such text (an Army or Germ token) isn't killed as it enters, since another card gives it counters; it dies once counters, a flip or the Horde's −X/−X bring it to 0 later. A "*" toughness is never checked. The Horde never attacks with a 0-toughness creature.

## Wave 4 fixes: drop areas (owner's playtest, 2026-11-29)

- [x] Playing a card from a drop area asks how: Play, Play transformed (double-faced) or Play face down (see Decisions: drop areas).
- [x] Bug: the Horde library's "Exile the top N to a new area of mine" is now "Exile the top N to ›", a submenu by board with each board's areas and "New area"; "Move to area ›" uses the same submenu. Menus support submenus (`sub`, with a back button).
- [x] The Horde's hand row is always shown (slim when it holds no cards or areas), so its "+ New area" strip shows where the Horde's areas go.

## Wave 5: game mechanics (owner's list, 2026-12-13)

- [x] View the top card(s) of a library, play from the top without shuffling, keep the top card revealed.
- [x] Playing from hand puts the card in its correct lane; drag it afterwards.
- [x] Bug: the hand carousel always skipped the next card.
- [x] The commander (and your graveyard and exile tops) shows on hover, and full screen on double click.
- [x] Clone: token copies, and becoming a copy.
- [x] Power / toughness modifier for all my creatures.
- [x] Menace, with several blockers per attacker.
- [x] +1/+1 from card text (all or other creatures).
- [x] Phase bar for the Horde's and the Survivors' turns.
- [x] Code split for growth: `cardtext.js` and `combat.js` out of `rules.js`, `cardmenu.js` and `pilemenus.js` out of `cards.js`, one line per action in `actions.js`.
- [x] Bug: a Horde creature already in play got haste from a card that only gives it to creatures entering later.
- [x] Bug: destroying a creature together with an Aura token on it failed.
- [x] Graveyard menu: exile its top N cards (or all), with the menu's amount.
- [x] Bonuses per counter from card text (Joraga Warcaller, Kangee, Door of Destinies).
- [x] Summoning sickness shown on creatures; Haste from the side's setting and from other cards counts.
- [x] Survivors can attack during the three setup turns.
- [x] Search box in the pile viewer (libraries, graveyards, exile, areas).
- [x] Card menus grouped into submenus.
- [x] Bug: rows of cards overlapped in the pile viewer when there were many.

## Wave 6: card abilities (owner's list, 2026-12-14)

- [x] Reveal until: a number of cards, or the first land, creature, sorcery…; choose where the found cards and the rest go.
- [x] Cascade, discover, scry, surveil and investigate, from the library menu and from the card's own menu.
- [x] One list of abilities, so more can be added one by one (`docs/ABILITIES.md`).
- [x] Bug: adding a counter to one of several identical tokens or lands moved it behind the others.
- [x] Triggered abilities and spells: the To do tab reminds of them and applies what it understands (tokens, life, counters, bonuses, mass removal…).
- [x] Bonuses "until end of turn" end by themselves.
- [x] Sacrifice and discard (annihilator), targets, fights, ingest and "that many": the To do line shows the cards that qualify and a player clicks them. Each Survivor chooses a discard on their own screen.
- [ ] Next abilities: "choose one", creature types, returning cards from a graveyard (order in `docs/ABILITIES.md`).

## Wave 7: combat playtest (2026-12-14)

- [x] Several blockers: click an attacker (or Block), then each creature that blocks it, again to take it back; the free ones glow and the footer says who blocks what (`ui/blocking.js`, rules in `blockrules.js`). Replaces the blocker menu.
- [x] A tapped creature can't be picked as a blocker, and the server refuses it too (one already blocking may tap later).
- [x] Attack by clicking the creature in the Survivors' combat step (in other steps a click still taps; T always does).
- [x] Combat's own steps on the phase bar: Attackers, Blockers, Damage (worked out from the game, `combatStep`; nothing new in the state).
- [x] Damage one by one: blocked attackers strike each blocker, with the damage both take, and the Survivors' attackers strike the Horde in turn and come back.
- [x] To do opens as soon as a Horde spell is on the stack, with its text and Resolved / Countered. From 900 to 1280 px, where it covers the board, it waits for the spells and for combat to end; smaller screens keep the badge. (Changed in Wave 8.)
- [x] "Look at the top N": a card put on the bottom leaves the box, and a shuffle closes it.
- [x] Every new game starts with the Horde's Haste on Active, also for the decks whose own rule gives it only to tokens (Eldrazi, Nature). Auto in the Abilities tab goes back to the deck's rule.

## Wave 8: playtest (2026-12-15)

- [x] Damage that takes the Horde's last card ends the game, even with creatures still on its battlefield, and its life shows below zero (`overkill`, `hordeHp`). Milling or revealing its last card still follows the Horde rule: its creatures fight on until they are gone.
- [x] End of turn: a Survivor with more than 7 cards discards down first, in the bar over their hand. The limit follows cards in play ("no maximum hand size", "reduced by one": `handLimits`, `maxHand`). An emblem or a resolved spell can't be seen: "I have no hand limit", or the Abilities tab. In a room the turn waits in its End step; once it does, a player who is done can go on without the others.
- [x] The To do tab opens whenever something triggers: your own cards too, in combat too, from 761 px wide. Not over another tab that is pinned or being used, and not while the Horde reveals (it opens right after). Phones keep the badge: it would cover the table.
- [x] "Those tokens plus that many…" (Chatterfang) and "twice that many of those tokens" (Parallel Lives, Doubling Season) show as a line when tokens are made, with the counts Magic gives when there are several. "Whenever you create a token" too.
- [x] The first turn draws a card too, when the opening hand is kept (`SEAT_KEEP`).
- [x] +N/+N set by hand (your creatures, the Horde's, until end of turn) goes to ±9999 (`MOD_MAX`); it stopped at 99.
- [x] The To do tab reacts to life gained, cards drawn ("your second card each turn" too), permanents sacrificed and +1/+1 counters. Sacrifice is its own menu item and key (S). Not yet: life lost, discards, -1/-1 counters, tapping, becoming a target, abilities outside the battlefield.
- [x] "This creature or another creature dies" (Blood Artist) saw only its own death.

## Wave 9: keyword abilities (2026-12-15)

- [x] Every combat keyword can be switched, per card and per side, and combat follows the switches (before: only Vigilance, Haste, Defender and Menace, and combat read the printed text alone).
- [x] Keywords given by other cards count: Rancor, Shadowspear, Slivers… (before: only Haste).
- [x] Bug: a card that gives others a list ("Creatures you control have flying, first strike, and trample") was read as having part of it itself.
- [x] Bug: a trampler killed by a first striker still dealt its damage past it.
- [x] Lifelink gains life in combat and on attacks on the Horde.
- [x] Auras and Equipment give their printed +N/+N to the creature they're on.
- [x] "Creatures your opponents control enter tapped" (Kinjalli's Sunwing, Authority of the Consuls, Thalia, Kismet…): they enter tapped, haste or not (`entersTapped` in `rules.js`). So do cards that say it of themselves ("This land enters tapped."); with "unless" or "if" it's up to the player.
- [x] A real stack: triggers and spells, the Survivors' too, in the rulebook's order, resolved from the top, one object for each trigger. See `docs/STACK.md`.
- [x] Replacement effects (Xorn, Chatterfang, doublers) change the tokens as they're made, with a log line.
- [x] What needs no choice resolves by itself; a Survivor who could respond is asked first (Pass, Pass this turn).
- [x] "At the beginning of the next end step" (mobilize's tokens) and "when you do" are triggers of their own.
- [x] The effects engine is split into parts (`effects/`), and a line's steps run strictly one after another, waiting for dialogs ("scry 2, then draw two" drew first). X is counted once per sentence.
- [x] Cascade triggers when the card is cast, as many times as printed, also for a card found by a cascade.
- [x] "Gain control of…" (Mob Rule, Act of Treason, Insurrection): taken, untapped and given haste in one step; "until end of turn" gives them back by itself.
- [x] A line that triggered several times (Ognis ×3) counts as that many events for other cards (Xorn ×3), also for life, counters and deaths. "This ability triggers only once each turn" and "you attack with two or more…" are followed.
- [x] Identical cards group sooner: tokens from 3 (one pile), lands from 4 (3 piles). It was 5 piles for both.
- [x] "Choose one —" shows its options on the To do line: click one (or several, as the card allows) and Apply does it. Each trigger is its own line. Roles are made on the chosen creature.
- [x] Xorn, Academy Manufactor, Peregrin Took… ("instead create those tokens plus…", for one kind of token), and "three times that many".
- [x] Bug: "whenever a creature you control with haste attacks" (Ognis) wasn't read. "With" now takes every switchable ability, and counts given and switched-on ones.

## Wave 10: activated abilities and dice (2026-12-18)

- [x] Activated abilities, planeswalkers' included: in the card's menu, on the stack, the table pays what it can (`docs/STACK.md`).
- [x] Dice: a button for d2 to d20 and coins, shown to everyone; cards that roll, with "the result" and result tables.

## Wave 11: the stack on the table (2026-12-18)

- [x] The stack is a deck of cards in the middle of the table, left to right, one card per trigger, a light glow on the next one only. Open it to look through and reorder. Targets are picked on the table, with an arrow.
- [x] Resolve, All (0.7 s each, stops when one needs you), and while it runs Finish now and Stop. Resolving by itself is off by default.
- [x] Finish now is as quick in a room as offline: 100 triggers in about 0.1 s with 120 ms of lag.
- [x] "Target player loses 1 life" doesn't ask when there's one opponent.

## Wave 12: cards that level up (2026-12-19)

- [x] Classes: level 1 as they enter, the next level in the card's menu, "when this Class becomes level N", a badge, and "Set level" by hand.
- [x] "Level up" creatures: size and abilities of their level counters.
- [x] Station (Spacecraft, Planets): tap a creature from the menu; a creature once it has enough counters.
- [x] Crew: Vehicles couldn't attack at all. The menu offers who can be tapped for it. War Balloon and Phoenix Fleet Airship (Fire Nation) become creatures by themselves.
- [ ] The Horde's Vehicles are crewed by the players, from the menu; nothing does it for them.

## Wave 13: cycling (2026-12-19)

- [x] A Cycle button on the enlarged hand card, with what it costs now; also in its menu, and C. Landcycling and the like too.
- [x] "Whenever you cycle…", "cycle or discard", "for the first time each turn", "when you cycle this card". Gavi, Nest Warden: the first one each turn is free, and the second draw makes her token.
- [x] A player who could cycle in response is asked to pass, as for any ability they can pay for.
- [ ] "Cards with cycling in your graveyard" (Zenith Flare, Vile Manifestation) isn't counted.

## Playtest feedback, 2026-12-19

- [x] Bug: Delney, Streetwise Lookout didn't make Homunculus Horde trigger twice. "Triggers an additional time" wasn't read for any card; 31 of the 39 that say it work now.
- [x] Phones: the cards weren't visible while choosing to keep or mulligan. The hand now shows whole, in two rows, with the board and piles hidden until you choose (the same when discarding at the end of turn).
- [x] Small phones: your board was an 18px strip during play. Your piles stand in a column beside it, pile labels sit on the piles, and the bottom bar is two lines.
- [ ] Phones on their side: still too little height for both boards (side by side would fit).
- [x] No "N in hand · N in library" next to a board's name: the piles say it.
- [ ] Not read yet: Echoes of Eternity, Cloud, Midgar Mercenary, Gandalf the White, The Masamune, Panoptic Projektor, Lwaxana Troi, Jabs, Valiant Emberkin.

## Noticed, not yet planned

- Nothing right now.

## Anytime (separate code)

- [x] Start page: "Download all card images" for every Horde (and saved decks), with progress, for game-night prep.

## Playtest feedback, 2026-12-17

- [x] The Horde can block, in a blockers step of its own; "attacks", "blocks" and "becomes blocked" abilities trigger before damage (Elder Gargaroth).
- [x] Dice (d2 to d20, coins), also for cards that roll them; activated abilities in the card menu.
- [x] Counted and "as long as" bonuses (Squirrel Mob, Thunderfoot Baloth; with those counted, Bugenhagen sees the 7 power), "double the power and toughness" (Zopandrel), copies of each token (Second Harvest).
- [x] "Enters tapped unless…" is checked. "Target player" offers every player.
- [x] The deck import closes once the deck is loaded; S shuffles your library (over a battlefield card it still sacrifices); drag to reorder your hand; "Attack" only shows in your combat step.
- [x] Card check (`npm run cards`): every Horde card's text against what the engine reads. Fixed: "nonblue", "then discard…", "those creatures", tokens with keywords, commanders as targets, bonuses for attackers / with a keyword / of the chosen type / during your turn, and about 20 more kinds of trigger, Sagas included.
- [ ] Still not noticed: "becomes the target", "becomes monstrous", "their second spell each turn", "tapped for mana".
- [ ] "You may pay 2 life. If you don't, it enters tapped" and "you may reveal a card": ask the player as the land enters.
