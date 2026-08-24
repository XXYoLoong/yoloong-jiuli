#!/usr/bin/env bash
set -euo pipefail

# OCR-based inbound observer for native PersonalWeChat.
# Writes JSON lines to $PROFILE/inbox/events.jsonl

DISPLAY=":90"
PROFILE="/var/lib/miaomiao-core/profiles/default"
ACCOUNT_ID=""
INSTANCE_ID=""

while [ $# -gt 0 ]; do
  case "$1" in
    --display) DISPLAY="$2"; shift 2 ;;
    --profile) PROFILE="$2"; shift 2 ;;
    --account-id) ACCOUNT_ID="$2"; shift 2 ;;
    --instance-id) INSTANCE_ID="$2"; shift 2 ;;
    *) shift ;;
  esac
done

export DISPLAY
INBOX_DIR="$PROFILE/inbox"
mkdir -p "$INBOX_DIR"
OUT_FILE="$INBOX_DIR/events.jsonl"
HASH_FILE="$INBOX_DIR/last-frame.sha256"
SHOT_FILE="$INBOX_DIR/frame.png"

if ! command -v import >/dev/null 2>&1 && ! command -v scrot >/dev/null 2>&1; then
  exit 0
fi

WIN_ID=""
if command -v xdotool >/dev/null 2>&1; then
  WIN_ID="$(xdotool search --onlyvisible --name '微信|WeChat|Weixin' 2>/dev/null | head -n1 || true)"
fi

if [ -n "$WIN_ID" ] && command -v import >/dev/null 2>&1; then
  import -window "$WIN_ID" "$SHOT_FILE" 2>/dev/null || true
elif command -v scrot >/dev/null 2>&1; then
  scrot "$SHOT_FILE" 2>/dev/null || true
fi

[ -f "$SHOT_FILE" ] || exit 0

NEW_HASH="$(sha256sum "$SHOT_FILE" | awk '{print $1}')"
OLD_HASH=""
[ -f "$HASH_FILE" ] && OLD_HASH="$(cat "$HASH_FILE")"
echo "$NEW_HASH" > "$HASH_FILE"
[ "$NEW_HASH" = "$OLD_HASH" ] && exit 0

TEXT=""
if command -v tesseract >/dev/null 2>&1; then
  TEXT="$(tesseract "$SHOT_FILE" stdout -l chi_sim+eng 2>/dev/null | tr -d '\r' || true)"
fi

[ -n "$TEXT" ] || exit 0

MSG_ID="pwx_ocr_$(date +%s)_$(echo "$NEW_HASH" | cut -c1-8)"
CONV_ID="${ACCOUNT_ID:-native}_inbox"
SENDER="wechat_peer"
LINE="$(echo "$TEXT" | tail -n 3 | head -n 1 | sed 's/"/\\"/g')"

printf '{"messageId":"%s","conversationType":"private","conversationId":"%s","senderId":"%s","senderName":"微信好友","text":"%s","mentioned":false,"timestamp":%s,"raw":{"source":"ocr","instanceId":"%s"}}\n' \
  "$MSG_ID" "$CONV_ID" "$SENDER" "$LINE" "$(date +%s000)" "$INSTANCE_ID" >> "$OUT_FILE"
