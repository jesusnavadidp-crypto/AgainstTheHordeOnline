# Hosting on a home Mac (Tailscale Funnel)

An alternative to Render: run the server on an always-on Mac and publish it with Tailscale Funnel. Render keeps working untouched; nothing here changes it. The files are in `deploy/mac-mini/`.

## What you get, and the limits

- **Funnel** puts the game on the public internet at `https://<device>.<tailnet>.ts.net`. Friends need no Tailscale. (**Serve** is the same but tailnet-only: only people on your tailnet can open it.) Funnel is the one to use for friends.
- The address is fixed by Tailscale: no custom domain. Public ports are only 443, 8443 and 10000.
- Tailscale applies bandwidth limits to Funnel that you can't configure.
- Funnel has no UDP. Voice chat (WebRTC) goes directly between players, not through Funnel, so it works when each pair can connect. If a pair can't, either both join your tailnet, or add a TURN server: save its settings as a JSON list in `~/Library/Application Support/HordeTable/ice-servers.json` (the list replaces the built-in one, so include a STUN server too), then run `install.sh` again. Everyone in a room receives these settings, so use credentials meant for that.
- Needs MagicDNS, HTTPS certificates and the `funnel` node attribute (all in the Tailscale admin console; Funnel's first use offers to switch them on).
- On macOS install the **Standalone** Tailscale app from tailscale.com. The Mac App Store version doesn't support Funnel.

## Set up

1. Install Node 20+ and git. Clone the repo to a folder that stays put and stay on `main`.
2. `deploy/mac-mini/install.sh`. It installs the server's dependency if needed, creates `~/Library/Application Support/HordeTable` (rooms and the card image cache) and writes logs to `~/Library/Logs/horde-table*.log`. It then loads a LaunchAgent that listens on `127.0.0.1:8787` only. It needs no sudo. Run it again any time (it reloads cleanly). The Node path is written into the plist, so run it again if you move Node (a version manager's path changes with each version).
3. Check: `curl -i http://127.0.0.1:8787/healthz` answers 204 and `http://127.0.0.1:8787` opens the game.
4. Install Tailscale, sign in, then publish: `tailscale funnel --bg 8787`. `tailscale funnel status` shows the address; `tailscale funnel reset` turns it off.
5. Card images: the server keeps its own copy (up to `IMAGE_CACHE_MAX_MB`, 5000 by default, set in the plist). Pressing **Download all card images** on the start page, from any browser, fills it. Browsers still fall back to Scryfall if the Mac is slow or the cache is off.

## Keep it running

- **Prevent sleep:** System Settings > Energy (Battery on a laptop) > turn on "Prevent automatic sleeping when the display is off" (or `sudo pmset -a sleep 0` once, by you). Wi-Fi and Tailscale must stay up.
- **After a power failure:** System Settings > Energy > "Start up automatically after a power failure".
- **A LaunchAgent runs only while its user is logged in.** After a reboot, nothing starts until someone logs in. For a Mac that must come back alone, turn on automatic login (System Settings > Users & Groups). The trade-off: automatic login needs FileVault off, so the disk isn't encrypted and anyone with the Mac can use that account. Otherwise log in once after each reboot.
- **Updates are no longer automatic.** Render redeploys on every push to `main`; here you run `deploy/mac-mini/update.sh` after a merge. It refuses when the folder has local changes or isn't on `main`, pulls with `--ff-only`, rebuilds, restarts, and waits for `/healthz`, saying clearly if it doesn't come back. Open tabs on the old build are told to reload, as on Render. Rooms are saved and survive the restart.

## Moving from Render

The new address is a different site to each browser: **saved decks, saved games, names and settings stay at the old address**, and rooms on Render don't move. Before the switch, open the old site and copy your deck links or lists (and anything else you want to keep). Each friend does the same.

Test checklist before telling anyone:

1. `https://<device>.<tailnet>.ts.net` opens from a phone on mobile data (not your Wi-Fi, not on your tailnet).
2. Create a room, join it from a second device, play a few actions, refresh: the room stays.
3. Press **Download all card images**; check `~/Library/Application Support/HordeTable/card-images` fills up, and cards still show in a fresh browser.
4. Restart: `launchctl kickstart -k gui/$(id -u)/local.horde-table`. The room is still there.
5. Voice chat between two friends' devices, if you use it (see the limits above).
6. Run `update.sh` once.

Keep Render running as a fallback for a while, and let friends know both addresses. Rooms are separate on each.

## Roll back

Share the Render address again; nothing there changed. To stop the Mac: `tailscale funnel reset`, then `launchctl bootout gui/$(id -u)/local.horde-table` (and delete `~/Library/LaunchAgents/local.horde-table.plist` to not start it at login).

## Logs and data

`~/Library/Logs/horde-table.log` and `horde-table.err.log`; data in `~/Library/Application Support/HordeTable` (`rooms.json`, `card-images/`, safe to delete the images).
