#!/usr/bin/env bash
set -euo pipefail

DISPLAY_ID="${1:-${DISPLAY:-:90}}"
PROFILE="${2:-/var/lib/miaomiao-core/wechat-profiles/default}"
WECHAT_HOME="${WECHAT_HOME:-/var/lib/miaomiao-core}"
SESSION_ENV="$PROFILE/session.env"

export DISPLAY="$DISPLAY_ID"
mkdir -p "$PROFILE/inbox" "$PROFILE/observer" "$PROFILE/bridge" "$WECHAT_HOME/.xwechat" "$WECHAT_HOME/xwechat_files"

WECHAT_BIN="${WECHAT_BIN:-}"
for candidate in /opt/wechat/wechat /usr/bin/wechat /usr/local/bin/wechat /var/lib/flatpak/exports/bin/com.tencent.WeChat; do
  if [ -x "$candidate" ]; then
    WECHAT_BIN="$candidate"
    break
  fi
done
if [ -z "$WECHAT_BIN" ] && command -v flatpak >/dev/null 2>&1; then
  if flatpak info com.tencent.WeChat >/dev/null 2>&1; then
    WECHAT_BIN="flatpak"
  fi
fi

if [ -z "$WECHAT_BIN" ]; then
  echo "wechat binary not found; run scripts/install-wechat-linux.sh" >&2
  exit 1
fi

WECHAT_DIR=""
if [ "$WECHAT_BIN" != "flatpak" ]; then
  WECHAT_DIR="$(dirname "$WECHAT_BIN")"
  export LD_LIBRARY_PATH="${WECHAT_DIR}:${WECHAT_DIR}/RadiumWMPF/runtime:${LD_LIBRARY_PATH:-}"
fi

export ELECTRON_NO_SANDBOX=1
export QT_ACCESSIBILITY=1
export QT_LINUX_ACCESSIBILITY_ALWAYS_ON=1
export NO_AT_BRIDGE=0
export GTK_MODULES="${GTK_MODULES:-gail:atk-bridge}"
export QT_QPA_PLATFORM="${QT_QPA_PLATFORM:-xcb}"
# Optional software rendering — enable with PWX_WECHAT_SOFTWARE_GL=1 if GPU-less Xvfb needs it
if [ "${PWX_WECHAT_SOFTWARE_GL:-0}" = "1" ]; then
  export QT_QUICK_BACKEND=software
  export LIBGL_ALWAYS_SOFTWARE=1
  export QMLSCENE_DEVICE=softwarecontext
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

log() {
  echo "[$(date -Iseconds)] $*" >>"$PROFILE/wechat.log"
}

write_session_env() {
  {
    echo "DISPLAY=$DISPLAY_ID"
    echo "DBUS_SESSION_BUS_ADDRESS=${DBUS_SESSION_BUS_ADDRESS:-}"
    echo "AT_SPI_BUS_ADDRESS=${AT_SPI_BUS_ADDRESS:-}"
  } >"$SESSION_ENV"
}

load_session_env() {
  if [ -f "$SESSION_ENV" ]; then
    # shellcheck disable=SC1090
    source "$SESSION_ENV"
    export DISPLAY="$DISPLAY_ID"
  fi
}

sync_env_from_wechat_pid() {
  local pid="$1"
  [ -r "/proc/$pid/environ" ] || return 1
  local dbus_line atspi_line
  dbus_line="$(tr '\0' '\n' < "/proc/$pid/environ" | grep '^DBUS_SESSION_BUS_ADDRESS=' || true)"
  atspi_line="$(tr '\0' '\n' < "/proc/$pid/environ" | grep '^AT_SPI_BUS_ADDRESS=' || true)"
  [ -n "$dbus_line" ] && export "$dbus_line"
  [ -n "$atspi_line" ] && export "$atspi_line"
  write_session_env
}

ensure_accessibility_stack() {
  local display_num="${DISPLAY_ID#:}"
  local atspi_cache="${WECHAT_HOME}/.cache/at-spi"
  local bus_path="${atspi_cache}/bus_${display_num}"

  if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
    if [ -f "$SESSION_ENV" ]; then
      load_session_env
    fi
  fi
  if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
    eval "$(dbus-launch --sh-syntax)"
    export DBUS_SESSION_BUS_ADDRESS
  fi

  mkdir -p "$atspi_cache"
  local AT_SPI_LAUNCHER=""
  if command -v at-spi-bus-launcher >/dev/null 2>&1; then
    AT_SPI_LAUNCHER="$(command -v at-spi-bus-launcher)"
  elif [ -x /usr/libexec/at-spi-bus-launcher ]; then
    AT_SPI_LAUNCHER=/usr/libexec/at-spi-bus-launcher
  fi
  if [ -n "$AT_SPI_LAUNCHER" ]; then
    if [ ! -S "$bus_path" ]; then
      env DISPLAY="$DISPLAY_ID" HOME="$WECHAT_HOME" DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS}" \
        "$AT_SPI_LAUNCHER" --launch-immediately >>"$PROFILE/wechat.log" 2>&1 &
      for _ in $(seq 1 40); do
        [ -S "$bus_path" ] && break
        sleep 0.1
      done
    fi
  fi

  if [ ! -S "$bus_path" ] && [ -n "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
    eval "$(dbus-launch --sh-syntax)"
    export DBUS_SESSION_BUS_ADDRESS
    env DISPLAY="$DISPLAY_ID" HOME="$WECHAT_HOME" DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS}" \
      "$AT_SPI_LAUNCHER" --launch-immediately >>"$PROFILE/wechat.log" 2>&1 &
    for _ in $(seq 1 40); do
      [ -S "$bus_path" ] && break
      sleep 0.1
    done
  fi

  if [ -S "$bus_path" ]; then
    export AT_SPI_BUS_ADDRESS="unix:path=${bus_path}"
  fi
  write_session_env
}

stop_dbus_notify_collector() {
  local pidfile="$PROFILE/observer/dbus-notify.pid"
  if [ -f "$pidfile" ]; then
    kill "$(cat "$pidfile")" 2>/dev/null || true
    rm -f "$pidfile"
  fi
}

start_dbus_notify_collector() {
  local collector="$SCRIPT_DIR/wechat-atspi/dbus_notify_collector.py"
  local pidfile="$PROFILE/observer/dbus-notify.pid"
  [ -f "$collector" ] || return 0
  stop_dbus_notify_collector
  mkdir -p "$PROFILE/inbox" "$PROFILE/observer"
  nohup env DISPLAY="$DISPLAY_ID" HOME="$WECHAT_HOME" \
    DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}" \
    python3 "$collector" --profile "$PROFILE" \
    >>"$PROFILE/observer/dbus-notify.log" 2>&1 &
  echo $! >"$pidfile"
  log "dbus notify collector pid=$(cat "$pidfile") bus=${DBUS_SESSION_BUS_ADDRESS:-none}"
}

wechat_main_pids() {
  pgrep -f '/opt/wechat/wechat' 2>/dev/null || pgrep -x wechat 2>/dev/null || true
}

wechat_pid_on_display() {
  local pid
  for pid in $(wechat_main_pids); do
    if [ -r "/proc/$pid/environ" ] && tr '\0' '\n' < "/proc/$pid/environ" | grep -qx "DISPLAY=$DISPLAY_ID"; then
      echo "$pid"
      return 0
    fi
  done
  return 1
}

wechat_running_on_display() {
  wechat_pid_on_display >/dev/null
}

kill_other_wechat_instances() {
  local pid other_display
  for pid in $(wechat_main_pids); do
    if [ ! -r "/proc/$pid/environ" ]; then
      kill "$pid" 2>/dev/null || true
      continue
    fi
    other_display="$(tr '\0' '\n' < "/proc/$pid/environ" | grep '^DISPLAY=' | cut -d= -f2- || true)"
    if [ -z "$other_display" ] || [ "$other_display" != "$DISPLAY_ID" ]; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  pkill -f 'WeChatAppEx' 2>/dev/null || true
  sleep 2
}

launch_wechat_process() {
  if [ "$WECHAT_BIN" = "flatpak" ]; then
    nohup env DISPLAY="$DISPLAY_ID" HOME="$WECHAT_HOME" ELECTRON_NO_SANDBOX=1 \
      QT_ACCESSIBILITY=1 QT_LINUX_ACCESSIBILITY_ALWAYS_ON=1 NO_AT_BRIDGE=0 \
      GTK_MODULES="${GTK_MODULES}" QT_QPA_PLATFORM="${QT_QPA_PLATFORM}" \
      DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}" \
      AT_SPI_BUS_ADDRESS="${AT_SPI_BUS_ADDRESS:-}" \
      flatpak run --command=wechat com.tencent.WeChat --no-sandbox \
      >>"$PROFILE/wechat.log" 2>&1 &
  else
    nohup env DISPLAY="$DISPLAY_ID" HOME="$WECHAT_HOME" ELECTRON_NO_SANDBOX=1 \
      QT_ACCESSIBILITY=1 QT_LINUX_ACCESSIBILITY_ALWAYS_ON=1 NO_AT_BRIDGE=0 \
      GTK_MODULES="${GTK_MODULES}" QT_QPA_PLATFORM="${QT_QPA_PLATFORM}" \
      DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}" \
      AT_SPI_BUS_ADDRESS="${AT_SPI_BUS_ADDRESS:-}" \
      LD_LIBRARY_PATH="${WECHAT_DIR}:${WECHAT_DIR}/RadiumWMPF/runtime" \
      "$WECHAT_BIN" --no-sandbox \
      >>"$PROFILE/wechat.log" 2>&1 &
  fi
  echo $! >"$PROFILE/wechat.pid"
}

existing_pid="$(wechat_pid_on_display || true)"
if [ -n "${existing_pid:-}" ]; then
  sync_env_from_wechat_pid "$existing_pid"
  ensure_accessibility_stack
  start_dbus_notify_collector
  log "wechat already running on $DISPLAY_ID pid=$existing_pid"
  exit 0
fi

kill_other_wechat_instances
rm -f "$PROFILE/wechat.pid"
ensure_accessibility_stack
log "launching wechat on $DISPLAY_ID profile=$PROFILE home=$WECHAT_HOME bin=$WECHAT_BIN"

launch_wechat_process
log "spawned pid=$(cat "$PROFILE/wechat.pid")"

set +e
for attempt in $(seq 1 45); do
  sleep 1
  if wechat_running_on_display; then
    existing_pid="$(wechat_pid_on_display || true)"
    if [ -n "${existing_pid:-}" ]; then
      sync_env_from_wechat_pid "$existing_pid"
      start_dbus_notify_collector
      log "wechat ready on $DISPLAY_ID after ${attempt}s"
      exit 0
    fi
  fi
done
set -e

log "wechat failed to start on $DISPLAY_ID"
tail -n 30 "$PROFILE/wechat.log" >&2 || true
exit 1
