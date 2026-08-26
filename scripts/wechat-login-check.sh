#!/usr/bin/env bash
set -euo pipefail

DISPLAY_ID=":90"
PROFILE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --display) DISPLAY_ID="$2"; shift 2 ;;
    --profile) PROFILE="$2"; shift 2 ;;
    *) shift ;;
  esac
done

export DISPLAY="$DISPLAY_ID"

if ! command -v xdotool >/dev/null 2>&1; then
  echo "login_required"
  exit 0
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SESSION_STATE="$SCRIPT_DIR/wechat-atspi/session_state.py"
if [ -f "$SESSION_STATE" ]; then
  SESSION_ENV=""
  if [ -n "$PROFILE" ] && [ -f "$PROFILE/session.env" ]; then
    SESSION_ENV="$PROFILE/session.env"
  fi
  STATUS="$(python3 "$SESSION_STATE" --display "$DISPLAY_ID" --session-env "$SESSION_ENV" 2>/dev/null || echo not_ready)"
  if [ "$STATUS" = ready ]; then
    echo "logged_in"
  else
    echo "login_required"
  fi
  exit 0
fi

if ! pgrep -af '[w]echat' >/dev/null 2>&1; then
  echo "login_required"
  exit 0
fi

WID="$(xdotool search --class wechat 2>/dev/null | head -1 || true)"
if [ -z "$WID" ]; then
  echo "login_required"
  exit 0
fi

if command -v tesseract >/dev/null 2>&1 && command -v import >/dev/null 2>&1 && [ -n "$PROFILE" ]; then
  mkdir -p "$PROFILE/observer"
  SHOT="$PROFILE/observer/login-check-$$.png"
  import -window "$WID" "$SHOT" 2>/dev/null || true
  if [ -f "$SHOT" ]; then
    OCR="$(tesseract "$SHOT" stdout -l chi_sim+eng 2>/dev/null || true)"
    rm -f "$SHOT"
    if echo "$OCR" | grep -Eqi '扫码登录|Scan to Login|二维码'; then
      echo "login_required"
      exit 0
    fi
  fi
fi

echo "logged_in"
