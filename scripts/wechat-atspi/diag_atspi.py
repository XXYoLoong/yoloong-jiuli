#!/usr/bin/env python3
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)

from atspi_client import init_atspi, _desktop_apps, node_name, find_wechat_app

profile = sys.argv[1] if len(sys.argv) > 1 else ""
display = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("DISPLAY", ":102")
os.environ["DISPLAY"] = display
if profile:
    env_path = os.path.join(profile, "session.env")
    if os.path.isfile(env_path):
        with open(env_path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                os.environ.setdefault(key, val)
os.environ["DISPLAY"] = display

backend = init_atspi()
apps = list(_desktop_apps())
print(f"backend={backend} display={display} app_count={len(apps)}")
for app in apps[:30]:
    print(f"APP {node_name(app)!r}")
wechat = find_wechat_app()
print(f"wechat_found={bool(wechat)} name={node_name(wechat) if wechat else ''}")
