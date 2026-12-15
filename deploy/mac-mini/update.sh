#!/bin/bash
# Updates the game from GitHub (main only) and restarts it. Run it after a change is merged.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LABEL="local.horde-table"
PORT="${PORT:-8787}"
cd "$REPO"

[ -z "$(git status --porcelain)" ] || { echo "Local changes in $REPO; commit or discard them first." >&2; exit 1; }
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
[ "$BRANCH" = "main" ] || { echo "On branch '$BRANCH', not main. Run: git switch main" >&2; exit 1; }

git pull --ff-only
npm run build

# kickstart -k stops the running server and starts it again (it saves rooms on SIGTERM).
launchctl kickstart -k "gui/$(id -u)/$LABEL" || { echo "Couldn't restart $LABEL. Is it installed? Run deploy/mac-mini/install.sh" >&2; exit 1; }

for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/healthz"; then echo "Updated to $(git rev-parse --short HEAD) and running."; exit 0; fi
  sleep 1
done
echo "Restarted, but http://127.0.0.1:$PORT/healthz didn't answer within 30 s. See ~/Library/Logs/horde-table.err.log" >&2
exit 1
