#!/usr/bin/env bash
set -euo pipefail
umask 077

if [ "$(id -u)" -ne 0 ]; then
  echo 'must run as root' >&2
  exit 77
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NGINX_SOURCE="${SCRIPT_DIR}/nginx"
SITE_AVAILABLE=/etc/nginx/sites-available/jiuli.yoloong.com
SITE_ENABLED=/etc/nginx/sites-enabled/jiuli.yoloong.com
PROXY_SNIPPET=/etc/nginx/snippets/jiuli-proxy.conf
DNS_ENV_FILE="${JIULI_DNS_ENV_FILE:-/etc/jiuli/aliyun-dns.env}"
ACME_EMAIL="${ACME_EMAIL:-webmaster@yoloong.com}"
ACME_HOME=/root/.acme.sh

install -d -o root -g root -m 0755 /etc/nginx/sites-available /etc/nginx/sites-enabled /etc/nginx/snippets
install -d -o root -g root -m 0755 /var/www/letsencrypt /var/www/jiuli.yoloong.com

cat >"$PROXY_SNIPPET" <<'EOF'
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header Authorization $http_authorization;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
proxy_connect_timeout 5s;
proxy_read_timeout 300s;
proxy_send_timeout 30s;
EOF
chmod 0644 "$PROXY_SNIPPET"

install -o root -g root -m 0644 "$NGINX_SOURCE/jiuli-bootstrap.conf" "$SITE_AVAILABLE"
ln -sfn "$SITE_AVAILABLE" "$SITE_ENABLED"
nginx -t
systemctl reload nginx

has_aliyun_credentials=false
if [ -f "$DNS_ENV_FILE" ]; then
  mode="$(stat -c '%a' "$DNS_ENV_FILE")"
  owner="$(stat -c '%U:%G' "$DNS_ENV_FILE")"
  if [ "$owner" != 'root:root' ] || { [ "$mode" != 600 ] && [ "$mode" != 400 ]; }; then
    echo "unsafe credential file metadata: owner=$owner mode=$mode" >&2
    exit 78
  fi
  set -a
  # shellcheck disable=SC1090
  source "$DNS_ENV_FILE"
  set +a
fi
if [ -n "${Ali_Key:-}" ] && [ -n "${Ali_Secret:-}" ]; then
  has_aliyun_credentials=true
fi

if $has_aliyun_credentials; then
  if [ ! -x "$ACME_HOME/acme.sh" ]; then
    command -v git >/dev/null 2>&1 || {
      echo 'git is required to install acme.sh from its official repository' >&2
      exit 69
    }
    tmp_dir="$(mktemp -d /tmp/jiuli-acme-install.XXXXXX)"
    trap 'rm -rf -- "$tmp_dir"' EXIT
    git clone --depth 1 https://github.com/acmesh-official/acme.sh.git "$tmp_dir/acme.sh"
    "$tmp_dir/acme.sh/acme.sh" --install --home "$ACME_HOME" --accountemail "$ACME_EMAIL"
  fi
  "$ACME_HOME/acme.sh" --set-default-ca --server letsencrypt
  "$ACME_HOME/acme.sh" --issue \
    --server letsencrypt \
    --dns dns_ali \
    --keylength ec-256 \
    -d jiuli.yoloong.com \
    -d '*.jiuli.yoloong.com'

  install -d -o root -g root -m 0700 /etc/ssl/jiuli
  : > /etc/ssl/jiuli/privkey.pem
  : > /etc/ssl/jiuli/fullchain.pem
  chmod 0600 /etc/ssl/jiuli/privkey.pem /etc/ssl/jiuli/fullchain.pem
  "$ACME_HOME/acme.sh" --install-cert -d jiuli.yoloong.com --ecc \
    --key-file /etc/ssl/jiuli/privkey.pem \
    --fullchain-file /etc/ssl/jiuli/fullchain.pem \
    --reloadcmd 'nginx -t && systemctl reload nginx'
  install -o root -g root -m 0644 "$NGINX_SOURCE/jiuli-wildcard.conf" "$SITE_AVAILABLE"
  certificate_mode=wildcard-dns01
else
  command -v certbot >/dev/null 2>&1 || {
    echo 'certbot is required for automatic apex HTTP-01 fallback' >&2
    exit 69
  }
  certbot certonly \
    --webroot -w /var/www/letsencrypt \
    --cert-name jiuli.yoloong.com \
    --domain jiuli.yoloong.com \
    --key-type ecdsa \
    --non-interactive --agree-tos --email "$ACME_EMAIL"
  install -o root -g root -m 0644 "$NGINX_SOURCE/jiuli-apex.conf" "$SITE_AVAILABLE"
  certificate_mode=apex-http01
fi

nginx -t
systemctl reload nginx
printf 'certificate_mode=%s\n' "$certificate_mode"
printf 'site=%s\n' "$SITE_AVAILABLE"
