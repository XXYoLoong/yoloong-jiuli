#!/usr/bin/env bash
set -euo pipefail

# Usage: personal-wechat-send.sh --display :90 --conversation-id xxx --to-user yyy --text "hello"
DISPLAY=":90"
CONVERSATION_ID=""
TO_USER=""
TEXT=""

while [ $# -gt 0 ]; do
  case "$1" in
    --display) DISPLAY="$2"; shift 2 ;;
    --conversation-id) CONVERSATION_ID="$2"; shift 2 ;;
    --to-user) TO_USER="$2"; shift 2 ;;
    --text) TEXT="$2"; shift 2 ;;
    *) shift ;;
  esac
done

export DISPLAY
if ! command -v xdotool >/dev/null 2>&1; then
  echo '{"ok":false,"error":"xdotool_missing"}' >&2
  exit 2
fi

WIN_ID="$(xdotool search --onlyvisible --name '微信|WeChat|Weixin' 2>/dev/null | head -n1 || true)"
if [ -z "$WIN_ID" ]; then
  echo '{"ok":false,"error":"wechat_window_not_found"}' >&2
  exit 3
fi

xdotool windowactivate --sync "$WIN_ID"
sleep 0.25
xdotool key --clearmodifiers ctrl+f
sleep 0.15
xdotool type --clearmodifiers --delay 12 -- "$TO_USER"
sleep 0.2
xdotool key Return
sleep 0.35
xdotool type --clearmodifiers --delay 8 -- "$TEXT"
sleep 0.1
xdotool key Return

printf '{"ok":true,"conversationId":"%s","toUserId":"%s"}\n' "$CONVERSATION_ID" "$TO_USER"
