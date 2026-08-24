#!/usr/bin/env python3
import os
import sys

bus_path = os.environ.get("AT_SPI_BUS_ADDRESS", "unix:path=/var/lib/miaomiao-core/.cache/at-spi/bus_91")
try:
    import dbus
    conn = dbus.connection.Connection(bus_path)
    root = conn.get_object("org.a11y.atspi.Registry", "/org/a11y/atspi/accessible/root")
    accessible = dbus.Interface(root, "org.a11y.atspi.Accessible")
    count = accessible.GetChildCount()
    print(f"registry root child count: {count}")
    for i in range(min(count, 20)):
        child = accessible.GetChildAtIndex(i)
        print(f"  child[{i}] path={child}")
except Exception as exc:
    print(f"dbus query failed: {exc}")
