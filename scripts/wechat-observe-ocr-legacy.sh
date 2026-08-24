#!/usr/bin/env bash
# Legacy full-screen OCR observer — fallback only when PERSONAL_WECHAT_OCR_FALLBACK=1
set -uo pipefail

DISPLAY_ID=":90"
PROFILE=""
INSTANCE_ID=""

while [ $# -gt 0 ]; do
  case "$1" in
    --display) DISPLAY_ID="$2"; shift 2 ;;
    --profile) PROFILE="$2"; shift 2 ;;
    --account-id) shift 2 ;;
    --instance-id) INSTANCE_ID="$2"; shift 2 ;;
    *) shift ;;
  esac
done

export DISPLAY="$DISPLAY_ID"
if [ -z "$PROFILE" ]; then
  exit 0
fi

mkdir -p "$PROFILE/inbox" "$PROFILE/observer"
INBOX="$PROFILE/inbox/events.jsonl"
STATE="$PROFILE/observer/last-ocr.txt"
HASH_FILE="$PROFILE/observer/last-hash.txt"
CONTACT_FILE="$PROFILE/observer/last-contact.txt"

command -v xdotool >/dev/null || { echo "observe: xdotool missing" >&2; exit 0; }
command -v tesseract >/dev/null || { echo "observe: tesseract missing" >&2; exit 0; }
command -v convert >/dev/null || { echo "observe: imagemagick missing" >&2; exit 0; }

WECHAT_WID="$(xdotool search --onlyvisible --class wechat 2>/dev/null | head -1)"
if [ -z "$WECHAT_WID" ]; then
  WECHAT_WID="$(xdotool search --class wechat 2>/dev/null | head -1)"
fi
if [ -z "$WECHAT_WID" ]; then
  exit 0
fi

eval "$(xdotool getwindowgeometry --shell "$WECHAT_WID" 2>/dev/null || true)"
W="${WIDTH:-800}"
H="${HEIGHT:-600}"

SHOT="$PROFILE/observer/frame-$$.png"
import -window "$WECHAT_WID" "$SHOT" 2>/dev/null || scrot -u "$SHOT" 2>/dev/null || exit 0

LIST_W=$((W * 32 / 100))
HEADER_H=$((H * 8 / 100))
MSG_TOP=$((HEADER_H + 4))

HEADER_IMG="$PROFILE/observer/header-$$.png"
MSG_IMG="$PROFILE/observer/msg-$$.png"
convert "$SHOT" -crop "${W}x${HEADER_H}+${LIST_W}+0" +repage "$HEADER_IMG" 2>/dev/null || cp "$SHOT" "$HEADER_IMG"
convert "$SHOT" -crop "$((W - LIST_W))x$((H - MSG_TOP))+${LIST_W}+${MSG_TOP}" +repage "$MSG_IMG" 2>/dev/null || cp "$SHOT" "$MSG_IMG"

HEADER_OCR="$(tesseract "$HEADER_IMG" stdout -l chi_sim+eng 2>/dev/null | head -1 | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' || true)"
MSG_OCR="$(tesseract "$MSG_IMG" stdout -l chi_sim+eng 2>/dev/null || true)"

rm -f "$SHOT" "$HEADER_IMG" "$MSG_IMG"
[ -n "$MSG_OCR" ] || exit 0

CONTACT="$HEADER_OCR"
if [ -z "$CONTACT" ] || echo "$CONTACT" | grep -qiE '^(search|微信|wechat)$'; then
  CONTACT="$(cat "$CONTACT_FILE" 2>/dev/null || true)"
fi
if [ -n "$CONTACT" ]; then
  printf '%s' "$CONTACT" >"$CONTACT_FILE"
fi

NEW_HASH="$(printf '%s|%s' "$CONTACT" "$MSG_OCR" | sha256sum | awk '{print $1}')"
OLD_HASH="$(cat "$HASH_FILE" 2>/dev/null || true)"
if [ "$NEW_HASH" = "$OLD_HASH" ]; then
  exit 0
fi

printf '%s' "$NEW_HASH" >"$HASH_FILE"
PREV="$(cat "$STATE" 2>/dev/null || true)"
printf '%s' "$MSG_OCR" >"$STATE"

is_noise_line() {
  local line="$1"
  [ -z "$line" ] && return 0
  echo "$line" | grep -qiE '^(search|yesterday|today|微信|wechat|发送|send|send\(s\)|文件传输助手)$' && return 0
  echo "$line" | grep -qiE '^(entering|confirm|transfer|account|phone|files only|only)$' && return 0
  echo "$line" | grep -qiE '(entering|confirm on phone|transfer files|account transfer)' && return 0
  echo "$line" | grep -qiE '^send\(' && return 0
  echo "$line" | grep -Eq '^[0-9]{1,2}:[0-9]{2}$' && return 0
  echo "$line" | grep -Eq '^Yesterday [0-9]{1,2}:[0-9]{2}$' && return 0
  echo "$line" | grep -Eq '^[^[:alnum:][:space:]\u4e00-\u9fff]{0,4}$' && return 0
  echo "$line" | grep -qiE '^(summa|dna|as|gh|tb|te|co|nfirm|ount|©|®)$' && return 0
  [ "${#line}" -lt 2 ] && return 0
  return 1
}

sanitize_id() {
  python3 -c 'import hashlib,sys; print("wx_"+hashlib.sha1(sys.argv[1].encode()).hexdigest()[:16])' "$1"
}

NEW_LINES=""
while IFS= read -r line; do
  line="$(echo "$line" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
  is_noise_line "$line" && continue
  echo "$PREV" | grep -Fq "$line" && continue
  NEW_LINES="${NEW_LINES}${line}\n"
done <<< "$MSG_OCR"

if [ -z "$NEW_LINES" ]; then
  exit 0
fi

SENDER_NAME="${CONTACT:-未知联系人}"
SENDER_ID="$(sanitize_id "$SENDER_NAME")"
CONV_ID="$SENDER_ID"

TS="$(date +%s%3N)"
while IFS= read -r line; do
  [ -n "$line" ] || continue
  is_noise_line "$line" && continue
  MSG_ID="pwx_ocr_${INSTANCE_ID:-native}_${TS}_$(echo "$line" | sha256sum | cut -c1-12)"
  printf '%s\n' "{\"messageId\":\"$MSG_ID\",\"conversationType\":\"private\",\"conversationId\":\"$CONV_ID\",\"senderId\":\"$SENDER_ID\",\"senderName\":\"$SENDER_NAME\",\"text\":$(python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$line"),\"mentioned\":false,\"timestamp\":$TS}" >>"$INBOX"
  TS=$((TS + 1))
done <<< "$(printf '%b' "$NEW_LINES")"
