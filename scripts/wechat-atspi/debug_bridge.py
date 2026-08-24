#!/usr/bin/env python3
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)

from atspi_client import init_atspi, find_wechat_app, find_chats_list, chat_list_items

print("DISPLAY", os.environ.get("DISPLAY"))
print("AT_SPI", os.environ.get("AT_SPI_BUS_ADDRESS"))
print("backend", init_atspi())
app = find_wechat_app()
print("app", bool(app))
if app:
    chats = find_chats_list(app)
    print("chats", bool(chats))
    for item in chat_list_items(chats)[:5]:
        print("item", item[1])
