#!/usr/bin/env python3
"""Send WeChat message via AT-SPI (open chat + Text Input + Send), xdotool search fallback."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import time

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from atspi_client import (  # noqa: E402
    click_node,
    find_first,
    find_wechat_app,
    init_atspi,
    open_chat,
    set_text_value,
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


def display_env() -> dict:
    display = os.environ.get("DISPLAY", ":90")
    return {**os.environ, "DISPLAY": display}


def wechat_window_id(env: dict | None = None) -> str:
    env = env or display_env()
    window_ids = subprocess.check_output(
        ["xdotool", "search", "--class", "wechat"],
        env=env,
        text=True,
        timeout=10,
    ).strip().splitlines()
    candidates: list[tuple[int, str]] = []
    for wid in window_ids:
        try:
            output = subprocess.check_output(
                ["xdotool", "getwindowgeometry", "--shell", wid],
                env=env,
                text=True,
                timeout=5,
            )
            values = dict(line.split("=", 1) for line in output.splitlines() if "=" in line)
            width, height = int(values.get("WIDTH", "0")), int(values.get("HEIGHT", "0"))
            if width >= 600 and height >= 500:
                candidates.append((width * height, wid))
        except (subprocess.SubprocessError, ValueError):
            continue
    if not candidates:
        return window_ids[0] if window_ids else ""
    return max(candidates)[1]


def run_xdotool(args: list[str], *, check: bool = True) -> bool:
    try:
        subprocess.run(["xdotool", *args], env=display_env(), check=check, timeout=30)
        return True
    except Exception:
        return False


def open_chat_via_search(contact_name: str, conversation_type: str = "private") -> bool:
    if not contact_name:
        return False
    is_group = (conversation_type or "private").strip().lower() == "group"
    try:
        wid = wechat_window_id()
        if not wid:
            return False
        run_xdotool(["windowfocus", wid], check=False)
        time.sleep(0.15)
        if not run_xdotool(["key", "--window", wid, "--clearmodifiers", "ctrl+f"]):
            return False
        time.sleep(0.15)
        run_xdotool(["key", "--window", wid, "--clearmodifiers", "ctrl+a"], check=False)
        time.sleep(0.05)
        if not run_xdotool(["type", "--window", wid, "--clearmodifiers", "--delay", "12", contact_name]):
            return False
        time.sleep(0.55 if is_group else 0.45)
        if is_group:
            # Skip contact results that often rank above the group chat.
            for _ in range(3):
                run_xdotool(["key", "--window", wid, "--clearmodifiers", "Down"], check=False)
                time.sleep(0.08)
        if not run_xdotool(["key", "--window", wid, "--clearmodifiers", "Return"]):
            return False
        time.sleep(0.55)
        return True
    except Exception:
        return False


def find_text_input(app):
    candidates = [
        dict(role_in=("text", "entry"), name_contains="message"),
        dict(role_in=("text", "entry"), name_contains="输入"),
        dict(role_in=("text", "entry"), name_contains="Type"),
        dict(role_in=("text", "entry"), name_contains="input"),
        dict(role_in=("text", "entry", "combo box")),
        dict(role_in=("text", "entry")),
    ]
    for spec in candidates:
        node = find_first(app, max_depth=18, **spec)
        if node:
            return node
    return None


def find_send_button(app):
    candidates = [
        dict(role_in=("push button", "button"), name_equals="Send"),
        dict(role_in=("push button", "button"), name_contains="send"),
        dict(role_in=("push button", "button"), name_contains="发送"),
    ]
    for spec in candidates:
        node = find_first(app, max_depth=18, **spec)
        if node:
            return node
    return None


def send_enter_key() -> bool:
    try:
        wid = wechat_window_id()
        if not wid:
            return False
        return run_xdotool(["key", "--window", wid, "--clearmodifiers", "Return"])
    except Exception:
        return False


def send_via_xdotool_in_chat(text: str) -> bool:
    try:
        wid = wechat_window_id()
        if not wid:
            return False
        run_xdotool(["windowfocus", wid], check=False)
        time.sleep(0.1)
        if not run_xdotool(["type", "--window", wid, "--clearmodifiers", "--delay", "8", text]):
            return False
        time.sleep(0.12)
        return run_xdotool(["key", "--window", wid, "--clearmodifiers", "Return"])
    except Exception:
        return False


def ensure_chat_open(app, contact_name: str, conversation_type: str = "private") -> bool:
    if not contact_name or contact_name in ("unknown", "ocr_inbox", ""):
        return True
    is_group = (conversation_type or "private").strip().lower() == "group"
    if open_chat(app, contact_name, conversation_type):
        time.sleep(0.45)
        return True
    if open_chat_via_search(contact_name, conversation_type):
        time.sleep(0.45)
        return True
    return False


def send_text(contact_name: str, text: str, conversation_type: str = "private") -> bool:
    init_atspi()
    app = find_wechat_app()
    if not app:
        if contact_name:
            if not open_chat_via_search(contact_name, conversation_type):
                return False
        return send_via_xdotool_in_chat(text)

    if contact_name and contact_name not in ("unknown", "ocr_inbox", ""):
        if not ensure_chat_open(app, contact_name, conversation_type):
            return False
        app = find_wechat_app() or app

    text_input = find_text_input(app)
    if text_input and set_text_value(text_input, text):
        time.sleep(0.12)
        send_btn = find_send_button(app)
        if send_btn and click_node(send_btn):
            return True
        return send_enter_key()

    if contact_name:
        return False
    return send_via_xdotool_in_chat(text)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--display", default=os.environ.get("DISPLAY", ":90"))
    parser.add_argument("--profile", default=os.environ.get("PWX_PROFILE", ""))
    parser.add_argument("--to-name", default="")
    parser.add_argument("--conversation-type", default="private")
    parser.add_argument("--text", required=True)
    args = parser.parse_args()
    os.environ["DISPLAY"] = args.display
    load_session_env(args.profile)
    os.environ["DISPLAY"] = args.display
    ok = send_text(
        args.to_name.strip(),
        args.text,
        (args.conversation_type or "private").strip().lower(),
    )
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
