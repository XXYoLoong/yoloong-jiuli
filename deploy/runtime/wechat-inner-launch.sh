#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${PWX_PROFILE:?}"
: "${DISPLAY:?}"
: "${DBUS_SESSION_BUS_ADDRESS:?}"
: "${AT_SPI_BUS_ADDRESS:?}"

test -d "$PWX_PROFILE"
export HOME="$PWX_PROFILE"
export XAUTHORITY="$PWX_PROFILE/.Xauthority"
export QT_ACCESSIBILITY=1 QT_LINUX_ACCESSIBILITY_ALWAYS_ON=1 NO_AT_BRIDGE=0
export GTK_MODULES="${GTK_MODULES:-gail:atk-bridge}"
export QT_QPA_PLATFORM="${QT_QPA_PLATFORM:-xcb}"
export ELECTRON_NO_SANDBOX=1
export LIBGL_ALWAYS_SOFTWARE=1
export QT_QUICK_BACKEND=software
export QMLSCENE_DEVICE=softwarecontext

WECHAT_BIN="${WECHAT_BIN:-/opt/wechat/wechat}"
test -x "$WECHAT_BIN"
WECHAT_DIR="$(dirname "$WECHAT_BIN")"
export LD_LIBRARY_PATH="${WECHAT_DIR}:${WECHAT_DIR}/RadiumWMPF/runtime:${LD_LIBRARY_PATH:-}"

mkdir -p "$PWX_PROFILE/inbox" "$PWX_PROFILE/observer" "$PWX_PROFILE/bridge" \
  "$PWX_PROFILE/.xwechat/crashinfo" "$PWX_PROFILE/xwechat_files"

openbox --sm-disable >>"$PWX_PROFILE/openbox.log" 2>&1 &

# The outer profile flock is the sole same-profile concurrency authority.
exec "$WECHAT_BIN" --no-sandbox --force-renderer-accessibility
