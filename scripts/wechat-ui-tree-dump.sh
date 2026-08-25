#!/usr/bin/env bash
# Quick diagnostic: dump WeChat AT-SPI UI tree on a running desktop session.
set -uo pipefail

DISPLAY_ID="${1:-:90}"
FOCUS="${2:-all}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DUMP="${SCRIPT_DIR}/wechat-atspi/ui_tree_dump.py"

export DISPLAY="$DISPLAY_ID"
export QT_ACCESSIBILITY=1
export QT_LINUX_ACCESSIBILITY_ALWAYS_ON=1

if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
  eval "$(dbus-launch --sh-syntax)" 2>/dev/null || true
fi

python3 "$DUMP" --display "$DISPLAY_ID" --focus "$FOCUS" --wait 20
