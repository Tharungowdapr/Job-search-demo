#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/data" "$HOME/Library/LaunchAgents"
sed "s|__ROOT__|$ROOT|g" "$ROOT/scripts/com.northstar.daemon.plist" \
  > "$HOME/Library/LaunchAgents/com.northstar.daemon.plist"
launchctl unload "$HOME/Library/LaunchAgents/com.northstar.daemon.plist" 2>/dev/null || true
launchctl load "$HOME/Library/LaunchAgents/com.northstar.daemon.plist"
echo "Installed launchd agent com.northstar.daemon"
