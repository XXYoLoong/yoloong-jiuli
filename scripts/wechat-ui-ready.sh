#!/usr/bin/env bash
set -uo pipefail

DISPLAY_ID="${1:-${DISPLAY:-:90}}"
DISPLAY_SAFE="${DISPLAY_ID//:/}"
HOME_BASE="${WECHAT_HOME:-/var/lib/miaomiao-core}"
SHOT="${2:-${HOME_BASE}/tmp/pwx-ui-ready-${DISPLAY_SAFE}.png}"

export DISPLAY="$DISPLAY_ID"
mkdir -p "$(dirname "$SHOT")"
rm -f "$SHOT" 2>/dev/null || true

has_wechat_window() {
  command -v xdotool >/dev/null 2>&1 || return 1
  xdotool search --class wechat 2>/dev/null | head -1 | grep -q .
}

wechat_pid_on_display() {
  local pid
  for pid in $(pgrep -x wechat 2>/dev/null || pgrep -f '/opt/wechat/wechat' 2>/dev/null || true); do
    if [ -r "/proc/$pid/environ" ] && tr '\0' '\n' < "/proc/$pid/environ" | grep -qx "DISPLAY=$DISPLAY_ID"; then
      echo "$pid"
      return 0
    fi
  done
  return 1
}

if ! wechat_pid_on_display >/dev/null && ! has_wechat_window; then
  echo "not_ready"
  exit 0
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ATSPI_READY="${SCRIPT_DIR}/wechat-atspi/ui_ready.py"
PROFILE_DIR="${PWX_PROFILE:-}"
if [ -f "$ATSPI_READY" ] && [ -n "$PROFILE_DIR" ] && [ -f "$PROFILE_DIR/session.env" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$PROFILE_DIR/session.env"
  set +a
  export DISPLAY="$DISPLAY_ID"
  atspi_status="$(python3 "$ATSPI_READY" --display "$DISPLAY_ID" --profile "$PROFILE_DIR" 2>/dev/null || echo not_ready)"
  case "$atspi_status" in
    ready) echo "ready" ;;
    login_required) echo "login_required" ;;
    *) echo "not_ready" ;;
  esac
  exit 0
fi

if import -window root "$SHOT" 2>/dev/null; then
  size="$(stat -c%s "$SHOT" 2>/dev/null || echo 0)"
  if [ "$size" -gt 5000 ]; then
    echo "ready"
    exit 0
  fi
fi

if has_wechat_window; then
  echo "ready"
else
  echo "not_ready"
fi
