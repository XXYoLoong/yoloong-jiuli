#!/usr/bin/env bash
set -euo pipefail

ACCOUNT_ID="${1:-}"
[[ "$ACCOUNT_ID" =~ ^pwx_[A-Za-z0-9-]+$ ]] || exit 64
SESSION_ENV="/run/personal-wechat-${ACCOUNT_ID}/session.env"
for _ in $(seq 1 600); do
  [ -s "$SESSION_ENV" ] && exit 0
  sleep 0.1
done
echo "session env unavailable for $ACCOUNT_ID" >&2
exit 75
