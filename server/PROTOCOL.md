# Horde Table — room protocol (v1)

One Node process serves the web app (static files from `../horde/`) **and** the
WebSocket rooms, on one port (default 8787, `PORT` env overrides). WebSocket path: `/ws`.
One port means a single link works through a tunnel or a host.

The server is authoritative: it holds each room's game state and runs the same
pure reducer the browser uses, `reduce(state, action)` from `../horde/js/game.js`
(plus `status`, if useful). Clients never change state locally; they send actions and
apply what the server broadcasts.

All messages are JSON objects with a `t` field.

## Identity

Each browser keeps a random `clientId` (string, ≤ 64 chars) in localStorage and sends it on
`create` / `join`. The same `clientId` reconnecting takes over its old seat (refresh-safe).
`name` is a display name, trimmed, 1–24 chars (server falls back to "Survivor").

## Client → server

| t | fields | meaning |
|---|---|---|
| `create` | `clientId, name, state, build` | Make a new room whose game state is `state` (the client built it with `initState`). Reply `joined`. |
| `join` | `clientId, name, room, build` | Join an existing room by code (case-insensitive). Reply `joined`, or `error` with `code: 'no-room'`. |
| `act` | `a, checkpoint, nonce` | Apply action `a` via `reduce`. If `checkpoint` is true, first push the current state to the room's undo history (max 100). `nonce` is any client string, echoed back. |
| `undo` | — | Pop the last undo snapshot and make it the state. Broadcast `state` with `reason: 'undo'`. If history is empty, reply `error` with `code: 'no-undo'`. During the Horde's turn (phase `horde`) it's refused with `busy`, except while only its upkeep triggers are on the stack. |
| `reset` | `state` | New game in the same room: replace state, clear undo history. Broadcast `state` with `reason: 'reset'`. |
| `ping` | — | Reply `pong`. |
| `voice` | `sid, muted` | Voice chat: `sid` is a random string (1–64 chars) naming this voice session, or `null` to leave voice. `muted` is a boolean. Runtime only (kept on the socket, never saved, no `seq`/undo). Broadcasts `players`. |
| `signal` | `to, sid, toSid, data` | WebRTC signalling to player `to` (a clientId) in the same room. Relayed only if both sides are in voice and `sid` is the sender's current sid and `toSid` the target's; otherwise dropped silently. `data` is an object of at most 16 KB of JSON. About 300 per 10 s per socket; extra ones are dropped. |

`build` is the hash the server wrote into `index.html` (`<meta name="build">`). If it isn't the server's current build, the reply is `error` with `code: 'outdated'` and the client should reload the page.

`act`/`undo`/`reset` before a successful `create`/`join` → `error` with `code: 'not-in-room'`.
Invalid JSON or unknown `t` → `error` with `code: 'bad-message'` (do not crash, do not disconnect).
An action about another player's things is refused with `code: 'bad-action'` (`refusal` in `actions.js`): their seat, areas, library, or what they have on the stack while they are online. Once they leave, the others may resolve or skip it.
If `reduce` throws, reply `error` with `code: 'bad-action'` to the sender only; state unchanged.

## Server → client

| t | fields | meaning |
|---|---|---|
| `joined` | `room, you: {id, name}, state, seq, players, canUndo, ice` | You are in. `you.id` is your clientId. Replace local state with `state`. `ice` is the ICE server list for voice chat (see Voice chat). |
| `act` | `a, by: {id, name}, seq, nonce, checkpoint, canUndo` | Broadcast to **everyone in the room including the sender** after the server applied it. Clients apply `reduce(local, a)` themselves (deterministic) — the full state is not sent. |
| `state` | `state, seq, reason, by, canUndo` | Full state replacement (undo, reset). |
| `players` | `players: [{id, name, online, voice, muted}]` | Sent to the room whenever someone joins, leaves, or reconnects. Ordered by join time. |
| `error` | `code, msg` | See above. |
| `pong` | — | |

`seq` is a per-room counter, +1 for every `act`, `state` broadcast. Clients can use it to notice gaps;
on a gap a client may simply send `join` again to get a fresh `joined`.

`canUndo` is whether the room's undo history is non-empty.

## Authorship in the log

After applying an `act`, the server walks `state.log` backwards from the end and sets
`by: name` on each entry whose `by` is `undefined`, stopping at the first entry that already
has a `by` key. (The log is capped at 400 entries, so counting lengths does not work.)
On `create` and `reset`, the server sets `by` on every entry of the incoming state that lacks
it, to the sender's name. Clients run the exact same `stampLog(state, name)` after applying a
broadcast `act`, so their copies stay identical. Export it from a tiny shared module
`../horde/js/stamp.js` (`export function stampLog(state, name)`, mutates and returns state)
that both server and client import. The log drawer shows "Name: message".

## Voice chat

Audio is a WebRTC mesh between the players' browsers; the server only relays signalling and
never touches game state for it. `voice` (the player's current voice `sid` or `null`) and `muted`
come from the live socket, so the server forgets them when a socket drops or is replaced: a client
that is still in voice re-sends `voice` with the same `sid` after every `joined`.
`signal` is forwarded as `{ t:'signal', from, sid, toSid, data }`; `from` is set by the server.
`data` is `{ desc }` (an SDP offer or answer) or `{ cand }` (an ICE candidate).
`ice` comes from the `ICE_SERVERS` env var (a JSON array such as `[{"urls":"stun:..."}]`, TURN entries
may carry `username` and `credential`). If it is missing or invalid (logged), the default is
`[{ "urls": "stun:stun.cloudflare.com:3478" }]`. No TURN by default, so some network pairs can't connect.

## Rooms

- Code: 4 uppercase letters + `-` + 2 digits (e.g. `ZOMB-42`), avoiding ambiguous letters (I, O). Unique.
- Kept in memory; also written to `server/rooms.json` (debounced ~1s) and loaded on start, so a restart keeps games.
- A room with nobody online for 12 hours is deleted.
- Players are never removed from the list when they disconnect; they show `online: false`.

## Limits

Max message size 2 MB. Max 8 players online per room (`error` `room-full`).
