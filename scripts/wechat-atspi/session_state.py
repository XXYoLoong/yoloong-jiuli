#!/usr/bin/env python3
"""Report whether the WeChat X11 session has a real, viewable main window."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import re
import subprocess


GEOMETRY_RE = re.compile(r"^(X|Y|WIDTH|HEIGHT)=(-?\d+)$", re.M)


def load_session_env(path: str) -> None:
    if not path:
        return
    source = Path(path)
    if source.name != "session.env" or not source.is_file() or source.is_symlink():
        return
    allowed = {"DISPLAY", "DBUS_SESSION_BUS_ADDRESS", "AT_SPI_BUS_ADDRESS", "PROFILE"}
    for raw in source.read_text(encoding="utf-8", errors="strict").splitlines():
        if not raw or raw.startswith("#") or "=" not in raw:
            continue
        key, value = raw.split("=", 1)
        if key in allowed and value and not any(char in value for char in "\r\n\x00`$;'\""):
            os.environ[key] = value
    # Core probes the desktop from a different systemd service and therefore
    # does not inherit the Xpra server's XAUTHORITY. The runtime session file
    # deliberately exposes PROFILE, from which its private authority file is
    # derived without accepting an arbitrary path from the environment file.
    profile = os.environ.get("PROFILE")
    if profile:
        authority = Path(profile) / ".Xauthority"
        if authority.is_file() and not authority.is_symlink():
            os.environ["XAUTHORITY"] = str(authority)


def run(args: list[str]) -> str:
    result = subprocess.run(
        args,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
        timeout=5,
        env=os.environ.copy(),
    )
    return result.stdout


def viewable(window_id: str) -> bool:
    return "Map State: IsViewable" in run(["xwininfo", "-id", window_id])


def state() -> str:
    if not all(_which for _which in (shutil_which("xdotool"), shutil_which("xwininfo"))):
        return "not_ready"
    ids = run(["xdotool", "search", "--class", "wechat"]).split()
    has_login_window = False
    for window_id in ids:
        geometry = run(["xdotool", "getwindowgeometry", "--shell", window_id])
        values = dict(GEOMETRY_RE.findall(geometry))
        if not all(key in values for key in ("WIDTH", "HEIGHT")):
            continue
        width, height = int(values["WIDTH"]), int(values["HEIGHT"])
        if not viewable(window_id):
            continue
        if width >= 600 and height >= 500:
            return "ready"
        if width >= 240 and height >= 300:
            has_login_window = True
    return "login_required" if has_login_window else "not_ready"


def shutil_which(command: str) -> str | None:
    for directory in os.environ.get("PATH", "").split(os.pathsep):
        candidate = Path(directory) / command
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    return None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--display", default=os.environ.get("DISPLAY", ":90"))
    parser.add_argument("--session-env", default="")
    args = parser.parse_args()
    load_session_env(args.session_env)
    os.environ["DISPLAY"] = args.display
    print(state())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
