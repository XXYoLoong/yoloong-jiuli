#!/usr/bin/env bash
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "run as root" >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq \
  xvfb x11vnc xdotool imagemagick scrot \
  tesseract-ocr tesseract-ocr-chi-sim tesseract-ocr-eng \
  wget ca-certificates fonts-noto-cjk \
  python3-gi python3-dbus python3-pyatspi gir1.2-atspi-2.0 \
  at-spi2-core dbus-x11 \
  libpulse0 libglib2.0-0 libgtk-3-0 libnotify4 libnss3 libxss1 libxtst6 libgbm1 \
  libxkbcommon-x11-0 libxcb-icccm4 libxcb-image0 libxcb-keysyms1 libxcb-render-util0 \
  libasound2t64 || apt-get install -y -qq libasound2

if command -v wechat >/dev/null 2>&1; then
  echo "wechat_already_installed"
  apt-get install -y -qq \
    libpulse0 libxkbcommon-x11-0 libgtk-3-0 libnotify4 libnss3 libxss1 libxtst6 libgbm1 \
    libxcb-icccm4 libxcb-image0 libxcb-keysyms1 libxcb-render-util0 libasound2t64 2>/dev/null \
    || apt-get install -y -qq libasound2 2>/dev/null || true
  exit 0
fi

TMP_DEB="/tmp/wechat-linux.deb"
URL="${WECHAT_DEB_URL:-https://dldir1.qq.com/weixin/Universal/Linux/WeChatLinux_x86_64.deb}"

if ! wget -q -O "$TMP_DEB" "$URL"; then
  echo "wechat_deb_download_failed url=$URL" >&2
  echo "请手动下载 Linux 微信 .deb 并安装后重试" >&2
  exit 1
fi

dpkg -i "$TMP_DEB" || apt-get install -f -y -qq
rm -f "$TMP_DEB"

if command -v wechat >/dev/null 2>&1; then
  echo "wechat_installed_ok"
else
  echo "wechat_install_failed" >&2
  exit 1
fi
