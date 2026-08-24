#!/usr/bin/env python3
"""Shared AT-SPI helpers for Linux WeChat automation."""

from __future__ import annotations

import hashlib
import os
import re
import sys
import time
from typing import Any, Dict, Iterable, Iterator, List, Optional, Tuple

_BACKEND: Optional[str] = None
_pyatspi = None
_Atspi = None

SYSTEM_CHAT_NAMES = {
    "file transfer",
    "weixin pay",
    "weixin team",
    "weixin user",
    "微信团队",
    "微信支付",
    "文件传输",
    "订阅号",
    "公众号",
}

BOT_MENTION_NAMES = tuple(
    name.strip()
    for name in os.environ.get(
        "PWX_BOT_MENTION_NAMES",
        "九璃喵,游龙喵,MiaoMiao,游龙喵喵",
    ).split(",")
    if name.strip()
)

UNREAD_RE = re.compile(
    r"^(?P<name>.+?)\s+(?P<count>\d+)\s+unread message\(s\)\s+(?P<preview>.+)$",
    re.I,
)
UNREAD_RE_CN = re.compile(
    r"^(?P<name>.+?)\s+(?P<count>\d+)\s*条未读(?:消息)?\s*(?P<preview>.+)$",
)
UNREAD_RE_BRACKET = re.compile(
    r"^(?P<name>.+?)\s+\[(?P<count>\d+)条\]\s*(?P<preview>.+)$",
)

GROUP_SENDER_RE = re.compile(
    r"^(?P<name>.+?)\s+(?P<sender>[^:：]{1,40})[:：]\s*(?P<msg>.+)$",
    re.I,
)
PREVIEW_SENDER_RE = re.compile(
    r"^(?P<sender>[^:：]+?[^\d:：])[:：]\s*(?P<msg>.+)$",
    re.I,
)
MENTION_PREFIX_RE = re.compile(r"^\[You were mentioned\]\s*", re.I)

TIME_SUFFIX_RE = re.compile(
    r"\s+(?:Yesterday|Today|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|\d{1,2}:\d{2}(?::\d{2})?|\d+\s+days?\s+ago)\s*$",
    re.I,
)


def stat_is_socket(path: str) -> bool:
    try:
        import stat

        return stat.S_ISSOCK(os.stat(path).st_mode)
    except Exception:
        return False


def init_atspi() -> str:
    global _BACKEND, _pyatspi, _Atspi
    if _BACKEND:
        return _BACKEND

    os.environ.setdefault("QT_ACCESSIBILITY", "1")
    os.environ.setdefault("QT_LINUX_ACCESSIBILITY_ALWAYS_ON", "1")

    display = os.environ.get("DISPLAY", ":0")
    display_num = display.lstrip(":")
    home = os.environ.get("HOME", "/var/lib/miaomiao-core")
    bus_path = os.path.join(home, ".cache", "at-spi", f"bus_{display_num}")
    if os.path.exists(bus_path) and stat_is_socket(bus_path):
        os.environ.setdefault("AT_SPI_BUS_ADDRESS", f"unix:path={bus_path}")

    try:
        import gi

        gi.require_version("Atspi", "2.0")
        from gi.repository import Atspi  # type: ignore

        Atspi.init()
        _Atspi = Atspi
        _BACKEND = "gi"
        return _BACKEND
    except Exception:
        pass

    try:
        import pyatspi  # type: ignore

        _pyatspi = pyatspi
        _BACKEND = "pyatspi"
        return _BACKEND
    except Exception as exc:
        raise RuntimeError(f"AT-SPI unavailable: {exc}") from exc


def _desktop_apps() -> Iterable[Any]:
    init_atspi()
    if _BACKEND == "pyatspi":
        desktop = _pyatspi.Registry.getDesktop(0)
        for i in range(desktop.childCount):
            yield desktop.getChildAtIndex(i)
        return
    desktop = _Atspi.get_desktop(0)
    for i in range(desktop.get_child_count()):
        yield desktop.get_child_at_index(i)


def node_name(node: Any) -> str:
    try:
        if _BACKEND == "gi":
            return (node.get_name() or "").strip()
        return (node.name or "").strip()
    except Exception:
        return ""


def node_role(node: Any) -> str:
    try:
        if _BACKEND == "pyatspi":
            return node.getRoleName() or ""
        return node.get_role_name() or ""
    except Exception:
        return ""


def node_children(node: Any) -> List[Any]:
    try:
        if _BACKEND == "pyatspi":
            return [node.getChildAtIndex(i) for i in range(node.childCount)]
        return [node.get_child_at_index(i) for i in range(node.get_child_count())]
    except Exception:
        return []


def walk(node: Any, depth: int = 0, max_depth: int = 12) -> Iterator[Tuple[int, Any, str, str]]:
    if depth > max_depth:
        return
    role = node_role(node)
    name = node_name(node)
    yield depth, node, role, name
    for child in node_children(node):
        yield from walk(child, depth + 1, max_depth)


def find_wechat_app() -> Optional[Any]:
    for app in _desktop_apps():
        name = node_name(app).lower()
        if "wechat" in name or "微信" in name or name == "weixin":
            return app
    return None


def role_matches(role: str, *candidates: str) -> bool:
    role_l = role.lower()
    return any(c.lower() in role_l for c in candidates)


def find_nodes(
    root: Any,
    *,
    role_in: Optional[Tuple[str, ...]] = None,
    name_contains: Optional[str] = None,
    name_equals: Optional[str] = None,
    max_depth: int = 14,
) -> List[Any]:
    hits: List[Any] = []
    needle = (name_contains or "").lower()
    exact = (name_equals or "").strip()
    for _, node, role, name in walk(root, max_depth=max_depth):
        if role_in and not role_matches(role, *role_in):
            continue
        if exact and name != exact:
            continue
        if needle and needle not in name.lower():
            continue
        hits.append(node)
    return hits


def find_first(
    root: Any,
    *,
    role_in: Optional[Tuple[str, ...]] = None,
    name_contains: Optional[str] = None,
    name_equals: Optional[str] = None,
    max_depth: int = 14,
) -> Optional[Any]:
    items = find_nodes(
        root,
        role_in=role_in,
        name_contains=name_contains,
        name_equals=name_equals,
        max_depth=max_depth,
    )
    return items[0] if items else None


def click_node(node: Any) -> bool:
    try:
        if _BACKEND == "pyatspi":
            action = node.queryAction()
            if action.nActions > 0:
                action.doAction(0)
                return True
            return False
        actions = node.get_n_actions()
        if actions > 0:
            node.do_action(0)
            return True
    except Exception:
        pass
    return False


def set_text_value(node: Any, text: str) -> bool:
    try:
        if _BACKEND == "pyatspi":
            text_iface = node.queryText()
            text_iface.setTextContents(text)
            return True
        from gi.repository import Atspi as GiAtspi  # type: ignore

        text_iface = node.get_text_iface()
        if text_iface:
            text_iface.set_text(0, -1, text)
            return True
    except Exception:
        pass
    return False


def collect_text_lines(node: Any, max_depth: int = 8) -> List[str]:
    lines: List[str] = []
    for _, child, role, name in walk(node, max_depth=max_depth):
        if not name:
            continue
        if role_matches(role, "text", "label", "static"):
            lines.append(name.strip())
    return lines


def sanitize_id(label: str) -> str:
    digest = hashlib.sha1(label.encode("utf-8")).hexdigest()[:16]
    return f"wx_{digest}"


def stable_message_hash(conversation_id: str, sender: str, text: str) -> str:
    key = f"{conversation_id}|{sender}|{text}".encode("utf-8")
    return hashlib.sha1(key).hexdigest()[:20]


def strip_time_suffix(text: str) -> str:
    return TIME_SUFFIX_RE.sub("", (text or "").strip()).strip()


def detect_mentioned(text: str) -> bool:
    blob = text or ""
    for name in BOT_MENTION_NAMES:
        if not name:
            continue
        if f"@{name}" in blob:
            return True
        if re.search(rf"@\s*{re.escape(name)}", blob):
            return True
    return False


def is_system_chat(contact_name: str) -> bool:
    lower = (contact_name or "").strip().lower()
    if lower in SYSTEM_CHAT_NAMES:
        return True
    return any(x in lower for x in ("weixin pay", "weixin team", "file transfer"))


def parse_preview_sender(preview: str) -> Tuple[Optional[str], str, bool]:
    """Parse group preview like '羽尔: @游龙喵 月吗' or '[You were mentioned] 羽尔: ...'."""
    raw = MENTION_PREFIX_RE.sub("", (preview or "").strip()).strip()
    if not raw:
        return None, "", False
    match = PREVIEW_SENDER_RE.match(raw)
    if not match:
        return None, strip_time_suffix(raw), False
    sender = match.group("sender").strip()
    msg = strip_time_suffix(match.group("msg").strip())
    if not sender or not msg:
        return None, strip_time_suffix(raw), False
    return sender, msg, True


def _apply_unread_match(parsed: Dict[str, Any], match: re.Match[str]) -> Dict[str, Any]:
    parsed["contact_name"] = match.group("name").strip()
    parsed["unread_count"] = int(match.group("count"))
    preview = match.group("preview").strip()
    parsed["preview_text"] = preview
    sender, msg, is_group_preview = parse_preview_sender(preview)
    if is_group_preview and sender and msg:
        parsed["is_group"] = True
        parsed["sender_name"] = sender
        parsed["message_text"] = msg
    else:
        parsed["message_text"] = strip_time_suffix(preview)
        parsed["sender_name"] = parsed["contact_name"]
    parsed["stable_key"] = sanitize_id(parsed["contact_name"])
    parsed["is_system"] = is_system_chat(parsed["contact_name"])
    parsed["mentioned"] = detect_mentioned(parsed["message_text"]) or detect_mentioned(preview)
    return parsed


def parse_chat_list_label(label: str) -> Dict[str, Any]:
    raw = (label or "").replace("\n", " ").strip()
    parsed: Dict[str, Any] = {
        "raw_label": raw,
        "contact_name": raw,
        "preview_text": raw,
        "message_text": "",
        "sender_name": "",
        "unread_count": 0,
        "is_group": False,
        "is_system": False,
        "mentioned": False,
        "stable_key": sanitize_id(raw),
    }

    if not raw:
        return parsed

    for pattern in (UNREAD_RE, UNREAD_RE_CN, UNREAD_RE_BRACKET):
        unread = pattern.match(raw)
        if unread:
            return _apply_unread_match(parsed, unread)

    group = GROUP_SENDER_RE.match(raw)
    if group:
        parsed["contact_name"] = group.group("name").strip()
        parsed["sender_name"] = group.group("sender").strip()
        msg = strip_time_suffix(group.group("msg").strip())
        parsed["message_text"] = msg
        parsed["preview_text"] = raw
        parsed["is_group"] = True
        parsed["stable_key"] = sanitize_id(parsed["contact_name"])
        parsed["is_system"] = is_system_chat(parsed["contact_name"])
        parsed["mentioned"] = detect_mentioned(raw) or detect_mentioned(msg)
        if "群" in parsed["contact_name"] or "group" in parsed["contact_name"].lower():
            parsed["is_group"] = True
        return parsed

    parsed["is_system"] = is_system_chat(raw)
    parsed["stable_key"] = sanitize_id(raw)
    return parsed


def parse_notify_body(body: str) -> Tuple[Optional[str], str]:
    body = (body or "").strip()
    if not body:
        return None, ""
    m = re.match(r"^([^:：]{1,40})[:：]\s*(.+)$", body, flags=re.S)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    return None, body


def is_time_or_noise(line: str) -> bool:
    s = line.strip()
    if not s or len(s) < 2:
        return True
    if re.fullmatch(r"\d{1,2}:\d{2}(?::\d{2})?", s):
        return True
    if re.search(r"(?i)^(yesterday|today|search|send|发送|微信|wechat)$", s):
        return True
    if re.fullmatch(r"[\W_]{1,4}", s):
        return True
    return False


def improved_diff(previous: List[str], current: List[str]) -> List[str]:
    prev = [x for x in previous if not is_time_or_noise(x)]
    cur = [x for x in current if not is_time_or_noise(x)]
    if not cur:
        return []
    if not prev:
        return [cur[-1]]
    max_k = min(len(prev), len(cur))
    for k in range(max_k, 0, -1):
        if prev[-k:] == cur[:k] and len(cur) > k:
            return cur[k:]
        if prev[-k:] == cur[-k:] and len(cur) > k:
            return cur[:-k]
    if cur[-1] == prev[-1]:
        return []
    return [cur[-1]]


def find_chats_list(app: Any) -> Optional[Any]:
    for exact in ("Chats", "聊天", "Chat"):
        node = find_first(app, role_in=("list", "tree"), name_equals=exact)
        if node:
            return node
    return (
        find_first(app, role_in=("list",), name_contains="chat")
        or find_first(app, role_in=("list",), name_contains="聊天")
        or find_first(app, role_in=("tree",), name_contains="chat")
    )


def find_messages_region(app: Any) -> Optional[Any]:
    return (
        find_first(app, role_in=("list", "panel", "section"), name_equals="Messages")
        or find_first(app, role_in=("list", "panel"), name_contains="message")
        or find_first(app, role_in=("panel",), name_contains="chat content")
    )


def chat_list_items(chats_list: Any) -> List[Tuple[Any, Dict[str, Any]]]:
    items: List[Tuple[Any, Dict[str, Any]]] = []
    for node in find_nodes(chats_list, role_in=("list item", "list-item", "item", "tree item")):
        label = node_name(node).replace("\n", " ").strip()
        if not label or is_time_or_noise(label):
            continue
        parsed = parse_chat_list_label(label)
        if parsed.get("is_system"):
            continue
        items.append((node, parsed))
    return items


def read_messages_tail(app: Any) -> List[str]:
    region = find_messages_region(app)
    if not region:
        return []
    lines = collect_text_lines(region, max_depth=12)
    return [x for x in lines if not is_time_or_noise(x)]


def names_match(a: str, b: str) -> bool:
    left = (a or "").strip().lower()
    right = (b or "").strip().lower()
    if not left or not right:
        return False
    return left == right or left in right or right in left


def names_match_exact(a: str, b: str) -> bool:
    return (a or "").strip().lower() == (b or "").strip().lower()


def open_chat(app: Any, contact_name: str, conversation_type: str = "private") -> bool:
    chats = find_chats_list(app)
    if not chats or not contact_name:
        return False
    is_group = (conversation_type or "private").strip().lower() == "group"
    candidates: List[Tuple[Any, dict, int]] = []
    for node, parsed in chat_list_items(chats):
        contact = parsed.get("contact_name") or ""
        raw_label = parsed.get("raw_label") or ""
        score = 0
        if names_match_exact(contact, contact_name):
            score = 100
        elif is_group:
            continue
        elif names_match(contact, contact_name) or names_match(raw_label, contact_name):
            score = 50
        else:
            continue
        if is_group and parsed.get("is_group"):
            score += 10
        candidates.append((node, parsed, score))
    if not candidates:
        return False
    candidates.sort(key=lambda item: item[2], reverse=True)
    for node, _parsed, score in candidates:
        if score < 100 and is_group:
            continue
        if click_node(node):
            time.sleep(0.5)
            return True
    return False


def wait_wechat_app(timeout_s: float = 20.0) -> Optional[Any]:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        app = find_wechat_app()
        if app:
            return app
        time.sleep(0.5)
    return None
