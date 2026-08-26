#!/usr/bin/env bash
set -euo pipefail
umask 077

[ "$(id -u)" -eq 0 ] || { echo 'must run as root' >&2; exit 77; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
RELEASE_ROOT=/opt/yoloong/jiuli/core/current
RELEASE_ROOT_REAL="$(readlink -f "$RELEASE_ROOT")"
RUNTIME_SOURCE="$RELEASE_ROOT/deploy/runtime"
SYSTEMD_SOURCE="$RELEASE_ROOT/deploy/systemd"
CORE_SERVICE="${JIULI_CORE_SERVICE:-jiuli-core.service}"
PROFILE_ROOT="${PERSONAL_WECHAT_PROFILE_ROOT:-/var/lib/jiuli-core/personal-wechat-v2/profiles}"

test "$SCRIPT_DIR" = "$RELEASE_ROOT_REAL/deploy" || {
  echo "installer must run from $RELEASE_ROOT/deploy" >&2
  exit 78
}
id jiuli >/dev/null 2>&1
test -d "$PROFILE_ROOT"
test -x /opt/node-v24/bin/node
test -f "$RUNTIME_SOURCE/pwx-runtime-config.mjs"
test -f "$RUNTIME_SOURCE/runtime-desktop.sh"
test -f "$RUNTIME_SOURCE/runtime-xpra-session.sh"
test -f "$RUNTIME_SOURCE/wechat-inner-launch.sh"
test -f "$RUNTIME_SOURCE/wait-session-env.sh"
test -f "$RUNTIME_SOURCE/runtime-bridge.sh"
test -f /opt/wechat/wechat
test -f "$RELEASE_ROOT/scripts/personal-wechat/bridge.py"
command -v xdotool >/dev/null
command -v xclip >/dev/null
command -v import >/dev/null
command -v tesseract >/dev/null
python3 -c 'from PIL import Image, ImageOps'
tesseract --list-langs 2>/dev/null | grep -Fx chi_sim >/dev/null
tesseract --list-langs 2>/dev/null | grep -Fx eng >/dev/null

chown root:root "$RUNTIME_SOURCE"/*
chmod 0755 \
  "$RUNTIME_SOURCE/pwx-runtime-config.mjs" \
  "$RUNTIME_SOURCE/runtime-desktop.sh" \
  "$RUNTIME_SOURCE/runtime-xpra-session.sh" \
  "$RUNTIME_SOURCE/wechat-inner-launch.sh" \
  "$RUNTIME_SOURCE/wait-session-env.sh" \
  "$RUNTIME_SOURCE/runtime-bridge.sh" \
  "$RUNTIME_SOURCE/jiuli-pwx-runtime-ctl"
chmod 0644 "$RUNTIME_SOURCE/jiuli-pwx-runtime.sudoers"

xpra_version="$(xpra --version 2>&1 | head -1)"
case "$xpra_version" in
  *6.5.3-r0*) ;;
  *) echo "unsupported Xpra version: $xpra_version" >&2; exit 78 ;;
esac
for package in xpra-common xpra-server xpra-x11 xpra-codecs xpra-client xpra-client-gtk3; do
  package_version="$(dpkg-query -W -f='${Version}' "$package" 2>/dev/null || true)"
  case "$package_version" in
    *6.5.3-r0*) ;;
    *) echo "unsupported $package version: ${package_version:-missing}" >&2; exit 78 ;;
  esac
done
html5_version="$(dpkg-query -W -f='${Version}' xpra-html5 2>/dev/null || true)"
case "$html5_version" in
  21*) ;;
  *) echo "unsupported xpra-html5 version: ${html5_version:-missing}" >&2; exit 78 ;;
esac

for script in \
  "$RUNTIME_SOURCE/runtime-desktop.sh" \
  "$RUNTIME_SOURCE/runtime-xpra-session.sh" \
  "$RUNTIME_SOURCE/wechat-inner-launch.sh" \
  "$RUNTIME_SOURCE/wait-session-env.sh" \
  "$RUNTIME_SOURCE/runtime-bridge.sh" \
  "$RUNTIME_SOURCE/jiuli-pwx-runtime-ctl"; do
  bash -n "$script"
done
/opt/node-v24/bin/node --check "$RUNTIME_SOURCE/pwx-runtime-config.mjs"

if systemctl cat "$CORE_SERVICE" >/dev/null 2>&1; then
  core_nnp="$(systemctl show "$CORE_SERVICE" -p NoNewPrivileges --value)"
  if [ "$core_nnp" = yes ]; then
    echo "$CORE_SERVICE has NoNewPrivileges=yes; sudo helper execution would be blocked" >&2
    exit 78
  fi
fi

install -o root -g root -m 0755 \
  "$RUNTIME_SOURCE/jiuli-pwx-runtime-ctl" \
  /usr/local/sbin/jiuli-pwx-runtime-ctl
install -o root -g root -m 0440 \
  "$RUNTIME_SOURCE/jiuli-pwx-runtime.sudoers" \
  /etc/sudoers.d/jiuli-pwx-runtime
visudo -cf /etc/sudoers.d/jiuli-pwx-runtime

install -o root -g root -m 0644 \
  "$SYSTEMD_SOURCE/personal-wechat-desktop@.service" \
  /etc/systemd/system/personal-wechat-desktop@.service
install -o root -g root -m 0644 \
  "$SYSTEMD_SOURCE/personal-wechat-bridge@.service" \
  /etc/systemd/system/personal-wechat-bridge@.service

systemd-analyze verify \
  /etc/systemd/system/personal-wechat-desktop@.service \
  /etc/systemd/system/personal-wechat-bridge@.service
systemctl daemon-reload

# Invalid input must be rejected before systemctl is reached.
set +e
sudo -u jiuli sudo -n /usr/local/sbin/jiuli-pwx-runtime-ctl start invalid-account
invalid_status=$?
set -e
[ "$invalid_status" -eq 64 ]

printf 'runtime_units=installed\n'
printf 'xpra_version=%s\n' "$xpra_version"
printf 'instances_started=0\n'
