#!/usr/bin/env python3
"""Long-running, read-only WeChat accessibility bridge.

This process observes one already-running desktop session and appends inbound
message observations to ``PROFILE/inbox/events.jsonl``.  It never sends input,
starts WeChat, or changes runtime desired state.
"""

from __future__ import annotations

import argparse
import collections
import datetime as dt
import hashlib
import importlib
import json
import os
from pathlib import Path
import queue
import re
import shutil
import signal
import sqlite3
import subprocess
import sys
import threading
import time
from typing import Any, Callable, Iterable, Mapping, Optional
from urllib.parse import quote

try:
    import fcntl  # type: ignore
except ImportError:  # pragma: no cover - Windows unit tests
    fcntl = None


ACCOUNT_RE = re.compile(r"^pwx_[A-Za-z0-9-]+$")
DISPLAY_RE = re.compile(r"^:[1-9][0-9]{0,3}$")
ADDRESS_RE = re.compile(r"^unix:(?:path|abstract)=[A-Za-z0-9_./,%:+-]+(?:,guid=[A-Fa-f0-9]+)?$")
SESSION_KEYS = frozenset({
    "DISPLAY",
    "DBUS_SESSION_BUS_ADDRESS",
    "AT_SPI_BUS_ADDRESS",
    "PROFILE",
    "RUNTIME_GENERATION",
})
EVENT_TYPES = (
    "object:children-changed:add",
    "object:property-change:accessible-name",
    "object:text-changed:insert",
    "object:state-changed:showing",
    "window:activate",
)
STALE_GENERATION_EXIT = 75


class ConfigurationError(ValueError):
    """The account/session/database binding is unsafe or inconsistent."""


class GenerationMismatch(RuntimeError):
    """The bridge no longer owns the active runtime generation."""


class SourceUnavailable(RuntimeError):
    """WeChat or its accessibility tree is not currently observable."""


def _inside(path: Path, parent: Path) -> bool:
    try:
        path.relative_to(parent)
        return True
    except ValueError:
        return False


def _read_session_env(path: Path) -> dict[str, str]:
    if path.name != "session.env":
        raise ConfigurationError("session env filename must be session.env")
    if path.is_symlink() or not path.is_file():
        raise ConfigurationError("session env must be a regular non-symlink file")
    if os.name == "posix" and path.stat().st_mode & 0o022:
        raise ConfigurationError("session env must not be group/world writable")
    try:
        text = path.read_text(encoding="utf-8", errors="strict")
    except (OSError, UnicodeError) as exc:
        raise ConfigurationError(f"cannot read session env: {exc}") from exc
    if "\x00" in text or len(text.encode("utf-8")) > 16_384:
        raise ConfigurationError("session env has unsafe size or NUL data")

    result: dict[str, str] = {}
    for number, raw in enumerate(text.splitlines(), 1):
        if not raw:
            continue
        if raw.startswith("#"):
            continue
        if raw != raw.strip() or "=" not in raw:
            raise ConfigurationError(f"invalid session env line {number}")
        key, value = raw.split("=", 1)
        if key not in SESSION_KEYS:
            raise ConfigurationError(f"session env key is not allowed: {key!r}")
        if key in result or not value:
            raise ConfigurationError(f"duplicate or empty session env key: {key!r}")
        # Backslashes are valid in local Windows test profiles and remain inert
        # because this parser never invokes a shell.
        if any(char in value for char in "\r\n\x00`$;'\""):
            raise ConfigurationError(f"unsafe value for session env key: {key!r}")
        result[key] = value
    missing = SESSION_KEYS.difference(result)
    if missing:
        raise ConfigurationError(f"session env missing keys: {', '.join(sorted(missing))}")
    return result


class BridgeConfig:
    def __init__(
        self,
        *,
        account_id: str,
        session_env: Path,
        profile: Path,
        database: Path,
        generation: int,
        session_values: Mapping[str, str],
    ) -> None:
        self.account_id = account_id
        self.session_env = session_env
        self.profile = profile
        self.database = database
        self.generation = generation
        self.session_values = dict(session_values)
        self.inbox = profile / "inbox" / "events.jsonl"


def _readonly_connection(database: Path) -> sqlite3.Connection:
    uri = f"file:{quote(database.resolve().as_posix(), safe='/:')}?mode=ro"
    connection = sqlite3.connect(uri, uri=True, timeout=2.0)
    connection.row_factory = sqlite3.Row
    return connection


def load_and_validate_config(
    account_id: str,
    session_env: str | os.PathLike[str],
    environ: Optional[Mapping[str, str]] = None,
    *,
    inject: bool = True,
) -> BridgeConfig:
    """Validate all external inputs before injecting the desktop environment."""
    if not ACCOUNT_RE.fullmatch(account_id or ""):
        raise ConfigurationError("invalid account id")
    source_env = os.environ if environ is None else environ
    env_path = Path(session_env).resolve(strict=True)
    expected_parent = f"personal-wechat-{account_id}"
    if env_path.parent.name != expected_parent:
        raise ConfigurationError("session env is not bound to the requested account")
    values = _read_session_env(env_path)
    if not DISPLAY_RE.fullmatch(values["DISPLAY"]):
        raise ConfigurationError("invalid DISPLAY")
    for key in ("DBUS_SESSION_BUS_ADDRESS", "AT_SPI_BUS_ADDRESS"):
        if not ADDRESS_RE.fullmatch(values[key]):
            raise ConfigurationError(f"invalid {key}")
    try:
        generation = int(values["RUNTIME_GENERATION"], 10)
    except ValueError as exc:
        raise ConfigurationError("runtime generation must be an integer") from exc
    if generation < 0 or str(generation) != values["RUNTIME_GENERATION"]:
        raise ConfigurationError("runtime generation is not canonical")

    data_dir = Path(source_env.get("MIAOMIAO_DATA_DIR", "/var/lib/miaomiao-core")).resolve()
    profiles_root = Path(
        source_env.get(
            "PERSONAL_WECHAT_PROFILE_ROOT",
            str(data_dir / "personal-wechat" / "profiles"),
        )
    ).resolve()
    profile = Path(values["PROFILE"]).resolve(strict=True)
    if not profile.is_dir() or not _inside(profile, profiles_root):
        raise ConfigurationError("PROFILE is outside the managed profiles root")
    database = (data_dir / "platform.db").resolve()
    if not database.is_file():
        raise ConfigurationError("platform database does not exist")

    connection: Optional[sqlite3.Connection] = None
    try:
        connection = _readonly_connection(database)
        try:
            row = connection.execute(
                """
                SELECT a.id, d.profile_path, r.runtime_generation
                FROM wechat_personal_accounts AS a
                JOIN desktop_instances AS d ON d.instance_id = a.desktop_instance_id
                JOIN wechat_personal_runtime_state AS r ON r.account_id = a.id
                WHERE a.id = ?
                """,
                (account_id,),
            ).fetchone()
        finally:
            connection.close()
    except sqlite3.Error as exc:
        raise ConfigurationError(f"cannot validate platform database: {exc}") from exc
    if row is None:
        raise ConfigurationError("account/runtime binding does not exist")
    db_profile = Path(row["profile_path"] or "").resolve()
    if db_profile != profile:
        raise ConfigurationError("PROFILE does not match the account desktop instance")
    if int(row["runtime_generation"]) != generation:
        raise GenerationMismatch("session generation is already stale")

    config = BridgeConfig(
        account_id=account_id,
        session_env=env_path,
        profile=profile,
        database=database,
        generation=generation,
        session_values=values,
    )
    if inject:
        # This is intentionally an allowlist, never a shell `source` operation.
        os.environ.update({key: values[key] for key in SESSION_KEYS})
        os.environ["HOME"] = str(profile)
        os.environ["XAUTHORITY"] = str(profile / ".Xauthority")
        os.environ["QT_ACCESSIBILITY"] = "1"
        os.environ["QT_LINUX_ACCESSIBILITY_ALWAYS_ON"] = "1"
    return config


class RuntimeStateStore:
    """Short-lived SQLite operations; no connection spans a bridge wait."""

    def __init__(self, database: Path, account_id: str, generation: int) -> None:
        self.database = database
        self.account_id = account_id
        self.generation = generation

    def assert_generation(self) -> None:
        connection = _readonly_connection(self.database)
        try:
            row = connection.execute(
                "SELECT runtime_generation FROM wechat_personal_runtime_state WHERE account_id = ?",
                (self.account_id,),
            ).fetchone()
        finally:
            connection.close()
        if row is None or int(row[0]) != self.generation:
            raise GenerationMismatch("runtime generation changed")

    def heartbeat(self, state: str, error: Optional[str] = None) -> None:
        now = int(time.time() * 1000)
        connection = sqlite3.connect(str(self.database), timeout=2.0)
        try:
            result = connection.execute(
                """
                UPDATE wechat_personal_runtime_state
                SET bridge_state = ?,
                    runtime_state = CASE WHEN ? = 'healthy' THEN 'running' ELSE runtime_state END,
                    last_heartbeat_at = ?, last_error = ?, updated_at = ?
                WHERE account_id = ? AND runtime_generation = ?
                """,
                (state, state, now, error, now, self.account_id, self.generation),
            )
            connection.commit()
            if result.rowcount != 1:
                raise GenerationMismatch("runtime generation changed")
        finally:
            connection.close()


def _fsync_directory(path: Path) -> None:
    if os.name != "posix":
        return
    fd = os.open(str(path), os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


class DurableEventSink:
    """Append fsynced JSONL records and deduplicate against the durable log."""

    def __init__(self, path: Path, *, max_seen: int = 10_000) -> None:
        self.path = path
        self.max_seen = max_seen
        self._seen: collections.OrderedDict[str, None] = collections.OrderedDict()
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        existed = path.exists()
        self._fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        if not existed:
            os.fsync(self._fd)
            _fsync_directory(path.parent)
        self._seal_partial_tail()
        self._load_seen()

    def _seal_partial_tail(self) -> None:
        try:
            size = self.path.stat().st_size
            if not size:
                return
            with self.path.open("rb") as stream:
                stream.seek(max(0, size - 8192))
                tail = stream.read()
            if tail and not tail.endswith(b"\n"):
                # Never merge a prior partial record with a new valid record.  The
                # existing observer skips invalid complete lines and advances safely.
                os.write(self._fd, b"\n")
                os.fsync(self._fd)
        except OSError:
            self.close()
            raise

    def _load_seen(self) -> None:
        size = self.path.stat().st_size
        start = max(0, size - 8 * 1024 * 1024)
        with self.path.open("rb") as stream:
            stream.seek(start)
            if start:
                stream.readline()
            for raw in stream:
                try:
                    row = json.loads(raw.decode("utf-8"))
                except (UnicodeError, json.JSONDecodeError):
                    continue
                fingerprint = row.get("fingerprint")
                if isinstance(fingerprint, str):
                    self._remember(fingerprint)

    def _remember(self, fingerprint: str) -> None:
        self._seen[fingerprint] = None
        self._seen.move_to_end(fingerprint)
        while len(self._seen) > self.max_seen:
            self._seen.popitem(last=False)

    def append(self, event: Mapping[str, Any]) -> bool:
        fingerprint = event.get("fingerprint")
        if not isinstance(fingerprint, str) or not fingerprint.startswith("sha256:"):
            raise ValueError("event requires a sha256 fingerprint")
        if fingerprint in self._seen:
            return False
        payload = (json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
        view = memoryview(payload)
        while view:
            written = os.write(self._fd, view)
            if written <= 0:
                raise OSError("short JSONL write")
            view = view[written:]
        os.fsync(self._fd)
        self._remember(fingerprint)
        return True

    def close(self) -> None:
        fd, self._fd = getattr(self, "_fd", -1), -1
        if fd >= 0:
            os.close(fd)


def canonical_event(account_id: str, candidate: Mapping[str, Any]) -> dict[str, Any]:
    content = str(candidate.get("content") or "").strip()
    conversation_name = str(candidate.get("conversation_name") or "").strip()
    if not content or not conversation_name:
        raise ValueError("candidate has no message content or conversation")
    conversation_id = str(candidate.get("conversation_id") or "")
    if not conversation_id:
        conversation_id = "conv_" + hashlib.sha256(conversation_name.encode("utf-8")).hexdigest()[:24]
    observed_at = candidate.get("observed_at")
    if isinstance(observed_at, dt.datetime):
        timestamp = observed_at.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z")
        epoch = int(observed_at.timestamp())
    else:
        now = dt.datetime.now(dt.timezone.utc)
        timestamp = now.isoformat().replace("+00:00", "Z")
        epoch = int(now.timestamp())
    source_identity = str(candidate.get("source_event_id") or "")
    if source_identity:
        identity = f"{account_id}\x1f{source_identity}"
    else:
        identity = "\x1f".join((
            account_id,
            conversation_id,
            str(candidate.get("sender_name") or ""),
            content,
            str(epoch // 30),
        ))
    digest = hashlib.sha256(identity.encode("utf-8")).hexdigest()
    fingerprint = f"sha256:{digest}"
    event_id = f"evt_{digest[:32]}"
    sources = sorted(set(str(item) for item in candidate.get("source", ["atspi"]) if item))
    conversation_type = "group" if candidate.get("conversation_type") == "group" else "private"
    sender_name = str(candidate.get("sender_name") or conversation_name)
    event = {
        "event_id": event_id,
        "account_id": account_id,
        "conversation_id": conversation_id,
        "conversation_type": conversation_type,
        "conversation_name": conversation_name,
        "sender_id": candidate.get("sender_id") or None,
        "sender_name": sender_name,
        "content": content,
        "message_type": "text",
        "timestamp": timestamp,
        "mentioned_me": bool(candidate.get("mentioned_me")),
        "source": sources or ["atspi"],
        "fingerprint": fingerprint,
        # Existing observer compatibility during the V2 migration.
        "messageId": event_id,
        "conversationId": conversation_id,
        "conversationType": conversation_type,
        "senderId": candidate.get("sender_id") or None,
        "senderName": sender_name,
        "text": content,
        "mentioned": bool(candidate.get("mentioned_me")),
    }
    return event


class AtspiScanner:
    """Non-interactive chat-list scanner based on the verified parser helpers."""

    def __init__(self) -> None:
        legacy_dir = Path(__file__).resolve().parents[1] / "wechat-atspi"
        if str(legacy_dir) not in sys.path:
            sys.path.insert(0, str(legacy_dir))
        self.client = importlib.import_module("atspi_client")
        self.initialized = False
        self.previous: dict[str, tuple[str, int]] = {}

    def scan(self, *, dbus_hint: bool = False) -> list[dict[str, Any]]:
        try:
            return self._scan(dbus_hint=dbus_hint)
        except SourceUnavailable:
            raise
        except Exception as exc:
            raise SourceUnavailable(f"AT-SPI scan failed: {exc}") from exc

    def _scan(self, *, dbus_hint: bool = False) -> list[dict[str, Any]]:
        try:
            if not self.initialized:
                self.client.init_atspi()
                self.initialized = True
            app = self.client.find_wechat_app()
        except Exception as exc:
            raise SourceUnavailable(f"AT-SPI unavailable: {exc}") from exc
        if app is None:
            raise SourceUnavailable("WeChat accessibility application not found")
        chats = self.client.find_chats_list(app)
        if chats is None:
            raise SourceUnavailable("WeChat chat list not found")
        events: list[dict[str, Any]] = []
        current: dict[str, tuple[str, int]] = {}
        for _node, parsed in self.client.chat_list_items(chats):
            if parsed.get("is_system"):
                continue
            key = str(parsed.get("stable_key") or "")
            text = str(parsed.get("message_text") or "").strip()
            unread = int(parsed.get("unread_count") or 0)
            preview = str(parsed.get("preview_text") or parsed.get("raw_label") or "")
            current[key] = (preview, unread)
            previous = self.previous.get(key)
            changed = previous is not None and (previous[0] != preview or unread > previous[1])
            initial_unread = previous is None and unread > 0
            if not text or not (changed or initial_unread):
                continue
            name = str(parsed.get("contact_name") or "").strip()
            sources = ["atspi", "dbus"] if dbus_hint else ["atspi"]
            events.append({
                "conversation_id": f"conv_{key}",
                "conversation_name": name,
                "conversation_type": "group" if parsed.get("is_group") else "private",
                "sender_id": None,
                "sender_name": parsed.get("sender_name") or name,
                "content": text,
                "mentioned_me": bool(parsed.get("mentioned")),
                "source": sources,
                "source_event_id": f"{key}\x1f{preview}\x1f{unread}",
            })
        self.previous = current
        return events


OCR_ALLOWED_CONVERSATIONS = {
    "游龙": ("游龙", "private"),
    "yoloong": ("YoLoong", "group"),
}
OCR_CLOCK_AT_END_RE = re.compile(r"(?<!\d)((?:[01]?\d|2[0-3]):[0-5]\d)\s*$")
OCR_MENTION_PREFIX_RE = re.compile(
    r"^\s*(?:[\[【(]\s*)?(?:you\s+were\s+mentioned|有人\s*@\s*我)"
    r"(?:\s*[\]】)])?\s*(?:[-:：]\s*)?",
    re.I,
)


def _parse_ocr_chat_row(text: str) -> tuple[str, str, str]:
    """Return conversation name, preview and clock from one chat-list row."""
    lines = [re.sub(r"\s+", " ", line).strip() for line in text.splitlines() if line.strip()]
    if not lines:
        return "", "", ""
    header_index = next((index for index, line in enumerate(lines) if OCR_CLOCK_AT_END_RE.search(line)), 0)
    header = lines[header_index]
    clock = ""
    match = OCR_CLOCK_AT_END_RE.search(header)
    if match:
        clock = match.group(1)
        header = header[:match.start()].strip()
        # Tesseract can split the right-aligned clock from the conversation
        # title even though both are in the same visual header row.
        if not header and header_index > 0:
            header = lines[header_index - 1]
    name = header.strip(" ·•|")
    preview = " ".join(lines[header_index + 1:]).strip()
    return name, preview, clock


def _candidate_from_ocr_row(name: str, preview: str, clock: str) -> Optional[dict[str, Any]]:
    name = re.sub(r"\s+", " ", name).strip()
    preview = re.sub(r"\s+", " ", preview).strip()
    conversation = OCR_ALLOWED_CONVERSATIONS.get(name.casefold())
    if not name or not preview or not clock or conversation is None:
        return None
    canonical_name, conversation_kind = conversation

    marker_match = OCR_MENTION_PREFIX_RE.match(preview)
    mention_marker = marker_match is not None
    content = preview[marker_match.end():].strip() if marker_match else preview
    known_group = conversation_kind == "group"
    sender_name = name
    sender_match = re.match(r"^([^:：]{1,40})[:：]\s*(.+)$", content)
    if sender_match and (known_group or mention_marker):
        sender_name = sender_match.group(1).strip()
        content = sender_match.group(2).strip()
    mentioned = mention_marker or bool(re.search(r"@\s*(?:li|ll|九璃喵|游龙喵)", content, re.I))
    is_group = known_group or mention_marker
    if not content and mention_marker:
        # Linux WeChat deliberately replaces the chat-list preview with this
        # marker, so the receive chain must still route the mention event.
        content = "@我（群聊提及）"
    if not content:
        return None
    conversation_id = canonical_name if is_group else f"conv_ocr_{hashlib.sha1(canonical_name.encode('utf-8')).hexdigest()[:16]}"
    source_identity = "\x1f".join((
        "ocr-chat-list-v3",
        canonical_name.casefold(),
        sender_name.casefold(),
        content,
        clock,
    ))
    return {
        "conversation_id": conversation_id,
        "conversation_name": canonical_name,
        "conversation_type": "group" if is_group else "private",
        # The Core contract requires a non-empty reply identity. This ID is
        # explicitly OCR-scoped and deterministic; the visible name remains
        # the native send target.
        "sender_id": f"wx_ocr_{hashlib.sha1(sender_name.encode('utf-8')).hexdigest()[:16]}",
        "sender_name": sender_name,
        "content": content,
        "mentioned_me": mentioned,
        "source": ["ocr_chat_list"],
        "source_event_id": source_identity,
    }


class OcrChatListScanner:
    """Read-only fallback for Linux WeChat builds without a useful AT-SPI tree."""

    def __init__(self, profile: Path) -> None:
        self.work_dir = profile / "bridge" / "ocr"
        self.work_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.ui_lock_path = profile / ".jiuli-ui-action.lock"
        self.emitted_rows: dict[str, str] = {}

    @staticmethod
    def _largest_wechat_window() -> tuple[int, int, int, int, int]:
        if not shutil.which("xdotool") or not shutil.which("import") or not shutil.which("tesseract"):
            raise SourceUnavailable("OCR bridge dependencies are unavailable")
        found = subprocess.run(
            ["xdotool", "search", "--onlyvisible", "--class", "wechat"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
            timeout=3,
        )
        best: Optional[tuple[int, int, int, int, int]] = None
        best_area = 0
        for raw in found.stdout.splitlines():
            if not raw.strip().isdigit():
                continue
            window_id = int(raw.strip())
            geometry = subprocess.run(
                ["xdotool", "getwindowgeometry", "--shell", str(window_id)],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=False,
                timeout=3,
            )
            values = dict(re.findall(r"^(X|Y|WIDTH|HEIGHT)=(-?\d+)$", geometry.stdout, re.M))
            if not all(key in values for key in ("X", "Y", "WIDTH", "HEIGHT")):
                continue
            x, y, width, height = (int(values[key]) for key in ("X", "Y", "WIDTH", "HEIGHT"))
            area = width * height
            if width >= 600 and height >= 500 and area > best_area:
                best = (window_id, x, y, width, height)
                best_area = area
        if best is None:
            raise SourceUnavailable("visible WeChat main window not found")
        return best

    @staticmethod
    def _has_unread_badge(image: Any) -> bool:
        red_pixels = 0
        for red, green, blue in image.convert("RGB").getdata():
            if red >= 205 and green <= 125 and blue <= 125 and red - green >= 80:
                red_pixels += 1
        return red_pixels >= 18

    @staticmethod
    def _badge_signature(image: Any) -> str:
        prepared = image.convert("L").resize((16, 16))
        pixels = list(prepared.getdata())
        average = sum(pixels) / max(1, len(pixels))
        bits = "".join("1" if pixel >= average else "0" for pixel in pixels)
        return hashlib.sha1(bits.encode("ascii")).hexdigest()[:12]

    def _unread_count(self, image: Any, index: int) -> int:
        try:
            from PIL import ImageOps
            prepared = ImageOps.grayscale(image).resize((image.width * 6, image.height * 6))
            prepared = ImageOps.autocontrast(prepared)
            badge_path = self.work_dir / f"row-{index}-badge.png"
            prepared.save(badge_path)
            result = subprocess.run(
                [
                    "tesseract", str(badge_path), "stdout", "-l", "eng", "--psm", "10",
                    "-c", "tessedit_char_whitelist=0123456789",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=False,
                timeout=5,
            )
            match = re.search(r"\d+", result.stdout)
            return max(1, min(int(match.group(0)), 99)) if match else 1
        except (OSError, ValueError, subprocess.TimeoutExpired):
            return 1

    def scan(self, *, dbus_hint: bool = False) -> list[dict[str, Any]]:
        lock_handle = self.ui_lock_path.open("a+", encoding="utf-8")
        if fcntl is not None:
            try:
                fcntl.flock(lock_handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                lock_handle.close()
                return []
        try:
            return self._scan_unlocked(dbus_hint=dbus_hint)
        finally:
            if fcntl is not None:
                fcntl.flock(lock_handle.fileno(), fcntl.LOCK_UN)
            lock_handle.close()

    def _scan_unlocked(self, *, dbus_hint: bool = False) -> list[dict[str, Any]]:
        del dbus_hint
        try:
            from PIL import Image, ImageOps
        except ImportError as exc:
            raise SourceUnavailable(f"OCR image support unavailable: {exc}") from exc

        _window_id, win_x, win_y, width, height = self._largest_wechat_window()
        capture_path = self.work_dir / "chat-list.png"
        captured = subprocess.run(
            ["import", "-window", "root", str(capture_path)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
            timeout=5,
        )
        if captured.returncode != 0:
            raise SourceUnavailable(f"desktop capture failed: {captured.stderr.strip()[:160]}")

        list_left = win_x + 64
        first_row_top = win_y + 72
        row_height = 71
        list_width = min(220, max(180, width // 3))
        max_rows = min(10, max(0, (height - 72) // row_height))
        candidates: list[dict[str, Any]] = []
        try:
            with Image.open(capture_path) as desktop:
                for index in range(max_rows):
                    row_top = first_row_top + index * row_height
                    badge = desktop.crop((list_left + 35, row_top + 1, list_left + 66, row_top + 31))
                    if not self._has_unread_badge(badge):
                        continue
                    unread_count = self._unread_count(badge, index)
                    text_image = desktop.crop((
                        list_left + 60,
                        row_top,
                        list_left + list_width,
                        row_top + row_height,
                    ))
                    ocr_parts: list[str] = []
                    regions = (
                        ("header", text_image.crop((0, 0, text_image.width, 38))),
                        ("preview", text_image.crop((0, 35, text_image.width, text_image.height))),
                    )
                    for region_name, region in regions:
                        prepared = region.convert("L").resize(
                            (region.width * 4, region.height * 4),
                            Image.Resampling.LANCZOS,
                        )
                        prepared = ImageOps.autocontrast(prepared)
                        row_path = self.work_dir / f"row-{index}-{region_name}.png"
                        prepared.save(row_path)
                        result = subprocess.run(
                            ["tesseract", str(row_path), "stdout", "-l", "chi_sim+eng", "--psm", "7"],
                            capture_output=True,
                            text=True,
                            encoding="utf-8",
                            errors="replace",
                            check=False,
                            timeout=8,
                        )
                        if result.returncode == 0 and result.stdout.strip():
                            ocr_parts.append(result.stdout.strip())
                    if not ocr_parts:
                        continue
                    name, preview, clock = _parse_ocr_chat_row("\n".join(ocr_parts))
                    candidate = _candidate_from_ocr_row(name, preview, clock)
                    if candidate is not None:
                        candidate["unread_count"] = unread_count
                        candidate["source_event_id"] = (
                            f"{candidate['source_event_id']}\x1f{unread_count}"
                            f"\x1f{self._badge_signature(badge)}"
                        )
                    signature = candidate.get("source_event_id") if candidate is not None else None
                    dedupe_key = candidate.get("conversation_id") if candidate is not None else None
                    if candidate is not None and self.emitted_rows.get(dedupe_key) != signature:
                        candidates.append(candidate)
                        self.emitted_rows[dedupe_key] = signature
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise SourceUnavailable(f"OCR chat-list scan failed: {exc}") from exc
        return candidates


class FallbackScanner:
    def __init__(self, primary: Any, fallback: Any) -> None:
        self.primary = primary
        self.fallback = fallback

    def scan(self, *, dbus_hint: bool = False) -> list[dict[str, Any]]:
        try:
            return self.primary.scan(dbus_hint=dbus_hint)
        except SourceUnavailable:
            return self.fallback.scan(dbus_hint=dbus_hint)


class AtspiWakeSource:
    """AT-SPI listeners are wake signals; semantic extraction stays in scanner."""

    def __init__(self, scanner: AtspiScanner, wake: threading.Event) -> None:
        self.scanner = scanner
        self.wake = wake
        self.listener: Any = None
        self.loop: Any = None
        self.thread: Optional[threading.Thread] = None

    def start(self) -> None:
        if not self.scanner.initialized:
            self.scanner.client.init_atspi()
            self.scanner.initialized = True
        client = self.scanner.client
        if getattr(client, "_BACKEND", None) == "gi":
            listener = client._Atspi.EventListener.new(lambda *_args: self.wake.set(), None)
            for event_type in EVENT_TYPES:
                listener.register(event_type)
            from gi.repository import GLib  # type: ignore
            self.listener = listener
            self.loop = GLib.MainLoop()
            self.thread = threading.Thread(target=self.loop.run, name="pwx-atspi-events", daemon=True)
            self.thread.start()
        elif getattr(client, "_BACKEND", None) == "pyatspi":
            registry = client._pyatspi.Registry
            for event_type in EVENT_TYPES:
                registry.registerEventListener(lambda *_args: self.wake.set(), event_type)
            self.listener = registry
            self.thread = threading.Thread(target=registry.start, name="pwx-atspi-events", daemon=True)
            self.thread.start()

    def close(self) -> None:
        if self.loop is not None:
            self.loop.quit()
        if self.listener is not None and getattr(self.scanner.client, "_BACKEND", None) == "gi":
            for event_type in EVENT_TYPES:
                try:
                    self.listener.deregister(event_type)
                except Exception:
                    pass
        if self.listener is not None and getattr(self.scanner.client, "_BACKEND", None) == "pyatspi":
            try:
                self.listener.stop()
            except Exception:
                pass


class DbusNotificationSource:
    """Notification traffic is only a hint; it never creates an event alone."""

    def __init__(self, wake: threading.Event) -> None:
        self.wake = wake
        self.hints: queue.SimpleQueue[float] = queue.SimpleQueue()
        self.process: Optional[subprocess.Popen[str]] = None
        self.thread: Optional[threading.Thread] = None

    def start(self) -> None:
        if not shutil.which("dbus-monitor") or not os.environ.get("DBUS_SESSION_BUS_ADDRESS"):
            return
        rule = "type='method_call',interface='org.freedesktop.Notifications',member='Notify'"
        self.process = subprocess.Popen(
            ["dbus-monitor", "--session", rule],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=os.environ.copy(),
        )
        self.thread = threading.Thread(target=self._read, name="pwx-dbus-notify", daemon=True)
        self.thread.start()

    def _read(self) -> None:
        if self.process is None or self.process.stdout is None:
            return
        for line in self.process.stdout:
            if "member=Notify" in line:
                self.hints.put(time.monotonic())
                self.wake.set()

    def drain(self) -> bool:
        found = False
        while True:
            try:
                self.hints.get_nowait()
                found = True
            except queue.Empty:
                return found

    def close(self) -> None:
        if self.process is not None and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.process.kill()


class ExponentialBackoff:
    def __init__(self, initial: float = 1.0, maximum: float = 30.0) -> None:
        self.initial = initial
        self.maximum = maximum
        self.current = initial

    def fail(self) -> float:
        value = self.current
        self.current = min(self.maximum, self.current * 2)
        return value

    def reset(self) -> None:
        self.current = self.initial


class Bridge:
    def __init__(
        self,
        config: BridgeConfig,
        store: RuntimeStateStore,
        sink: DurableEventSink,
        scanner: Any,
        *,
        heartbeat_seconds: float = 5.0,
        reconcile_seconds: float = 20.0,
        debounce_seconds: float = 0.15,
        wait_fn: Optional[Callable[[float], bool]] = None,
        event_source: Any = None,
        dbus_source: Any = None,
    ) -> None:
        self.config = config
        self.store = store
        self.sink = sink
        self.scanner = scanner
        self.heartbeat_seconds = heartbeat_seconds
        self.reconcile_seconds = reconcile_seconds
        self.debounce_seconds = debounce_seconds
        self.stop_event = threading.Event()
        self.wake = threading.Event()
        self.wait_fn = wait_fn or self._wait
        self.event_source = event_source
        self.dbus_source = dbus_source
        self.backoff = ExponentialBackoff()
        self.source_ready = False
        self.last_source_error: Optional[str] = None
        self.recent_candidates: dict[tuple[str, str, str], float] = {}

    def _wait(self, timeout: float) -> bool:
        woke = self.wake.wait(timeout)
        self.wake.clear()
        return woke

    def request_stop(self, *_args: Any) -> None:
        self.stop_event.set()
        self.wake.set()

    def run(self) -> int:
        last_heartbeat = 0.0
        next_scan = 0.0
        started_sources: list[Any] = []
        fenced = False
        try:
            self.store.heartbeat("starting")
            for source in (self.event_source, self.dbus_source):
                if source is None:
                    continue
                try:
                    source.start()
                    started_sources.append(source)
                except Exception as exc:
                    print(f"bridge optional source unavailable: {exc}", file=sys.stderr, flush=True)
            while not self.stop_event.is_set():
                now = time.monotonic()
                if now - last_heartbeat >= self.heartbeat_seconds:
                    self.store.heartbeat(
                        "healthy" if self.source_ready else "starting",
                        self.last_source_error,
                    )
                    last_heartbeat = now
                if now >= next_scan:
                    try:
                        self.store.assert_generation()
                        hint = bool(self.dbus_source and self.dbus_source.drain())
                        if hint and self.debounce_seconds > 0 and self.stop_event.wait(self.debounce_seconds):
                            break
                        candidates = self.scanner.scan(dbus_hint=hint)
                        self.store.assert_generation()
                        for candidate in candidates:
                            self.store.assert_generation()
                            signature = (
                                str(candidate.get("conversation_name") or ""),
                                str(candidate.get("sender_name") or ""),
                                str(candidate.get("content") or ""),
                            )
                            observed = time.monotonic()
                            previous = self.recent_candidates.get(signature)
                            if previous is not None and observed - previous < 120:
                                continue
                            if self.sink.append(canonical_event(self.config.account_id, candidate)):
                                self.recent_candidates[signature] = observed
                        cutoff = time.monotonic() - 120
                        self.recent_candidates = {
                            key: seen_at for key, seen_at in self.recent_candidates.items()
                            if seen_at >= cutoff
                        }
                        self.backoff.reset()
                        self.source_ready = True
                        self.last_source_error = None
                        next_scan = time.monotonic() + self.reconcile_seconds
                        self.store.heartbeat("healthy")
                        last_heartbeat = time.monotonic()
                    except SourceUnavailable as exc:
                        delay = self.backoff.fail()
                        self.source_ready = False
                        self.last_source_error = str(exc)[:500]
                        next_scan = time.monotonic() + delay
                        self.store.heartbeat("starting", self.last_source_error)
                        last_heartbeat = time.monotonic()
                    except (ImportError, OSError) as exc:
                        delay = self.backoff.fail()
                        self.source_ready = False
                        self.last_source_error = f"accessibility unavailable: {exc}"[:500]
                        next_scan = time.monotonic() + delay
                        self.store.heartbeat("starting", self.last_source_error)
                        last_heartbeat = time.monotonic()
                timeout = max(0.05, min(next_scan - time.monotonic(), self.heartbeat_seconds))
                woke = self.wait_fn(timeout)
                if woke and not self.stop_event.is_set():
                    next_scan = min(next_scan, time.monotonic() + self.debounce_seconds)
            return 0
        except GenerationMismatch:
            fenced = True
            return STALE_GENERATION_EXIT
        finally:
            for source in reversed(started_sources):
                try:
                    source.close()
                except Exception:
                    pass
            if not fenced:
                try:
                    self.store.heartbeat("stopped")
                except GenerationMismatch:
                    pass
            self.sink.close()


def parse_args(argv: Optional[Iterable[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="PersonalWeChat AT-SPI/DBus event bridge")
    parser.add_argument("--account-id", required=True)
    parser.add_argument("--session-env", required=True)
    parser.add_argument("--heartbeat-seconds", type=float, default=5.0)
    parser.add_argument("--reconcile-seconds", type=float, default=20.0)
    args = parser.parse_args(argv)
    if args.heartbeat_seconds <= 0 or not 0.5 <= args.reconcile_seconds <= 30:
        parser.error("heartbeat must be positive; reconciliation must be 0.5-30 seconds")
    return args


def main(argv: Optional[Iterable[str]] = None) -> int:
    args = parse_args(argv)
    try:
        config = load_and_validate_config(args.account_id, args.session_env)
    except GenerationMismatch as exc:
        print(f"bridge fenced before start: {exc}", file=sys.stderr)
        return STALE_GENERATION_EXIT
    except ConfigurationError as exc:
        print(f"bridge configuration rejected: {exc}", file=sys.stderr)
        return 2
    store = RuntimeStateStore(config.database, config.account_id, config.generation)
    sink = DurableEventSink(config.inbox)
    atspi_scanner = AtspiScanner()
    scanner = FallbackScanner(atspi_scanner, OcrChatListScanner(config.profile))
    bridge = Bridge(
        config,
        store,
        sink,
        scanner,
        heartbeat_seconds=args.heartbeat_seconds,
        reconcile_seconds=args.reconcile_seconds,
    )
    bridge.event_source = AtspiWakeSource(atspi_scanner, bridge.wake)
    bridge.dbus_source = DbusNotificationSource(bridge.wake)
    signal.signal(signal.SIGTERM, bridge.request_stop)
    signal.signal(signal.SIGINT, bridge.request_stop)
    return bridge.run()


if __name__ == "__main__":
    raise SystemExit(main())
