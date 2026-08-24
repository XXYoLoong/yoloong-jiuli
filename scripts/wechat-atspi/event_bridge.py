#!/usr/bin/env python3
"""WeChat Event Bridge: D-Bus notify + AT-SPI chat preview/messages diff -> events.jsonl"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from atspi_client import (  # noqa: E402
    chat_list_items,
    detect_mentioned,
    find_chats_list,
    find_wechat_app,
    improved_diff,
    init_atspi,
    is_time_or_noise,
    open_chat,
    parse_notify_body,
    read_messages_tail,
    sanitize_id,
    stable_message_hash,
    strip_time_suffix,
)


def merge_notify_hints(notifications: List[dict]) -> Dict[str, Tuple[Optional[str], str]]:
    hints: Dict[str, Tuple[Optional[str], str]] = {}
    for row in notifications:
        summary = (row.get("summary") or "").strip()
        body = (row.get("body") or "").strip()
        if not summary and not body:
            continue
        title = summary or "unknown"
        sender, content = parse_notify_body(body)
        if not content and body:
            content = body
        hints[title] = (sender, content)
        hints[title.lower()] = (sender, content)
    return hints


def load_session_env(profile: str) -> None:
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


def write_last_run(profile: str, payload: dict) -> None:
    path = os.path.join(profile, "bridge", "last-run.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    payload["timestamp"] = int(time.time() * 1000)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)


def migrate_conversation_state(conversations: Dict[str, dict]) -> Dict[str, dict]:
    migrated: Dict[str, dict] = {}
    for key, value in conversations.items():
        contact = (value.get("contact_name") or value.get("title") or key).strip()
        stable = sanitize_id(contact) if contact else key
        entry = {**value, "contact_name": contact or key, "title": contact or key}
        if stable in migrated:
            prev = migrated[stable]
            if len(str(entry.get("preview_text") or "")) > len(str(prev.get("preview_text") or "")):
                migrated[stable] = entry
        else:
            migrated[stable] = entry
    return migrated


def load_json(path: str, default: Any) -> Any:
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return default


def save_json(path: str, data: Any) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def read_jsonl_tail(path: str, offset: int) -> Tuple[int, List[dict]]:
    if not os.path.isfile(path):
        return offset, []
    with open(path, encoding="utf-8") as fh:
        fh.seek(offset)
        chunk = fh.read()
        new_offset = fh.tell()
    rows = []
    for line in chunk.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return new_offset, rows


def append_events(path: str, events: List[dict]) -> None:
    if not events:
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "a", encoding="utf-8") as fh:
        for event in events:
            fh.write(json.dumps(event, ensure_ascii=False) + "\n")


def build_event(
    *,
    instance_id: str,
    contact_name: str,
    sender_name: Optional[str],
    text: str,
    conversation_type: str = "private",
    source: str,
    confidence: str,
    mentioned: bool = False,
    stable_hash: str = "",
) -> dict:
    conv_id = sanitize_id(contact_name)
    sender = sender_name or contact_name
    msg_hash = stable_hash or stable_message_hash(conv_id, sender, text)
    msg_id = f"pwx_{instance_id[:8]}_{msg_hash[:12]}"
    return {
        "messageId": msg_id,
        "conversationType": conversation_type,
        "conversationId": conv_id,
        "senderId": sanitize_id(sender),
        "senderName": sender,
        "text": text,
        "mentioned": bool(mentioned),
        "timestamp": int(time.time() * 1000),
        "raw": {
            "source": source,
            "confidence": confidence,
            "contactName": contact_name,
            "conversationTitle": contact_name,
            "stableHash": msg_hash,
        },
    }


def find_notify_hint(
    hints: Dict[str, Tuple[Optional[str], str]],
    contact_name: str,
) -> Tuple[Optional[str], str]:
    if contact_name in hints:
        return hints[contact_name]
    lower = contact_name.lower()
    if lower in hints:
        return hints[lower]
    for key, value in hints.items():
        if contact_name in key or key in contact_name:
            return value
    return None, ""


def should_emit(
    emitted: Dict[str, float],
    msg_hash: str,
    *,
    ttl_s: float = 86400,
) -> bool:
    now = time.time()
    stale = [k for k, ts in emitted.items() if now - ts > ttl_s]
    for key in stale:
        emitted.pop(key, None)
    if msg_hash in emitted:
        return False
    emitted[msg_hash] = now
    return True


def extract_message_text(
    *,
    parsed: dict,
    previous_messages: List[str],
    current_messages: List[str],
    hint_sender: Optional[str],
    hint_text: str,
) -> Tuple[str, Optional[str], bool, str]:
    """Return message text, sender, mentioned, source tag."""
    new_lines = improved_diff(previous_messages, current_messages)
    if new_lines:
        text = new_lines[-1]
        sender = hint_sender or (parsed.get("sender_name") if parsed.get("is_group") else parsed["contact_name"])
        mentioned = detect_mentioned(text) or bool(parsed.get("mentioned"))
        return text, sender, mentioned, "atspi_messages"

    preview_msg = (parsed.get("message_text") or "").strip()
    if preview_msg and not is_time_or_noise(preview_msg):
        sender = hint_sender or parsed.get("sender_name") or parsed["contact_name"]
        mentioned = bool(parsed.get("mentioned")) or detect_mentioned(preview_msg) or detect_mentioned(
            parsed.get("raw_label", "")
        )
        return preview_msg, sender, mentioned, "atspi_preview"

    if hint_text and not is_time_or_noise(hint_text):
        sender = hint_sender or parsed.get("sender_name") or parsed["contact_name"]
        mentioned = detect_mentioned(hint_text)
        return hint_text, sender, mentioned, "dbus_notify"

    return "", None, False, ""


def run_once(profile: str, instance_id: str) -> int:
    load_session_env(profile)
    try:
        init_atspi()
    except Exception as exc:
        write_last_run(profile, {"status": "atspi_init_failed", "error": str(exc)})
        print(f"atspi init skipped: {exc}", file=sys.stderr)
        return 0

    try:
        app = find_wechat_app()
    except Exception as exc:
        write_last_run(profile, {"status": "desktop_failed", "error": str(exc)})
        print(f"atspi desktop skipped: {exc}", file=sys.stderr)
        return 0

    if not app:
        write_last_run(profile, {"status": "wechat_not_found", "events": 0})
        return 0

    bridge_dir = os.path.join(profile, "bridge")
    state_path = os.path.join(bridge_dir, "state.json")
    inbox_path = os.path.join(profile, "inbox", "events.jsonl")
    notify_path = os.path.join(profile, "inbox", "notifications.jsonl")

    state = load_json(state_path, {"conversations": {}, "notify_offset": 0, "emitted_hashes": {}})
    conversations: Dict[str, dict] = migrate_conversation_state(state.setdefault("conversations", {}))
    state["conversations"] = conversations
    emitted_hashes: Dict[str, float] = state.setdefault("emitted_hashes", {})
    notify_offset = int(state.get("notify_offset") or 0)

    notify_offset, notifications = read_jsonl_tail(notify_path, notify_offset)
    state["notify_offset"] = notify_offset
    notify_hints = merge_notify_hints(notifications)

    chats = find_chats_list(app)
    if not chats:
        save_json(state_path, state)
        write_last_run(profile, {"status": "chats_not_found", "events": 0})
        return 0

    pending: List[Tuple[Any, dict]] = []
    for node, parsed in chat_list_items(chats):
        key = parsed["stable_key"]
        prev = conversations.get(key, {})
        prev_preview = prev.get("preview_text", "")
        prev_unread = int(prev.get("unread_count") or 0)
        cur_preview = parsed.get("preview_text") or parsed.get("raw_label") or ""
        cur_unread = int(parsed.get("unread_count") or 0)
        cur_msg = (parsed.get("message_text") or "").strip()

        hint_sender, hint_text = find_notify_hint(notify_hints, parsed["contact_name"])
        hinted = bool(hint_text)
        preview_changed = cur_preview != prev_preview
        unread_increased = cur_unread > prev_unread
        has_unread = cur_unread > 0
        prev_msg = (prev.get("last_message_text") or "").strip()
        message_changed = bool(cur_msg) and cur_msg != prev_msg

        # Seed state for historical chats without emitting stale messages.
        if not prev_preview and not has_unread and not hinted and not message_changed:
            conversations[key] = {
                "contact_name": parsed["contact_name"],
                "title": parsed["contact_name"],
                "last_messages": prev.get("last_messages") or [],
                "preview_text": cur_preview,
                "unread_count": cur_unread,
                "last_message_text": parsed.get("message_text") or "",
                "last_seen_time": int(time.time() * 1000),
            }
            continue

        should_process = hinted or has_unread or unread_increased or message_changed or (preview_changed and prev_preview)
        if should_process:
            pending.append((node, parsed))

    if not pending and notify_hints:
        for node, parsed in chat_list_items(chats):
            hint_sender, hint_text = find_notify_hint(notify_hints, parsed["contact_name"])
            if hint_text:
                pending.append((node, parsed))

    events: List[dict] = []
    for _, parsed in pending:
        contact_name = parsed["contact_name"]
        key = parsed["stable_key"]
        prev = conversations.get(key, {})
        previous_messages = prev.get("last_messages") or []

        current_messages: List[str] = []
        hint_sender, hint_text = find_notify_hint(notify_hints, contact_name)
        cur_msg = (parsed.get("message_text") or "").strip()
        prev_msg = (prev.get("last_message_text") or "").strip()
        preview_only = bool(cur_msg) and not hint_text
        if not preview_only:
            if open_chat(app, contact_name):
                current_messages = read_messages_tail(app)

        text, sender, mentioned, source = extract_message_text(
            parsed=parsed,
            previous_messages=previous_messages,
            current_messages=current_messages,
            hint_sender=hint_sender,
            hint_text=hint_text,
        )

        if not text or is_time_or_noise(text):
            conversations[key] = {
                **prev,
                "contact_name": contact_name,
                "title": contact_name,
                "last_messages": current_messages[-40:] if current_messages else previous_messages[-40:],
                "preview_text": parsed.get("preview_text") or prev.get("preview_text") or "",
                "unread_count": parsed.get("unread_count") or 0,
                "last_seen_time": int(time.time() * 1000),
            }
            continue

        prev_unread = int(prev.get("unread_count") or 0)
        cur_unread = int(parsed.get("unread_count") or 0)
        unread_increased = cur_unread > prev_unread

        if text == prev_msg and not unread_increased:
            conversations[key] = {
                **prev,
                "contact_name": contact_name,
                "title": contact_name,
                "preview_text": parsed.get("preview_text") or prev.get("preview_text") or "",
                "unread_count": cur_unread,
                "last_seen_time": int(time.time() * 1000),
            }
            continue

        text = strip_time_suffix(text)
        msg_hash = stable_message_hash(key, sender or contact_name, text)
        if unread_increased and text == prev_msg:
            msg_hash = f"{msg_hash}:u{cur_unread}"
        if not should_emit(emitted_hashes, msg_hash):
            continue

        conv_type = "group" if parsed.get("is_group") else "private"
        if conv_type == "private" and sender and sender != contact_name:
            conv_type = "group"
        confidence = "high" if source == "dbus_notify" else ("medium" if source == "atspi_messages" else "preview")
        events.append(
            build_event(
                instance_id=instance_id,
                contact_name=contact_name,
                sender_name=sender,
                text=text,
                conversation_type=conv_type,
                source=source,
                confidence=confidence,
                mentioned=mentioned,
                stable_hash=msg_hash,
            )
        )

        conversations[key] = {
            "contact_name": contact_name,
            "title": contact_name,
            "last_messages": current_messages[-40:] if current_messages else previous_messages[-40:],
            "preview_text": parsed.get("preview_text") or "",
            "unread_count": parsed.get("unread_count") or 0,
            "last_message_text": text,
            "last_seen_time": int(time.time() * 1000),
        }

    save_json(state_path, state)
    append_events(inbox_path, events)
    write_last_run(profile, {"status": "ok", "events": len(events), "pending": len(pending)})
    return len(events)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--display", default=os.environ.get("DISPLAY", ":90"))
    parser.add_argument("--profile", required=True)
    parser.add_argument("--instance-id", default="native")
    args = parser.parse_args()
    os.environ["DISPLAY"] = args.display
    load_session_env(args.profile)
    try:
        count = run_once(args.profile, args.instance_id)
        if count:
            print(f"bridge emitted {count} event(s)")
        return 0
    except Exception as exc:
        print(f"bridge failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
