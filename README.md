# Horde Table (prototype)

An animated, browser-based table for Horde Magic, with the Horde fully automated and online rooms so friends can play together.

## Run it

Online and offline (needs Node, run once: `cd server && npm install`):

```bash
cd server && npm start
```

Then open http://localhost:8787. To play with others, enter your name, choose a Horde and options, press **Create a room**, and share the link from the gold room badge in the top bar (or the code). Friends open the link, type their name, and join.

Offline only, no Node needed:

```bash
python3 horde/serve.py
```

Then open http://localhost:5173.

Card data and images come live from Scryfall and are cached in the browser.

## Put it online (Render, free)

The project root has `render.yaml`, `package.json` (`npm run build` installs the server, `npm start` runs it) and `.gitignore`.

1. Push the project to a GitHub repository (private is fine).
2. On render.com, sign in with GitHub, choose **New → Blueprint**, pick the repository, and deploy. Render reads `render.yaml`.
3. Share the `https://….onrender.com` address. Rooms use secure WebSockets automatically.

Free-tier notes: the server sleeps after 15 minutes with no one playing and takes about a minute to wake. Its disk is temporary, so rooms are lost when it sleeps or redeploys (while anyone has a room open, their browser pings the server every 4 minutes, so a room stays alive through long pauses; close every tab and it can sleep).

## What's in it

- **Decks:** the 7 Horde decks from against-the-horde.com, stored in `horde/decks/` in that site's format (each line includes the Scryfall ID). You can also paste a custom list ("40 Zombie token", "2 Grave Titan").
- **Options:** survivors, shared life, deck size, reveals per turn, token multiplier, safe zone, Horde life, tokens-in-other-zones.
- **Horde turn:** recasts its hand and flashback cards, reveals until a non-token card, then casts. Spells stop for you to resolve, then a main phase pauses so you can add tokens and effects before everything that can attack does (the deck's haste rule is applied).
- **Big reveals:** each card the Horde reveals (and each card it recasts from its hand or graveyard) is shown very large in the middle of the screen, one at a time, with a count ("Reveal 2 of 3"), and the turn waits until someone presses **Continue** (or Space/Enter). In a room everyone sees the same card and anyone can press Continue. Offline, Undo during a reveal takes back the whole Horde turn.
- **Flashback at a glance:** cards the Horde recasts from its graveyard rise out of the graveyard pile, glow spectral blue and carry a **Flashback** ribbon while revealed, on the stack and on their way to exile; cards recast from the Horde's hand get a small **From hand** tag. The log names flashback casts and says where they went.
- **Combat:** you block per creature or per stack, kill attackers, and add a temporary +X/+X Horde bonus. Damage and poison (infect, toxic, poisonous) are calculated for you. Unblocked attackers then strike one after another (a stack of identical tokens hits once, shown ×N), and your life total, or poison counter, ticks down with each hit; the first hits land one by one, the rest speed up, and the whole attack takes a few seconds at most. Everyone in the room sees the same strikes. Attackers tap (yours and the Horde's), so you can see what's tapped. **All attack** sends every untapped Horde creature into the attack at once, for when a card lets them all attack.
- **Vigilance and Defender:** read from the card text (the face that's up; a face-down card has none). Vigilance attackers don't tap; defenders don't join the Horde's attack or "All attack" and can't be marked to attack the Horde. Each side (the Horde, which anyone can change, and each player, who only changes their own) sets each ability in the side panel's **Abilities** tab: **Auto** (each card follows its text), **Active** (every creature on that side has it) or **Inactive** (none has it). Switch one card from its menu (right click). The last change wins: a side change resets card switches for that ability, and a card switch made afterwards overrides the side for that card while it stays on the battlefield. A rematch starts everyone on Auto. Everyone in a room sees the same settings.
- **Haste and summoning sickness:** a creature that just came in is greyed out with a spiral until it can attack. Haste counts from its text, the Horde's rule, a side's setting (Abilities tab) or another card in play, such as "Creatures you control have haste" or Equipment.
- **Show a card to the table:** double click any card (battlefield, hand, stack, the big reveal, a pile viewer) to see it full screen with everything else blurred, both faces for double-faced cards, plus its power/toughness and counters. Any click or Esc closes it. Only on your screen. A single click acts a moment later, so a double click never also taps, plays or mills.
- **Card actions (Arena-style clicks):** a left click does a card's main action: a battlefield card taps or untaps (shift-click: the whole pile), a hand card is played, an attacker lets you choose its blockers (yours for the Horde's attackers, the Horde's for yours). Other cards (the reveal, the stack, pile viewers) open their menu. Right click (Ctrl/⌘ click, or a long press on touch) opens the full menu: counters, abilities, destroy, exile, hand, library top or bottom. Undo fixes a misclick.
- **Drag anything anywhere:** drag any card, pile or pile-viewer card onto a battlefield, lane, hand, pile or card (an Aura or Equipment attaches). Dragging a pile takes its top cards: as many as the top bar's number (next to Deal / Mill), and the mouse wheel, + / − or a digit change the count while dragging (×N on the card). Drop on the lower part of a library for its bottom. Places you can drop on glow gold; red ones say why not (another player's hand, a Horde card into your library…). A Horde card dropped on your hand goes to Exiled by you. Shift-drag moves a whole stack; Esc cancels.
- **All copies:** identical tokens and lands spread into up to 5 piles. A card menu's "Apply to" counts the clicked pile; "This pile" picks it and "All N" reaches every copy on that battlefield.
- **Tokens:** identical tokens spread out over the free space as single cards, and collapse into stacks with counts only as the board fills up (the piles split and gather with an animation). Menu actions apply to N of a stack. The side panel's **Tokens** tab adds the deck's tokens, suggests tokens that cards in play create, and can search any token on Scryfall. It opens by itself in the Horde's main phase when cards in play make tokens.
- **The stack:** triggered abilities and spells go on a stack in the rulebook's order and resolve from the top, with the part the table can read done for you: tokens, life, counters, cascades. The stack is a deck of cards in the middle of the table, the next one in front: **Resolve** does that one, **All** goes through them until one needs you, and while it runs **Finish now** does the rest at once and **Stop** stops. Targets are chosen by clicking the cards on the table. A switch in the Abilities tab makes what needs no choice resolve by itself. Before the Horde's resolve, whoever holds an instant or an ability they can pay for may respond or pass. Open the deck to drag your own triggers into the order you want. Everything can be changed, skipped or undone, and text the table can't read says "Check the card".
- **Levels and Vehicles:** Classes, "Level up" creatures and Station cards have only the abilities (and size) of the level they're at, shown on a badge. Level them, station them or crew a Vehicle from the card's menu. Mana is up to you.
- **Cycling:** hover a card in your hand and press Cycle (or C). The button shows what it costs now: "free" for the first one each turn with Gavi, Nest Warden. What cares about cycling, discarding or your second draw goes on the stack. Landcycling asks you to search your library yourself.
- **Side panel:** a "‹" handle on the middle of the right edge slides out a panel on hover (or a click or tap) with four tabs: **Tokens**, **Abilities**, **Game log** and **Shortcuts** (and the **Stack** on a phone, where there's no room for it on the table). It closes when the mouse leaves, or with Esc; the pin keeps it open (on a wide screen the table then makes room for it). Tokens live only there (K opens that tab); the top-bar Log button, L and ? open it on the other tabs. Card shortcuts keep working while it's open. On a phone it's a bottom sheet.
- **Your own deck:** each Survivor can bring a deck from a Moxfield or Archidekt link, or as a pasted list (Arena, MTGO or any site's text export). You get your own library, hand (hidden from others), battlefield, graveyard, exile and command zone, start with 7 cards, and untap and draw automatically each turn. Pick which of your creatures blocks each attacker; deaths, deathtouch, infect/wither counters, first strike and trample are worked out for you. Mark creatures to attack and their damage mills the Horde. Decks can be saved for next time.
- **Community Hordes:** nine more Horde decks from against-the-horde.com: Ooze Horde (Zayn Harris), The Fire Nation (Fondant), Arachnophobia (Gabriel), Merfolk, Squirrel and Rats - Plague Avatar (PiouPiou), Sleep with the Fishes (Jay), Walls (Hoken) and Now that's a lot of gobbo (Lady Stardust). Each links back to its original page. Image-only custom cards from the originals aren't included.
- **Commander play:** after loading a deck you confirm your commanders (one or more: partners, backgrounds); they start in the command zone and get a death counter next to your board title. Opening hand: Keep or Mulligan (London rule, first mulligan free in commander decks), then pick the cards for the bottom.
- **Card details:** double-faced cards transform (the ⟲ button on the card under the mouse, F or R, or the card menu), in your hand too, and are then played on that face, planeswalkers show loyalty, and any card can carry generic counters (◆, for suspend, time, charge…). Auras and Equipment attach to a permanent from the menu or by dropping them on it.
- **Your board:** piles in a column, creatures in one lane and lands beside other permanents below (drag a card to another lane, or use its menu; your instants and sorceries stay there until you clear them); your hand is centred and a hovered card grows while its neighbours slide aside.
- **Moving cards around:** cards dragged from your hand go to the lane they belong in (like Play it); drop a card on another to reorder the battlefield; drag a permanent onto the other side's board to give or gain control (it goes home when it leaves play). "Exile from the top for me" on the Horde's library puts cards in your **Exiled by you** box, face up, to play later.
- **Saved Hordes:** name a custom Horde list and it stays on the setup screen.
- **Download all card images:** a button on the start page fetches the card data and pictures for every Horde (built-in, community, saved) and your saved decks, with progress and a Cancel button, so a game starts fast on a slow connection and still shows its cards if Scryfall is unreachable. Pictures are kept in the browser's Cache Storage and served by a small service worker (`horde/sw.js`); they're saved in that browser only, so each player presses it on their own device.
- **Random Horde:** the dice at the end of the setup screen's Horde strip jumps to a random Horde (built-in, community or saved).
- **Rematch:** from the result screen or the top bar (next to New game): the same Horde and options, the Horde library rebuilt and reshuffled, life back to the start, and every Survivor's deck reshuffled with commanders in the command zone and a new opening hand. In a room, everyone stays.
- **Online rooms:** everyone sees and controls the same table live, with all animations. The log shows who did what, undo works for the whole room, and refreshing puts you back in your seat. Rooms survive a server restart and expire after 12 hours with nobody connected.
- **Space and size:** solo, the Horde fills the table; with your deck the screen splits 50/50. Cards resize and wrap to fit the window, from 1024×768 up, and nothing runs off the edge. **View** offers small/medium/large cards (smaller cards spread more before stacking, larger ones stack sooner) and zoomed card. Your board spreads identical lands out the same way and stacks them as it fills.
- **Horde life at a glance:** the Horde's library is its life, so the cards left show as a big number on the library pile, readable across the room, with a bar for how much of the starting library is left and Horde life (when that option is on) right under it. The number counts down and the pile flashes when the Horde is milled or takes damage.
- **Quick actions:** Mill X (next to Deal), shuffle X random cards from a graveyard back into the library (click the graveyard), and a switch in the Tokens tab so destroyed tokens go to the graveyard.
- **Keyboard:** Space/Enter main button (or Continue on a reveal), Ctrl/⌘ Z undo, N draw, U untap all, K tokens, L game log, and on the card under the mouse T tap, D destroy, E exile, H hand, P play, A attack, B block, F (or R) transform, +/− counters (loyalty on planeswalkers, ◆ on other cards). Double click a card to show it full screen. Press ? for the list (the side panel's Shortcuts tab).
- **Other:** hover to zoom, graveyard/exile/library viewers, undo (Ctrl+Z), game log, autosave (offline), and Space as the main action.

## Develop

Run `npm install` (linter) and `npm run build` (server dependency) once, then:

```bash
npm run check
```

That runs the linter and every test, and GitHub runs the same check on each push. Work on a branch: Render deploys whatever lands on `main`. Project rules for contributors (and Claude) are in `CLAUDE.md`.

## Code layout

- `horde/js/game.js` is a pure reducer. Every change is a serializable action; the room server runs the same reducer.
- `horde/js/rules.js` holds card rules that need card data: faces, keywords, haste and power/toughness. `cardtext.js` reads bonuses from card text, and `combat.js` works out combat.
- `horde/js/stack.js` is the stack of triggers and spells (`docs/STACK.md`); `triggers.js` and `effects/` read card text into what to do (`docs/ABILITIES.md`).
- `horde/js/strikes.js` plans the Horde's strikes hit by hit (grouping, totals, timing) for the combat animation.
- `horde/js/actions.js` lists every action and the checks the server runs on them.
- `test/` tests the reducer, the combat rules and the action list (`node --test`).
- `horde/js/view.js` holds the keyed card elements and FLIP animations, so every zone change animates.
- `horde/js/ui/hordelife.js` draws the Horde's life on its library pile.
- `horde/js/stacks.js` works out card sizes that fit a space and how far stacks of identical cards spread out (pure, tested).
- `horde/js/app.js` covers setup, the Horde turn sequence, menus, drag & drop, zoom, drawers and the online room client.
- `horde/js/net.js` is the WebSocket link (reconnects and rejoins on its own); `horde/js/stamp.js` tags log entries with who caused them.
- `horde/js/deck.js` parses deck lists and builds the library (deck size, safe zone).
- `horde/js/scryfall.js` fetches and caches card data, and looks up players' decks (exact printings when known).
- `horde/js/decklist.js` parses pasted deck lists; `server/importers.js` imports Moxfield and Archidekt links (MTGGoldfish and TappedOut block automated requests, so paste their text export).
- `server/` is the room server (Node + `ws`): `server.js`, protocol in `PROTOCOL.md`, tests in `test.js`. It writes a build hash into the page, and a tab left open across a deploy is asked to reload.

Unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards.

The Horde deck lists in `horde/decks/` come from against-the-horde.com (decks by Peter Knudson and TenkayCrit; community decks in `horde/decks/community/` by the authors named above and in each file). They belong to their authors and are not covered by this repository's license.
