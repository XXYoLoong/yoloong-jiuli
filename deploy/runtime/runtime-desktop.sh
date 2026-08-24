#!/usr/bin/env bash
set -euo pipefail
umask 077

ACCOUNT_ID="${1:-}"
[[ "$ACCOUNT_ID" =~ ^pwx_[A-Za-z0-9-]+$ ]] || exit 64

RELEASE_ROOT=/opt/yoloong/jiuli/core/current
RESOLVER="$RELEASE_ROOT/deploy/runtime/pwx-runtime-config.mjs"
SESSION_RUNNER="$RELEASE_ROOT/deploy/runtime/runtime-xpra-session.sh"
RUNTIME_DIR="/run/personal-wechat-${ACCOUNT_ID}"
NODE_BIN="${JIULI_NODE_BIN:-/opt/node-v24/bin/node}"

test -x "$RESOLVER"
test -x "$SESSION_RUNNER"
test -x "$NODE_BIN"
test -d "$RUNTIME_DIR"

PROFILE="$("$NODE_BIN" "$RESOLVER" "$ACCOUNT_ID" profile)"
DISPLAY_ID="$("$NODE_BIN" "$RESOLVER" "$ACCOUNT_ID" display)"
XPRA_PORT="$("$NODE_BIN" "$RESOLVER" "$ACCOUNT_ID" port)"
GENERATION="$("$NODE_BIN" "$RESOLVER" "$ACCOUNT_ID" generation)"

[[ "$DISPLAY_ID" =~ ^[0-9]{1,4}$ ]] || exit 65
[[ "$XPRA_PORT" =~ ^[0-9]{1,5}$ ]] || exit 65
[[ "$GENERATION" =~ ^[0-9]+$ ]] || exit 65
test -d "$PROFILE"

export PWX_ACCOUNT_ID="$ACCOUNT_ID"
export PWX_PROFILE="$PROFILE"
export PWX_DISPLAY_ID="$DISPLAY_ID"
export PWX_XPRA_PORT="$XPRA_PORT"
export PWX_RUNTIME_GENERATION="$GENERATION"
export HOME="$PROFILE"
export XDG_RUNTIME_DIR="$RUNTIME_DIR"
export XAUTHORITY="$PROFILE/.Xauthority"
export XDG_CONFIG_HOME="$PROFILE/.config"
export XDG_DATA_HOME="$PROFILE/.local/share"
export XDG_CACHE_HOME="$PROFILE/.cache"
export XDG_STATE_HOME="$PROFILE/.local/state"

install -d -m 0700 \
  "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$XDG_CACHE_HOME" "$XDG_STATE_HOME"

# util-linux flock remains the outer process and holds the profile lock for
# dbus-run-session, Xpra, WeChat, and every child in the Runtime cgroup.
exec flock -n -E 75 "$PROFILE/.jiuli-runtime.lock" \
  dbus-run-session -- "$SESSION_RUNNER"
