#!/usr/bin/env python3
"""Unit tests for chat list label parsing."""

from __future__ import annotations

import os
import sys
import unittest

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)

from atspi_client import parse_chat_list_label  # noqa: E402


class ParseChatListLabelTests(unittest.TestCase):
    def test_unread_private(self):
        parsed = parse_chat_list_label("游龙 1 unread message(s) 早上好 09:45")
        self.assertEqual(parsed["contact_name"], "游龙")
        self.assertEqual(parsed["unread_count"], 1)
        self.assertEqual(parsed["message_text"], "早上好")
        self.assertFalse(parsed["is_group"])

    def test_group_sender(self):
        parsed = parse_chat_list_label("YoLoong 游龙: 测试消息 Yesterday 18:48")
        self.assertEqual(parsed["contact_name"], "YoLoong")
        self.assertEqual(parsed["sender_name"], "游龙")
        self.assertTrue(parsed["is_group"])
        self.assertIn("测试消息", parsed["message_text"])

    def test_mention(self):
        parsed = parse_chat_list_label("YoLoong 1 unread message(s) @九璃喵 在吗")
        self.assertTrue(parsed["mentioned"])

    def test_unread_group_preview(self):
        parsed = parse_chat_list_label(
            "小小Kitty，可笑可笑 2 unread message(s) 羽尔: @游龙喵 月吗"
        )
        self.assertEqual(parsed["contact_name"], "小小Kitty，可笑可笑")
        self.assertTrue(parsed["is_group"])
        self.assertEqual(parsed["sender_name"], "羽尔")
        self.assertIn("@游龙喵", parsed["message_text"])
        self.assertTrue(parsed["mentioned"])


if __name__ == "__main__":
    unittest.main()
