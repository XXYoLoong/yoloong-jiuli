#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${PWX_ACCOUNT_ID:?}"
: "${PWX_PROFILE:?}"
: "${PWX_DISPLAY_ID:?}"
: "${PWX_XPRA_PORT:?}"
: "${PWX_RUNTIME_GENERATION:?}"
: "${XDG_RUNTIME_DIR:?}"
: "${DBUS_SESSION_BUS_ADDRESS:?}"

RUNTIME_DIR="$XDG_RUNTIME_DIR"
DISPLAY=":${PWX_DISPLAY_ID}"
ATSPI_SOCKET="$RUNTIME_DIR/at-spi/bus_${PWX_DISPLAY_ID}"
SESSION_ENV="$RUNTIME_DIR/session.env"
WECHAT_INNER=/opt/yoloong/jiuli/core/current/deploy/runtime/wechat-inner-launch.sh
XPRA_VIEW_MODE="${PERSONAL_WECHAT_XPRA_VIEW_MODE:-seamless}"

case "$XPRA_VIEW_MODE" in
  seamless)
    XPRA_SUBCOMMAND=start
    ;;
  desktop)
    XPRA_SUBCOMMAND=start-desktop
    ;;
  *)
    printf 'invalid PERSONAL_WECHAT_XPRA_VIEW_MODE: %s\n' "$XPRA_VIEW_MODE" >&2
    exit 64
    ;;
esac

install -d -m 0700 "$RUNTIME_DIR/xpra" "$RUNTIME_DIR/at-spi"
test -x "$WECHAT_INNER"

ATSPI_LAUNCHER="$(command -v at-spi-bus-launcher || true)"
if [ -z "$ATSPI_LAUNCHER" ] && [ -x /usr/libexec/at-spi-bus-launcher ]; then
  ATSPI_LAUNCHER=/usr/libexec/at-spi-bus-launcher
fi
test -n "$ATSPI_LAUNCHER"

export DISPLAY HOME="$PWX_PROFILE" XAUTHORITY="$PWX_PROFILE/.Xauthority"
export PWX_XPRA_VIEW_MODE="$XPRA_VIEW_MODE"
export QT_ACCESSIBILITY=1 QT_LINUX_ACCESSIBILITY_ALWAYS_ON=1 NO_AT_BRIDGE=0
export GTK_MODULES="${GTK_MODULES:-gail:atk-bridge}"

"$ATSPI_LAUNCHER" --launch-immediately &
for _ in $(seq 1 100); do
  [ -S "$ATSPI_SOCKET" ] && break
  sleep 0.1
done
test -S "$ATSPI_SOCKET"
export AT_SPI_BUS_ADDRESS="unix:path=${ATSPI_SOCKET}"

session_tmp="${SESSION_ENV}.tmp.$$"
{
  printf 'DISPLAY=%s\n' "$DISPLAY"
  printf 'DBUS_SESSION_BUS_ADDRESS=%s\n' "$DBUS_SESSION_BUS_ADDRESS"
  printf 'AT_SPI_BUS_ADDRESS=%s\n' "$AT_SPI_BUS_ADDRESS"
  printf 'PROFILE=%s\n' "$PWX_PROFILE"
  printf 'RUNTIME_GENERATION=%s\n' "$PWX_RUNTIME_GENERATION"
} >"$session_tmp"
chmod 0600 "$session_tmp"
mv -f "$session_tmp" "$SESSION_ENV"

# Seamless mode forwards application windows instead of the X11 root desktop.
# The dedicated display, Xauthority, cgroup, and disabled start-new-commands
# boundary ensure the viewer presents WeChat without exposing a desktop shell.
# Set PERSONAL_WECHAT_XPRA_VIEW_MODE=desktop only as an explicit rollback.
exec xpra "$XPRA_SUBCOMMAND" "$DISPLAY" \
  --daemon=no \
  --bind-tcp="127.0.0.1:${PWX_XPRA_PORT}" \
  --tcp-auth=none \
  --html=on \
  --socket-dir="$RUNTIME_DIR/xpra" \
  --xvfb="Xvfb -screen 0 1280x800x24 +extension GLX +extension RANDR +extension RENDER +extension Composite -extension DOUBLE-BUFFER -nolisten tcp -noreset -auth $XAUTHORITY" \
  --resize-display=no \
  --start-child="$WECHAT_INNER" \
  --exit-with-children=no \
  --exit-with-client=no \
  --start-new-commands=no \
  --file-transfer=no \
  --printing=no \
  --clipboard=no \
  --notifications=no \
  --webcam=no \
  --speaker=disabled \
  --microphone=disabled \
  --pulseaudio=no \
  --mdns=no \
  --ssh-upgrade=no \
  --remote-logging=no \
  --sharing=no \
  --lock=no \
  --idle-timeout=0 \
  --server-idle-timeout=0
