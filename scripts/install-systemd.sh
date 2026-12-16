#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/data" "$HOME/.config/systemd/user"
sed "s|__ROOT__|$ROOT|g" "$ROOT/scripts/northstar-daemon.service" \
  > "$HOME/.config/systemd/user/northstar-daemon.service"
systemctl --user daemon-reload
systemctl --user enable --now northstar-daemon.service
echo "Installed systemd user service northstar-daemon.service"
