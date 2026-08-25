#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo 'run as root' >&2
  exit 1
fi

NODE_VERSION="${NODE_VERSION:-24.19.0}"
RELEASE_ROOT="${RELEASE_ROOT:-/opt/yoloong/jiuli/core}"
CURRENT_DIR="${RELEASE_ROOT}/current"
ENV_FILE='/etc/jiuli/core.env'
DATA_DIR='/var/lib/jiuli-core'
NODE_DIR="/opt/node-v${NODE_VERSION}-linux-x64"
NODE_LINK='/opt/node-v24'

[[ "$(uname -m)" == 'x86_64' ]] || { echo 'only x86_64 is supported' >&2; exit 1; }
[[ -f "${CURRENT_DIR}/package-lock.json" ]] || { echo "missing release at ${CURRENT_DIR}" >&2; exit 1; }
[[ -f "${CURRENT_DIR}/src/server.mjs" ]] || { echo "missing server entrypoint" >&2; exit 1; }
release_dir="$(readlink -f "$CURRENT_DIR")"
[[ "$release_dir" == "${RELEASE_ROOT}/releases/"* ]] || { echo 'current symlink leaves release root' >&2; exit 1; }

if [[ ! -x "${NODE_DIR}/bin/node" ]]; then
  work_dir="$(mktemp -d)"
  trap 'rm -rf -- "$work_dir"' EXIT
  archive="node-v${NODE_VERSION}-linux-x64.tar.xz"
  base_url="https://nodejs.org/dist/v${NODE_VERSION}"
  curl --fail --silent --show-error --location "${base_url}/${archive}" -o "${work_dir}/${archive}"
  curl --fail --silent --show-error --location "${base_url}/SHASUMS256.txt" -o "${work_dir}/SHASUMS256.txt"
  expected="$(awk -v file="$archive" '$2 == file { print $1 }' "${work_dir}/SHASUMS256.txt")"
  [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || { echo 'invalid Node.js checksum manifest' >&2; exit 1; }
  actual="$(sha256sum "${work_dir}/${archive}" | awk '{ print $1 }')"
  [[ "$actual" == "$expected" ]] || { echo 'Node.js checksum mismatch' >&2; exit 1; }
  tar -xJf "${work_dir}/${archive}" -C /opt
fi
ln -sfn "$NODE_DIR" "$NODE_LINK"
export PATH="${NODE_LINK}/bin:${PATH}"
"${NODE_LINK}/bin/node" --version | grep -Fx "v${NODE_VERSION}" >/dev/null

getent group jiuli >/dev/null || groupadd --system jiuli
if ! id jiuli >/dev/null 2>&1; then
  useradd --system --gid jiuli --home-dir "$DATA_DIR" --shell /usr/sbin/nologin jiuli
fi
[[ "$(getent passwd jiuli | cut -d: -f6)" == "$DATA_DIR" ]] || {
  echo "jiuli user home must be $DATA_DIR" >&2
  exit 1
}

install -d -o jiuli -g jiuli -m 0750 "$DATA_DIR"
install -d -o root -g root -m 0755 /etc/jiuli
if [[ ! -f "$ENV_FILE" ]]; then
  install -o root -g root -m 0600 /dev/null "$ENV_FILE"
fi

set_env() {
  local key="$1" value="$2" temp
  temp="$(mktemp)"
  grep -v -E "^${key}=" "$ENV_FILE" >"$temp" || true
  printf '%s=%s\n' "$key" "$value" >>"$temp"
  install -o root -g root -m 0600 "$temp" "$ENV_FILE"
  rm -f -- "$temp"
}

set_env_if_missing() {
  local key="$1" value="$2"
  grep -q -E "^${key}=" "$ENV_FILE" || set_env "$key" "$value"
}

set_env HOST 127.0.0.1
set_env PORT 3200
set_env JIULI_DATA_DIR "$DATA_DIR"
set_env JIULI_PUBLIC_DIR "${CURRENT_DIR}/public"
set_env JIULI_SQL_PRIMARY true
set_env JIULI_AUTO_MIGRATE true
set_env JIULI_DISABLE_WORKERS true
set_env PERSONAL_WECHAT_MODE native
set_env PERSONAL_WECHAT_RUNTIME_V2 true
set_env_if_missing PERSONAL_WECHAT_RUNTIME_V2_ACCOUNTS ''
set_env PERSONAL_WECHAT_REMOTE_TRANSPORT xpra
set_env PERSONAL_WECHAT_RUNTIME_HELPER /usr/local/sbin/jiuli-pwx-runtime-ctl
set_env PERSONAL_WECHAT_PROFILE_ROOT /var/lib/jiuli-core/personal-wechat-v2/profiles
set_env PERSONAL_WECHAT_SEND_SCRIPT /opt/yoloong/jiuli/core/current/scripts/wechat-send.sh
set_env PERSONAL_WECHAT_OBSERVE_SCRIPT ''

install -d -o jiuli -g jiuli -m 0700 /var/lib/jiuli-core/personal-wechat-v2/profiles
chown -R jiuli:jiuli "$DATA_DIR"

cd "$release_dir"
"${NODE_LINK}/bin/npm" ci --omit=dev
chown -R root:root "$release_dir"
find "$release_dir" -type d -exec chmod u=rwx,go=rx {} +
find "$release_dir" -type f -exec chmod u=rw,go=r {} +
# Runtime entrypoints are executed directly by systemd. Restore only this
# allowlisted directory after normalizing the immutable release permissions.
find "$release_dir/deploy/runtime" -maxdepth 1 -type f ! -name '*.sudoers' -exec chmod 0755 {} +

install -o root -g root -m 0644 "${release_dir}/deploy/systemd/jiuli-core.service" /etc/systemd/system/jiuli-core.service
install -d -o jiuli -g jiuli -m 0750 "${DATA_DIR}/soak"
install -o root -g root -m 0644 \
  "${release_dir}/deploy/systemd/jiuli-soak-snapshot.service" \
  /etc/systemd/system/jiuli-soak-snapshot.service
install -o root -g root -m 0644 \
  "${release_dir}/deploy/systemd/jiuli-soak-snapshot.timer" \
  /etc/systemd/system/jiuli-soak-snapshot.timer
systemctl daemon-reload
systemd-analyze verify \
  /etc/systemd/system/jiuli-core.service \
  /etc/systemd/system/jiuli-soak-snapshot.service \
  /etc/systemd/system/jiuli-soak-snapshot.timer
systemctl enable jiuli-core.service
systemctl enable --now jiuli-soak-snapshot.timer

echo "JiuLi Core installed at ${CURRENT_DIR}; workers remain disabled for staging"
