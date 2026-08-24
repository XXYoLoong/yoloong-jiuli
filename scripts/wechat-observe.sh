#!/usr/bin/env bash
# AT-SPI + D-Bus event bridge for PersonalWeChat (replaces full-screen OCR primary path)
set -uo pipefail

DISPLAY_ID=":90"
PROFILE=""
INSTANCE_ID=""
WECHAT_HOME="${WECHAT_HOME:-/var/lib/miaomiao-core}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BRIDGE="${SCRIPT_DIR}/wechat-atspi/event_bridge.py"
COLLECTOR="${SCRIPT_DIR}/wechat-atspi/dbus_notify_collector.py"
OCR_FALLBACK="${SCRIPT_DIR}/wechat-observe-ocr-legacy.sh"
SESSION_ENV=""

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
export HOME="$WECHAT_HOME"
if [ -z "$PROFILE" ]; then
  exit 0
fi

SESSION_ENV="$PROFILE/session.env"
mkdir -p "$PROFILE/inbox" "$PROFILE/bridge" "$PROFILE/observer"

load_session_env() {
  if [ -f "$SESSION_ENV" ]; then
    set -a
    # shellcheck disable=SC1090
    source "$SESSION_ENV"
    set +a
  fi
  export DISPLAY="$DISPLAY_ID"
  export HOME="$WECHAT_HOME"
}

sync_session_from_wechat() {
  local pid=""
  for pid in $(pgrep -x wechat 2>/dev/null || true); do
    if strings "/proc/$pid/environ" 2>/dev/null | grep -qx "DISPLAY=$DISPLAY_ID"; then
      strings "/proc/$pid/environ" 2>/dev/null | grep '^DBUS_SESSION_BUS_ADDRESS=' > "$SESSION_ENV.tmp" || true
      echo "DISPLAY=$DISPLAY_ID" >> "$SESSION_ENV.tmp"
      strings "/proc/$pid/environ" 2>/dev/null | grep '^AT_SPI_BUS_ADDRESS=' >> "$SESSION_ENV.tmp" || true
      mv "$SESSION_ENV.tmp" "$SESSION_ENV"
      return 0
    fi
  done
  return 1
}

ensure_dbus_collector() {
  local pidfile="$PROFILE/observer/dbus-notify.pid"
  if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    return 0
  fi
  [ -f "$COLLECTOR" ] || return 0
  load_session_env
  nohup env DISPLAY="$DISPLAY_ID" HOME="$WECHAT_HOME" \
    DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}" \
    python3 "$COLLECTOR" --profile "$PROFILE" \
    >>"$PROFILE/observer/dbus-notify.log" 2>&1 &
  echo $! >"$pidfile"
}

ensure_atspi_bus() {
  local display_num="${DISPLAY_ID#:}"
  local bus_path="${WECHAT_HOME}/.cache/at-spi/bus_${display_num}"
  local launcher="/usr/libexec/at-spi-bus-launcher"
  mkdir -p "${WECHAT_HOME}/.cache/at-spi"
  if [ ! -S "$bus_path" ]; then
    if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
      eval "$(dbus-launch --sh-syntax)"
      export DBUS_SESSION_BUS_ADDRESS
    fi
    if [ -x "$launcher" ]; then
      env DISPLAY="$DISPLAY_ID" HOME="$WECHAT_HOME" DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS}" \
        "$launcher" --launch-immediately >>"$PROFILE/observer/atspi-bus.log" 2>&1 &
      for _ in $(seq 1 30); do
        [ -S "$bus_path" ] && break
        sleep 0.1
      done
    fi
  fi
  if [ -S "$bus_path" ]; then
    export AT_SPI_BUS_ADDRESS="unix:path=${bus_path}"
  fi
}

load_session_env
sync_session_from_wechat || true
load_session_env
ensure_atspi_bus
ensure_dbus_collector

if [ ! -f "$BRIDGE" ]; then
  echo "observe: event bridge missing at $BRIDGE" >&2
  exit 1
fi

if ! python3 "$BRIDGE" \
  --display "$DISPLAY_ID" \
  --profile "$PROFILE" \
  --instance-id "${INSTANCE_ID:-native}"; then
  if [ "${PERSONAL_WECHAT_OCR_FALLBACK:-0}" = "1" ] && [ -x "$OCR_FALLBACK" ]; then
    bash "$OCR_FALLBACK" --display "$DISPLAY_ID" --profile "$PROFILE" --instance-id "$INSTANCE_ID"
  else
    exit 1
  fi
fi

exit 0
