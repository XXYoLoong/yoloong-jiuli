#!/usr/bin/env python3
"""Dump Linux WeChat AT-SPI UI tree for diagnostics."""

from __future__ import annotations

import argparse
import json
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from atspi_client import (  # noqa: E402
    find_first,
    find_nodes,
    find_wechat_app,
    init_atspi,
    node_children,
    node_name,
    node_role,
    wait_wechat_app,
    walk,
)


def node_to_dict(node, depth=0, max_depth=10):
    role = node_role(node)
    name = node_name(node)
    children = []
    if depth < max_depth:
        for child in node_children(node):
            children.append(node_to_dict(child, depth + 1, max_depth))
    return {"role": role, "name": name, "children": children}


def print_tree(node, depth=0, max_depth=12, role_filter=None):
    role = node_role(node)
    name = node_name(node)
    if role_filter and role.lower() not in role_filter:
        pass
    else:
        label = name.replace("\n", " ")[:120]
        print(f"{'  ' * depth}{role}: {label}")
    if depth >= max_depth:
        return
    for child in node_children(node):
        print_tree(child, depth + 1, max_depth, role_filter)


def main() -> int:
    parser = argparse.ArgumentParser(description="Dump WeChat AT-SPI UI tree")
    parser.add_argument("--display", default=os.environ.get("DISPLAY", ":90"))
    parser.add_argument("--wait", type=float, default=15.0)
    parser.add_argument("--max-depth", type=int, default=12)
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--focus", choices=["all", "chats", "messages"], default="all")
    args = parser.parse_args()

    os.environ["DISPLAY"] = args.display
    try:
        backend = init_atspi()
    except RuntimeError as exc:
        print(f"AT-SPI init failed: {exc}", file=sys.stderr)
        return 2

    app = wait_wechat_app(args.wait)
    if not app:
        print("WeChat application not found via AT-SPI", file=sys.stderr)
        return 1

    print(f"# backend={backend} display={args.display} app={node_name(app)!r}")

    if args.json:
        print(json.dumps(node_to_dict(app, max_depth=args.max_depth), ensure_ascii=False, indent=2))
        return 0

    if args.focus == "chats":
        chats = find_first(app, role_in=("list",), name_equals="Chats") or find_first(
            app, role_in=("list",), name_contains="chat"
        )
        if chats:
            print("## Chats")
            print_tree(chats, max_depth=args.max_depth)
        else:
            print("Chats list not found", file=sys.stderr)
            items = find_nodes(app, role_in=("list item", "list-item", "item"))
            print(f"## fallback list-items ({len(items)})")
            for item in items[:30]:
                print(f"  - {node_name(item)!r}")
        return 0

    if args.focus == "messages":
        messages = find_first(app, role_in=("list", "panel"), name_contains="message")
        if messages:
            print("## Messages")
            print_tree(messages, max_depth=args.max_depth)
        else:
            print("Messages region not found", file=sys.stderr)
        return 0

    print("## Full tree")
    print_tree(app, max_depth=args.max_depth)
    chats = find_first(app, role_in=("list",), name_equals="Chats")
    messages = find_first(app, role_in=("list", "panel"), name_contains="message")
    send_btn = find_first(app, role_in=("push button", "button"), name_contains="send")
    send_label = repr(node_name(send_btn)) if send_btn else "missing"
    print("\n## Highlights")
    print(f"Chats: {'found' if chats else 'missing'}")
    print(f"Messages: {'found' if messages else 'missing'}")
    print(f"Send: {send_label}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
