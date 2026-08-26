#!/usr/bin/env bash
set -euo pipefail
umask 077

ACCOUNT_ID="${1:-}"
[[ "$ACCOUNT_ID" =~ ^pwx_[A-Za-z0-9-]+$ ]] || exit 64
SESSION_ENV="/run/personal-wechat-${ACCOUNT_ID}/session.env"
BRIDGE=/opt/yoloong/jiuli/core/current/scripts/personal-wechat/bridge.py
test -s "$SESSION_ENV"
test -f "$BRIDGE"

exec /usr/bin/python3 "$BRIDGE" \
  --account-id "$ACCOUNT_ID" \
  --session-env "$SESSION_ENV" \
  --reconcile-seconds "${PERSONAL_WECHAT_RECONCILE_SECONDS:-1}"
