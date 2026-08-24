#!/usr/bin/env bash
set -euo pipefail

DISPLAY="${DISPLAY:-:90}"
export DISPLAY
PROFILE="${PROFILE:-/var/lib/miaomiao-core/profiles/default}"
mkdir -p "$PROFILE"

log() { echo "[personal-wechat-launch] $*" >&2; }

if [ -x /opt/wechat/wechat ]; then
  log "starting /opt/wechat/wechat on $DISPLAY"
  exec /opt/wechat/wechat
fi

if [ -x /usr/bin/wechat ]; then
  log "starting /usr/bin/wechat on $DISPLAY"
  exec /usr/bin/wechat
fi

WECHAT_EXE="${HOME}/.wine/drive_c/Program Files/Tencent/WeChat/WeChat.exe"
if [ -f "$WECHAT_EXE" ] && command -v wine >/dev/null 2>&1; then
  log "starting wine WeChat on $DISPLAY"
  exec wine "$WECHAT_EXE"
fi

if command -v flatpak >/dev/null 2>&1 && flatpak info com.tencent.WeChat >/dev/null 2>&1; then
  log "starting flatpak WeChat on $DISPLAY"
  exec flatpak run com.tencent.WeChat
fi

log "WeChat client not found — install via scripts/install-wechat-linux.sh"
if command -v xmessage >/dev/null 2>&1; then
  xmessage -center "Linux 微信未安装\n请运行 scripts/install-wechat-linux.sh" &
fi
exit 1
