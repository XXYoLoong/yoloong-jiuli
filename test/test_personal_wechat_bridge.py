from __future__ import annotations

import datetime as dt
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
BRIDGE_PATH = ROOT / "scripts" / "personal-wechat" / "bridge.py"
SPEC = importlib.util.spec_from_file_location("personal_wechat_bridge", BRIDGE_PATH)
assert SPEC and SPEC.loader
bridge = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bridge)


def build_fixture(root: Path, generation: int = 7):
    account = "pwx_test-1"
    data_dir = root / "data"
    profile = data_dir / "personal-wechat" / "profiles" / "profile_test"
    profile.mkdir(parents=True)
    runtime_dir = root / f"personal-wechat-{account}"
    runtime_dir.mkdir()
    session = runtime_dir / "session.env"
    session.write_text(
        "\n".join((
            "DISPLAY=:90",
            "DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus",
            "AT_SPI_BUS_ADDRESS=unix:path=/run/user/1000/at-spi/bus_0",
            f"PROFILE={profile}",
            f"RUNTIME_GENERATION={generation}",
            "",
        )),
        encoding="utf-8",
    )
    database = data_dir / "platform.db"
    connection = sqlite3.connect(database)
    connection.executescript("""
        CREATE TABLE desktop_instances (
          instance_id TEXT PRIMARY KEY, profile_path TEXT
        );
        CREATE TABLE wechat_personal_accounts (
          id TEXT PRIMARY KEY, desktop_instance_id TEXT
        );
        CREATE TABLE wechat_personal_runtime_state (
          account_id TEXT PRIMARY KEY, bridge_state TEXT, runtime_state TEXT,
          last_heartbeat_at INTEGER, last_error TEXT,
          runtime_generation INTEGER, updated_at INTEGER
        );
    """)
    connection.execute("INSERT INTO desktop_instances VALUES (?, ?)", ("desk_1", str(profile)))
    connection.execute("INSERT INTO wechat_personal_accounts VALUES (?, ?)", (account, "desk_1"))
    connection.execute(
        "INSERT INTO wechat_personal_runtime_state VALUES (?, ?, ?, NULL, NULL, ?, 0)",
        (account, "starting", "starting", generation),
    )
    connection.commit()
    connection.close()
    return account, data_dir, profile, session, database


class ConfigAndFencingTests(unittest.TestCase):
    def test_session_env_rejects_injection_before_mutating_environment(self):
        with tempfile.TemporaryDirectory() as temp:
            account, data_dir, _profile, session, _database = build_fixture(Path(temp))
            original_display = os.environ.get("DISPLAY")
            session.write_text(session.read_text(encoding="utf-8") + "LD_PRELOAD=/tmp/evil.so\n", encoding="utf-8")
            with self.assertRaises(bridge.ConfigurationError):
                bridge.load_and_validate_config(
                    account, session, {"MIAOMIAO_DATA_DIR": str(data_dir)}, inject=True
                )
            self.assertEqual(os.environ.get("DISPLAY"), original_display)

    def test_profile_and_generation_are_fenced_by_sql(self):
        with tempfile.TemporaryDirectory() as temp:
            account, data_dir, _profile, session, database = build_fixture(Path(temp))
            config = bridge.load_and_validate_config(
                account, session, {"MIAOMIAO_DATA_DIR": str(data_dir)}, inject=False
            )
            store = bridge.RuntimeStateStore(database, account, config.generation)
            store.heartbeat("healthy")
            connection = sqlite3.connect(database)
            self.assertEqual(
                connection.execute(
                    "SELECT bridge_state, runtime_state FROM wechat_personal_runtime_state WHERE account_id = ?",
                    (account,),
                ).fetchone(),
                ("healthy", "running"),
            )
            connection.execute(
                "UPDATE wechat_personal_runtime_state SET runtime_generation = runtime_generation + 1 WHERE account_id = ?",
                (account,),
            )
            connection.commit()
            connection.close()
            with self.assertRaises(bridge.GenerationMismatch):
                store.heartbeat("healthy")
            with self.assertRaises(bridge.GenerationMismatch):
                store.assert_generation()


class DurableJsonlTests(unittest.TestCase):
    def test_partial_tail_is_sealed_fsynced_and_deduplicated_with_utf8(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "profile" / "inbox" / "events.jsonl"
            path.parent.mkdir(parents=True)
            path.write_bytes(b'{"interrupted":')
            candidate = {
                "conversation_name": "测试群",
                "conversation_type": "group",
                "sender_name": "张三",
                "content": "中文往返🙂",
                "mentioned_me": True,
                "source": ["dbus", "atspi"],
                "source_event_id": "stable-source-1",
                "observed_at": dt.datetime(2026, 8, 24, tzinfo=dt.timezone.utc),
            }
            event = bridge.canonical_event("pwx_test-1", candidate)
            sync_calls = []
            original_fsync = bridge.os.fsync
            bridge.os.fsync = lambda fd: (sync_calls.append(fd), original_fsync(fd))[1]
            try:
                sink = bridge.DurableEventSink(path)
                self.assertTrue(sink.append(event))
                self.assertFalse(sink.append(event))
                sink.close()
            finally:
                bridge.os.fsync = original_fsync
            lines = path.read_text(encoding="utf-8").splitlines()
            self.assertEqual(lines[0], '{"interrupted":')
            decoded = json.loads(lines[1])
            self.assertEqual(decoded["content"], "中文往返🙂")
            self.assertEqual(decoded["messageId"], decoded["event_id"])
            self.assertEqual(decoded["source"], ["atspi", "dbus"])
            self.assertGreaterEqual(len(sync_calls), 2)
            restarted = bridge.DurableEventSink(path)
            self.assertFalse(restarted.append(event))
            restarted.close()


class OcrFallbackTests(unittest.TestCase):
    def test_private_unread_row_becomes_inbound_candidate(self):
        name, preview, clock = bridge._parse_ocr_chat_row("游龙 15:21\n测试2\n")
        self.assertEqual((name, preview, clock), ("游龙", "测试2", "15:21"))
        candidate = bridge._candidate_from_ocr_row(name, preview, clock)
        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["conversation_type"], "private")
        self.assertEqual(candidate["sender_name"], "游龙")
        self.assertRegex(candidate["sender_id"], r"^wx_ocr_[0-9a-f]{16}$")
        self.assertEqual(candidate["content"], "测试2")
        self.assertFalse(candidate["mentioned_me"])

    def test_group_mention_row_preserves_sender_and_mention(self):
        candidate = bridge._candidate_from_ocr_row(
            "YoLoong", "[You were mentioned] 游龙: @LI 在吗", "15:22"
        )
        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["conversation_type"], "group")
        self.assertEqual(candidate["conversation_id"], "YoLoong")
        self.assertEqual(candidate["sender_name"], "游龙")
        self.assertEqual(candidate["content"], "@LI 在吗")
        self.assertTrue(candidate["mentioned_me"])
        self.assertRegex(candidate["sender_id"], r"^wx_ocr_[0-9a-f]{16}$")

        event = bridge.canonical_event("pwx_test-1", candidate)
        self.assertEqual(event["conversationType"], "group")
        self.assertEqual(event["conversationId"], "YoLoong")
        self.assertEqual(event["senderName"], "游龙")
        self.assertEqual(event["text"], "@LI 在吗")
        self.assertTrue(event["mentioned"])

    def test_group_mention_survives_split_clock_and_missing_ocr_brackets(self):
        name, preview, clock = bridge._parse_ocr_chat_row(
            "YoLoong\n15:22\nYou were mentioned 游龙：@LI 在吗\n"
        )
        self.assertEqual((name, preview, clock), ("YoLoong", "You were mentioned 游龙：@LI 在吗", "15:22"))
        candidate = bridge._candidate_from_ocr_row(name, preview, clock)
        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["conversation_name"], "YoLoong")
        self.assertEqual(candidate["conversation_type"], "group")
        self.assertEqual(candidate["sender_name"], "游龙")
        self.assertEqual(candidate["content"], "@LI 在吗")
        self.assertTrue(candidate["mentioned_me"])

    def test_group_without_mention_is_not_marked_for_mention_only_reply(self):
        candidate = bridge._candidate_from_ocr_row("yoloong", "游龙: 普通群消息", "15:24")
        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["conversation_id"], "YoLoong")
        self.assertEqual(candidate["conversation_type"], "group")
        self.assertFalse(candidate["mentioned_me"])

    def test_group_marker_only_still_routes_a_safe_mention_event(self):
        candidate = bridge._candidate_from_ocr_row("YoLoong", "[You were mentioned]", "15:44")
        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["conversation_id"], "YoLoong")
        self.assertEqual(candidate["conversation_type"], "group")
        self.assertEqual(candidate["content"], "@我（群聊提及）")
        self.assertTrue(candidate["mentioned_me"])
        self.assertRegex(candidate["sender_id"], r"^wx_ocr_[0-9a-f]{16}$")

    def test_unknown_conversation_is_never_promoted_to_reply_event(self):
        self.assertIsNone(bridge._candidate_from_ocr_row("未知群聊", "张三: 你好", "15:23"))


class LoopTests(unittest.TestCase):
    def test_unavailable_source_backs_off_and_shutdown_is_graceful(self):
        class FakeStore:
            def __init__(self):
                self.states = []

            def heartbeat(self, state, error=None):
                self.states.append((state, error))

            def assert_generation(self):
                return None

        class FakeSink:
            def __init__(self):
                self.closed = False

            def append(self, _event):
                raise AssertionError("unavailable scanner cannot emit")

            def close(self):
                self.closed = True

        class MissingScanner:
            def scan(self, **_kwargs):
                raise bridge.SourceUnavailable("no atspi")

        waits = []
        holder = {}

        def wait(seconds):
            waits.append(seconds)
            if len(waits) >= 3:
                holder["instance"].request_stop()
                return True
            # Force the next backoff scan without sleeping in a unit test.
            holder["instance"].backoff.current = min(30, holder["instance"].backoff.current)
            return False

        config = bridge.BridgeConfig(
            account_id="pwx_test-1",
            session_env=Path("session.env"),
            profile=Path("profile"),
            database=Path("platform.db"),
            generation=1,
            session_values={},
        )
        store, sink = FakeStore(), FakeSink()
        instance = bridge.Bridge(
            config, store, sink, MissingScanner(), heartbeat_seconds=60,
            reconcile_seconds=20, debounce_seconds=0, wait_fn=wait,
        )
        holder["instance"] = instance
        # A monotonic jump is not needed: the loop timeout itself demonstrates
        # the wait-based (non-busy) path, and direct backoff verifies growth.
        self.assertEqual([bridge.ExponentialBackoff().initial], [1.0])
        probe = bridge.ExponentialBackoff(initial=1, maximum=4)
        self.assertEqual([probe.fail(), probe.fail(), probe.fail(), probe.fail()], [1, 2, 4, 4])
        self.assertEqual(instance.run(), 0)
        self.assertTrue(sink.closed)
        self.assertTrue(all(value >= 0.05 for value in waits))
        self.assertEqual(store.states[-1][0], "stopped")


if __name__ == "__main__":
    unittest.main()
