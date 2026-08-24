#!/usr/bin/env python3
"""Parse dbus-monitor Notify traffic into notifications.jsonl."""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time


def append_notification(path: str, payload: dict) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(payload, ensure_ascii=False) + "\n")


def decode_dbus_string(raw: str) -> str:
    try:
        return bytes(raw, "utf-8").decode("unicode_escape")
    except Exception:
        return raw


def is_wechat_related(app_name: str, summary: str, body: str) -> bool:
    blob = f"{app_name} {summary} {body}".lower()
    if any(x in blob for x in ("wechat", "weixin", "微信", "tencent")):
        return True
    return bool(re.search(r"[:：]", body))


def parse_notify_block(lines: list[str]) -> dict[str, str] | None:
    strings: list[str] = []
    for line in lines:
        m = re.match(r'\s*string "(.*)"$', line)
        if m:
            strings.append(decode_dbus_string(m.group(1)))
    if len(strings) < 4:
        return None
    return {
        "app_name": strings[0],
        "summary": strings[2] if len(strings) > 2 else "",
        "body": strings[3] if len(strings) > 3 else "",
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--profile", required=True)
    parser.add_argument("--out", default="")
    args = parser.parse_args()

    session_env = os.path.join(args.profile, "session.env")
    if os.path.isfile(session_env):
        with open(session_env, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                os.environ.setdefault(key, val)

    out_path = args.out or os.path.join(args.profile, "inbox", "notifications.jsonl")
    debug_path = os.path.join(args.profile, "observer", "dbus-notify-debug.log")
    bus = os.environ.get("DBUS_SESSION_BUS_ADDRESS", "")
    print(f"dbus notify collector started bus={bus} -> {out_path}", flush=True)

    match_rule = "type='method_call',interface='org.freedesktop.Notifications',member='Notify'"
    proc = subprocess.Popen(
        ["dbus-monitor", "--session", match_rule],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        env=os.environ.copy(),
    )
    assert proc.stdout is not None

    block: list[str] = []
    for raw in proc.stdout:
        line = raw.rstrip("\n")
        if line.startswith("method call"):
            if block:
                payload = parse_notify_block(block)
                if payload:
                    with open(debug_path, "a", encoding="utf-8") as dbg:
                        dbg.write(json.dumps(payload, ensure_ascii=False) + "\n")
                    if is_wechat_related(payload["app_name"], payload["summary"], payload["body"]):
                        append_notification(
                            out_path,
                            {
                                "timestamp": int(time.time() * 1000),
                                **payload,
                                "source": "dbus_notify",
                            },
                        )
            block = [line]
            continue
        if block:
            block.append(line)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
