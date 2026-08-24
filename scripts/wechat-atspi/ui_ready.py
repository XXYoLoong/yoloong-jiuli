#!/usr/bin/env python3
"""Return whether WeChat main chat UI is accessible for observer automation."""

from __future__ import annotations

import argparse
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from atspi_client import (  # noqa: E402
    find_chats_list,
    find_wechat_app,
    init_atspi,
    walk,
    node_name,
    node_role,
)


LOGIN_MARKERS = (
    "scan to log in",
    "qr code",
    "log in",
    "enter weixin",
    "switch account",
    "network disconnected",
    "unable to load",
    "confirm on phone",
    "logged out",
    "扫码登录",
    "登录",
    "网络不可用",
    "请用手机确认",
)


def load_session_env(profile: str = "") -> None:
    if not profile:
        return
    path = os.path.join(profile, "session.env")
    if not os.path.isfile(path):
        return
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            os.environ.setdefault(key, val)


def detect_login_screen(app) -> bool:
    for _, _node, _role, name in walk(app, max_depth=12):
        lower = (name or "").strip().lower()
        if not lower:
            continue
        if any(marker in lower for marker in LOGIN_MARKERS):
            return True
    return False


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--display", default=os.environ.get("DISPLAY", ":90"))
    parser.add_argument("--profile", default="")
    args = parser.parse_args()
    os.environ["DISPLAY"] = args.display
    load_session_env(args.profile)
    os.environ["DISPLAY"] = args.display

    try:
        init_atspi()
        app = find_wechat_app()
    except Exception:
        print("not_ready")
        return 0

    if not app:
        print("not_ready")
        return 0

    chats = find_chats_list(app)
    if chats:
        print("ready")
        return 0

    if detect_login_screen(app):
        print("login_required")
        return 0

    print("ui_not_ready")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
