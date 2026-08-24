#!/usr/bin/env python3
import os
import sys

display = sys.argv[1] if len(sys.argv) > 1 else ":91"
os.environ["DISPLAY"] = display
os.environ.setdefault("QT_ACCESSIBILITY", "1")
os.environ.setdefault("QT_LINUX_ACCESSIBILITY_ALWAYS_ON", "1")

print(f"DISPLAY={display}")

try:
    import pyatspi
    desktop = pyatspi.Registry.getDesktop(0)
    print(f"desktop children: {desktop.childCount}")
    for i in range(desktop.childCount):
        app = desktop.getChildAtIndex(i)
        print(f"  [{i}] role={app.getRoleName()} name={app.name!r}")
except Exception as exc:
    print(f"pyatspi error: {exc}")

try:
    import gi
    gi.require_version("Atspi", "2.0")
    from gi.repository import Atspi
    Atspi.init()
    desktop = Atspi.get_desktop(0)
    print(f"gi desktop children: {desktop.get_child_count()}")
    for i in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(i)
        print(f"  gi[{i}] role={app.get_role_name()} name={app.get_name()!r}")
except Exception as exc:
    print(f"gi error: {exc}")
