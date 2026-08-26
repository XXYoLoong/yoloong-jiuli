#!/usr/bin/env bash
set -uo pipefail

DISPLAY_ID=":90"
CONVERSATION_ID=""
TO_USER=""
TO_NAME=""
CONVERSATION_TYPE="private"
TEXT=""
PROFILE="${PWX_PROFILE:-}"
ACCOUNT_ID="${PWX_ACCOUNT_ID:-}"

while [ $# -gt 0 ]; do
  case "$1" in
    --display) DISPLAY_ID="$2"; shift 2 ;;
    --conversation-id) CONVERSATION_ID="$2"; shift 2 ;;
    --to-user) TO_USER="$2"; shift 2 ;;
    --to-name) TO_NAME="$2"; shift 2 ;;
    --conversation-type) CONVERSATION_TYPE="$2"; shift 2 ;;
    --text) TEXT="$2"; shift 2 ;;
    --profile) PROFILE="$2"; shift 2 ;;
    --account-id) ACCOUNT_ID="$2"; shift 2 ;;
    *) shift ;;
  esac
done

export DISPLAY="$DISPLAY_ID"
export HOME="${WECHAT_HOME:-/var/lib/miaomiao-core}"
TARGET="${TO_USER:-$CONVERSATION_ID}"
if [ -z "$TARGET" ] || [ -z "$TEXT" ]; then
  echo "missing target or text" >&2
  exit 1
fi

if [ -n "$PROFILE" ] && [ -f "$PROFILE/session.env" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$PROFILE/session.env"
  set +a
  export DISPLAY="$DISPLAY_ID"
fi

# V2 keeps the accessibility and D-Bus session under systemd's private
# RuntimeDirectory, not inside the persistent WeChat profile. Load it before
# invoking AT-SPI so UI automation targets the live desktop session.
RUNTIME_SESSION=""
if [ -n "$ACCOUNT_ID" ] && [ -f "/run/personal-wechat-${ACCOUNT_ID}/session.env" ]; then
  RUNTIME_SESSION="/run/personal-wechat-${ACCOUNT_ID}/session.env"
else
  for candidate in /run/personal-wechat-*/session.env; do
    [ -f "$candidate" ] || continue
    if grep -Fxq "DISPLAY=${DISPLAY_ID}" "$candidate"; then
      RUNTIME_SESSION="$candidate"
      break
    fi
  done
fi
if [ -n "$RUNTIME_SESSION" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$RUNTIME_SESSION"
  set +a
  export DISPLAY="$DISPLAY_ID"
  if [ -n "${PROFILE:-}" ]; then
    export HOME="$PROFILE"
    export XAUTHORITY="$PROFILE/.Xauthority"
  fi
fi

command -v xdotool >/dev/null || { echo "xdotool required" >&2; exit 1; }
command -v xclip >/dev/null || { echo "xclip required for verified Unicode input" >&2; exit 1; }
command -v import >/dev/null || { echo "ImageMagick import required for send proof" >&2; exit 1; }
command -v tesseract >/dev/null || { echo "tesseract required for send proof" >&2; exit 1; }
command -v flock >/dev/null || { echo "flock required for serialized UI access" >&2; exit 1; }
if [ -n "$PROFILE" ]; then
  exec 9>"$PROFILE/.jiuli-ui-action.lock"
  flock -w 15 9 || { echo "timed out waiting for WeChat UI action lock" >&2; exit 1; }
fi

# Xpra HTML clients must never be allowed to shrink the automation desktop.
# Repair an already-resized V2 session before using absolute UI coordinates.
if command -v xrandr >/dev/null 2>&1; then
  current_mode="$(xrandr --current 2>/dev/null | awk '/ connected / {print $3; exit}' | cut -d+ -f1)"
  if [ "$current_mode" != "1280x800" ]; then
    xrandr --output screen --mode 1280x800 >/dev/null 2>&1 || true
    sleep 0.25
  fi
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ATSPI_SEND="${SCRIPT_DIR}/wechat-atspi/send_message.py"
VISIBLE_CHAT_SELECT="${SCRIPT_DIR}/wechat-atspi/click_visible_chat.py"
OUTGOING_PROOF="${SCRIPT_DIR}/wechat-atspi/outgoing_bubble_proof.py"
[ -f "$OUTGOING_PROOF" ] || { echo "outgoing bubble proof helper missing" >&2; exit 1; }

SEND_NAME="$TO_NAME"
if [ -z "$SEND_NAME" ] || [ "$SEND_NAME" = "未知联系人" ]; then
  SEND_NAME="$TARGET"
fi

VISUAL_SELECTED=0
REQUIRE_VERIFIED_SELECTION=0
case "$SEND_NAME" in
  ocr_peer|ocr_inbox|unknown|"") ;;
  *) REQUIRE_VERIFIED_SELECTION=1 ;;
esac
if [ -f "$VISIBLE_CHAT_SELECT" ] && [ -n "$SEND_NAME" ]; then
  if python3 "$VISIBLE_CHAT_SELECT" --display "$DISPLAY_ID" --to-name "$SEND_NAME"; then
    VISUAL_SELECTED=1
  fi
fi

if [ "$REQUIRE_VERIFIED_SELECTION" -eq 1 ] && [ "$VISUAL_SELECTED" -ne 1 ]; then
  echo "verified conversation selection failed: $SEND_NAME" >&2
  exit 1
fi

resolve_wechat_window() {
  local wid="" candidate="" area=0 best_area=0
  while IFS= read -r candidate; do
    [ -n "$candidate" ] || continue
    if eval "$(xdotool getwindowgeometry --shell "$candidate" 2>/dev/null || true)"; then
      area=$(( ${WIDTH:-0} * ${HEIGHT:-0} ))
      if [ "$area" -gt "$best_area" ] && [ "${WIDTH:-0}" -ge 600 ] && [ "${HEIGHT:-0}" -ge 500 ]; then
        wid="$candidate"
        best_area="$area"
      fi
    fi
  done < <(xdotool search --onlyvisible --class wechat 2>/dev/null || true)
  if [ -z "$wid" ]; then
    wid="$(xdotool search --class wechat 2>/dev/null | head -1 || true)"
  fi
  printf '%s' "$wid"
}

WECHAT_WID="$(resolve_wechat_window)"
if [ -z "$WECHAT_WID" ]; then
  echo "wechat window not found on $DISPLAY_ID" >&2
  exit 1
fi

W=800
H=600
if eval "$(xdotool getwindowgeometry --shell "$WECHAT_WID" 2>/dev/null || true)"; then
  W="${WIDTH:-800}"
  H="${HEIGHT:-600}"
fi

if [ "$W" -lt 600 ] || [ "$H" -lt 500 ]; then
  echo "sendable WeChat main window is not viewable" >&2
  exit 1
fi

PROOF_ROOT="/tmp"
if [ -n "$PROFILE" ]; then
  PROOF_ROOT="$PROFILE/bridge"
fi
mkdir -p "$PROOF_ROOT"
PROOF_BEFORE="$PROOF_ROOT/send-proof-before-$$.png"
PROOF_AFTER="$PROOF_ROOT/send-proof-after-$$.png"
PROOF_AFTER_RIGHT="$PROOF_ROOT/send-proof-after-$$-right.png"
cleanup_proof() {
  rm -f -- "$PROOF_BEFORE" "$PROOF_AFTER" "$PROOF_AFTER_RIGHT"
}
trap cleanup_proof EXIT
if ! python3 "$OUTGOING_PROOF" \
  --window-id "$WECHAT_WID" \
  --baseline "$PROOF_BEFORE" >/dev/null; then
  echo "failed to capture pre-send proof" >&2
  exit 1
fi

xdotool windowfocus "$WECHAT_WID" 2>/dev/null || true
sleep 0.2

key_in_wechat() {
  WECHAT_WID="$(resolve_wechat_window)"
  [ -n "$WECHAT_WID" ] || return 1
  xdotool key --window "$WECHAT_WID" "$@" 2>/dev/null
}

type_in_wechat() {
  WECHAT_WID="$(resolve_wechat_window)"
  [ -n "$WECHAT_WID" ] || return 1
  xdotool type --window "$WECHAT_WID" --clearmodifiers --delay "${2:-8}" "$1" 2>/dev/null
}

click_input_box() {
  WECHAT_WID="$(resolve_wechat_window)"
  [ -n "$WECHAT_WID" ] || return 1
  if eval "$(xdotool getwindowgeometry --shell "$WECHAT_WID" 2>/dev/null || true)"; then
    W="${WIDTH:-800}"
    H="${HEIGHT:-600}"
  fi
  local x=$((W * 62 / 100))
  local y=$((H - 36))
  xdotool mousemove --window "$WECHAT_WID" --sync "$x" "$y" 2>/dev/null || return 1
  xdotool click --window "$WECHAT_WID" --clearmodifiers 1 2>/dev/null || return 1
  sleep 0.2
}

SEARCH_TEXT="$SEND_NAME"
needs_search=1
if [ "$VISUAL_SELECTED" -eq 1 ]; then
  needs_search=0
fi
case "$SEND_NAME" in
  ocr_peer|ocr_inbox|unknown|"") needs_search=0 ;;
esac
if echo "$TARGET" | grep -q '^wx_[0-9a-f]\{16\}$'; then
  if [ -n "$SEND_NAME" ] && [ "$SEND_NAME" != "未知联系人" ]; then
    needs_search=1
  else
    needs_search=0
  fi
fi

if [ "$needs_search" -eq 1 ] && [ -n "$SEARCH_TEXT" ]; then
  key_in_wechat --clearmodifiers ctrl+f || exit 1
  sleep 0.15
  key_in_wechat --clearmodifiers ctrl+a || true
  sleep 0.05
  type_in_wechat "$SEARCH_TEXT" 12 || exit 1
  sleep 0.55
  if [ "$CONVERSATION_TYPE" = "group" ]; then
    for _ in 1 2 3; do
      key_in_wechat --clearmodifiers Down || exit 1
      sleep 0.08
    done
  fi
  key_in_wechat Return || exit 1
  sleep 0.55
else
  click_input_box || exit 1
fi

click_input_box || exit 1
printf '%s' "$TEXT" | xclip -selection clipboard
key_in_wechat --clearmodifiers ctrl+v || exit 1
sleep 0.2

# Prove the exact payload is in the focused editor before submission.  The
# sentinel prevents a stale clipboard value from making this check pass.
CLIPBOARD_SENTINEL="__JIULI_INPUT_NOT_COPIED_$$__"
printf '%s' "$CLIPBOARD_SENTINEL" | xclip -selection clipboard
key_in_wechat --clearmodifiers ctrl+a || exit 1
key_in_wechat --clearmodifiers ctrl+c || exit 1
sleep 0.15
COPIED_TEXT="$(xclip -selection clipboard -o 2>/dev/null || true)"
if [ "$COPIED_TEXT" != "$TEXT" ]; then
  key_in_wechat --clearmodifiers ctrl+a || true
  key_in_wechat BackSpace || true
  echo "focused editor content verification failed" >&2
  exit 1
fi

# Replace the selected content from the verified Unicode clipboard, then send.
printf '%s' "$TEXT" | xclip -selection clipboard
key_in_wechat --clearmodifiers ctrl+v || exit 1
sleep 0.12
key_in_wechat Return || exit 1
sleep 1

if ! python3 "$OUTGOING_PROOF" \
  --window-id "$WECHAT_WID" \
  --baseline "$PROOF_BEFORE" \
  --after "$PROOF_AFTER" \
  --text "$TEXT" \
  --verify; then
  echo "delivery_unverified" >&2
  exit 75
fi

echo "native_sent_verified xdotool"
exit 0
