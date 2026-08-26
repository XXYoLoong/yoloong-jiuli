#!/usr/bin/env python3
"""Select a visible WeChat conversation by OCR and verify the chat title."""

from __future__ import annotations

import argparse
import csv
import os
import re
import subprocess
import tempfile
import time


def run(args: list[str], *, capture: bool = False) -> str:
    result = subprocess.run(
        args,
        check=True,
        env=os.environ,
        text=True,
        stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=20,
    )
    return result.stdout if capture else ""


def clipboard_write(value: str) -> None:
    subprocess.run(
        ["xclip", "-selection", "clipboard"],
        input=value,
        check=True,
        env=os.environ,
        text=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=10,
    )


def main_window() -> tuple[str, int, int, int, int]:
    ids = run(["xdotool", "search", "--onlyvisible", "--class", "wechat"], capture=True).split()
    candidates: list[tuple[int, str, int, int, int, int]] = []
    for wid in ids:
        try:
            output = run(["xdotool", "getwindowgeometry", "--shell", wid], capture=True)
            values = dict(line.split("=", 1) for line in output.splitlines() if "=" in line)
            x, y = int(values["X"]), int(values["Y"])
            width, height = int(values["WIDTH"]), int(values["HEIGHT"])
            if width >= 600 and height >= 500:
                candidates.append((width * height, wid, x, y, width, height))
        except (KeyError, ValueError, subprocess.SubprocessError):
            continue
    if not candidates:
        raise RuntimeError("visible WeChat main window not found")
    _, wid, x, y, width, height = max(candidates)
    return wid, x, y, width, height


def normalized(value: str) -> str:
    return "".join(value.split()).casefold()


def find_target(tsv: str, target: str) -> tuple[int, int]:
    lines: dict[tuple[str, str, str], list[dict[str, str]]] = {}
    for row in csv.DictReader(tsv.splitlines(), delimiter="\t"):
        text = normalized(row.get("text", ""))
        try:
            confidence = float(row.get("conf", "-1"))
        except ValueError:
            confidence = -1
        # Mixed Chinese/Latin contact rows can receive very low confidence
        # even when the bounding box and glyphs are correct. Structural TSV
        # rows use -1; keep every real word for exact normalized matching.
        if not text or confidence < 0:
            continue
        key = (row.get("block_num", ""), row.get("par_num", ""), row.get("line_num", ""))
        row["normalized"] = text
        lines.setdefault(key, []).append(row)

    wanted = normalized(target)
    matches: list[tuple[int, int, int]] = []
    for words in lines.values():
        words.sort(key=lambda row: int(row["left"]))
        joined = "".join(row["normalized"] for row in words)
        start = joined.find(wanted)
        if start < 0:
            continue
        end = start + len(wanted)
        cursor = 0
        matched = []
        for row in words:
            token_end = cursor + len(row["normalized"])
            if cursor < end and token_end > start:
                matched.append(row)
            cursor = token_end
        if not matched:
            continue
        left = min(int(row["left"]) for row in matched)
        top = min(int(row["top"]) for row in matched)
        right = max(int(row["left"]) + int(row["width"]) for row in matched)
        bottom = max(int(row["top"]) + int(row["height"]) for row in matched)
        # Prefer the chat-name header line (name + right-aligned clock) over
        # the same word appearing inside another row's message preview.
        score = 0
        if start == 0:
            score += 100
        if re.search(r"(?:[01]?\d|2[0-3]):[0-5]\d$", joined):
            score += 80
        score -= max(0, len(joined) - len(wanted))
        matches.append((score, (left + right) // 2, (top + bottom) // 2))
    if matches:
        _score, x, y = max(matches)
        return x, y
    raise RuntimeError(f"conversation not visible: {target}")


def ocr(path: str, psm: str) -> str:
    return run(
        ["tesseract", path, "stdout", "-l", "chi_sim+eng", "--psm", psm, "tsv"],
        capture=True,
    )


def verify_selected_title(
    target: str,
    root: str,
    title: str,
    win_x: int,
    win_y: int,
    width: int,
) -> None:
    run(["import", "-window", "root", root])
    title_x = win_x + min(290, width // 3)
    title_y = win_y + 18
    title_width = min(520, max(240, width - (title_x - win_x) - 24))
    title_height = 44
    run([
        "convert", root,
        "-crop", f"{title_width}x{title_height}+{title_x}+{title_y}", "+repage",
        "-resize", "300%", "-colorspace", "Gray", "-contrast-stretch", "1%x1%",
        title,
    ])
    title_text = "".join((
        normalized(run(
            ["tesseract", title, "stdout", "-l", "eng", "--psm", "7"],
            capture=True,
        )),
        normalized(run(
            ["tesseract", title, "stdout", "-l", "chi_sim+eng", "--psm", "7"],
            capture=True,
        )),
    ))
    if normalized(target) not in title_text:
        raise RuntimeError(f"selected title mismatch: wanted={target} actual={title_text}")


def select_visible_chat(target: str) -> None:
    wid, win_x, win_y, width, height = main_window()
    crop_x, crop_y = win_x + 64, win_y + 50
    crop_width = min(240, max(180, width // 3))
    crop_height = min(430, height - 70)

    with tempfile.TemporaryDirectory(prefix="jiuli-wechat-ocr-") as temp_dir:
        root = os.path.join(temp_dir, "root.png")
        chat_list = os.path.join(temp_dir, "chat-list.png")
        title = os.path.join(temp_dir, "title.png")
        visible_error: Exception | None = None
        try:
            run(["import", "-window", "root", root])
            run([
                "convert", root,
                "-crop", f"{crop_width}x{crop_height}+{crop_x}+{crop_y}", "+repage",
                "-resize", "300%", "-colorspace", "Gray", "-contrast-stretch", "1%x1%",
                chat_list,
            ])
            scaled_x, scaled_y = find_target(ocr(chat_list, "6"), target)
            click_x = crop_x + round(scaled_x / 3)
            click_y = crop_y + round(scaled_y / 3)
            run(["xdotool", "windowfocus", wid])
            run(["xdotool", "mousemove", "--sync", str(click_x), str(click_y)])
            run(["xdotool", "click", "1"])
            time.sleep(0.8)
            verify_selected_title(target, root, title, win_x, win_y, width)
            return
        except (RuntimeError, subprocess.SubprocessError) as exc:
            visible_error = exc

        # If the target text appeared inside another row's preview, use
        # WeChat's own exact search result and verify the resulting title.
        run(["xdotool", "key", "Escape"])
        time.sleep(0.15)
        run(["xdotool", "key", "Escape"])
        run(["xdotool", "windowfocus", wid])
        run(["xdotool", "key", "--window", wid, "--clearmodifiers", "ctrl+f"])
        time.sleep(0.2)
        run(["xdotool", "key", "--window", wid, "--clearmodifiers", "ctrl+a"])
        clipboard_write(target)
        run(["xdotool", "key", "--window", wid, "--clearmodifiers", "ctrl+v"])
        time.sleep(0.8)
        run(["xdotool", "mousemove", "--sync", str(win_x + 160), str(win_y + 130)])
        run(["xdotool", "click", "1"])
        time.sleep(0.8)
        try:
            verify_selected_title(target, root, title, win_x, win_y, width)
        except RuntimeError as exc:
            raise RuntimeError(f"{exc}; visible selection failed: {visible_error}") from exc


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--display", default=os.environ.get("DISPLAY", ":90"))
    parser.add_argument("--to-name", required=True)
    args = parser.parse_args()
    os.environ["DISPLAY"] = args.display
    select_visible_chat(args.to_name.strip())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
