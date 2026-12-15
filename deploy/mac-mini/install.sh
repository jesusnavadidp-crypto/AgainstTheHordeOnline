#!/bin/bash
# Installs Horde Table as a LaunchAgent on this Mac (no sudo). Safe to run again: it rewrites the
# plist and reloads the job. `install.sh --render-only DIR` only writes the plist into DIR (to check it).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
LABEL="local.horde-table"
DATA="$HOME/Library/Application Support/HordeTable"
LOGS="$HOME/Library/Logs"
AGENTS="$HOME/Library/LaunchAgents"

RENDER_ONLY=""
if [ "${1:-}" = "--render-only" ]; then RENDER_ONLY="${2:?usage: install.sh --render-only DIR}"; fi

NODE="$(command -v node || true)"
[ -n "$NODE" ] || { echo "Node isn't installed (or not on PATH). Install Node 20 or newer first." >&2; exit 1; }
NODE="$(cd "$(dirname "$NODE")" && pwd -P)/$(basename "$NODE")"   # absolute: launchd has no PATH to search
"$NODE" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' || { echo "Node 20 or newer is needed ($("$NODE" -v) found)." >&2; exit 1; }

# Fills the template; values go in through the environment and are XML-escaped, so spaces and & < > are safe.
render() {
  local ice=""
  if [ -f "$DATA/ice-servers.json" ]; then ice="$(cat "$DATA/ice-servers.json")"; fi   # kept outside the plist, so a re-install keeps it
  ICE="$ice" NODE="$NODE" REPO="$REPO" DATA="$DATA" LOGS="$LOGS" "$NODE" -e '
    const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    let t = require("fs").readFileSync(process.argv[1], "utf8");
    for (const k of ["NODE", "REPO", "DATA", "LOGS", "ICE"]) t = t.split("@" + k + "@").join(esc(process.env[k]));
    process.stdout.write(t);
  ' "$HERE/$LABEL.plist.template"
}

if [ -n "$RENDER_ONLY" ]; then
  mkdir -p "$RENDER_ONLY"
  render > "$RENDER_ONLY/$LABEL.plist"
  echo "Wrote $RENDER_ONLY/$LABEL.plist"
  exit 0
fi

# The server's one dependency (ws), installed once.
[ -d "$REPO/server/node_modules/ws" ] || (cd "$REPO" && npm run build)

mkdir -p "$DATA/card-images" "$LOGS" "$AGENTS"
PLIST="$AGENTS/$LABEL.plist"
render > "$PLIST.new"
chmod 600 "$PLIST.new"   # it can hold relay credentials
plutil -lint "$PLIST.new" >/dev/null
mv "$PLIST.new" "$PLIST"

DOMAIN="gui/$(id -u)"
# Reload cleanly if it's already loaded.
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl bootstrap "$DOMAIN" "$PLIST"

echo "Installed. Horde Table runs at http://127.0.0.1:8787 (this Mac only)."
echo "  data: $DATA"
echo "  logs: $LOGS/horde-table.log and horde-table.err.log"
echo "Check:  curl -i http://127.0.0.1:8787/healthz   (expect 204)"
