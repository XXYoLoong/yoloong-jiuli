#!/usr/bin/env python3
"""Capture and verify a new right-aligned WeChat outgoing bubble."""

from __future__ import annotations

import argparse
import difflib
import json
from pathlib import Path
import re
import subprocess
import sys

from PIL import Image, ImageChops


def capture(window_id: str, path: Path) -> None:
    result = subprocess.run(
        ["import", "-window", window_id, str(path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
        timeout=8,
    )
    if result.returncode != 0 or not path.is_file() or path.stat().st_size < 5000:
        raise RuntimeError(f"window capture failed: {result.stderr.strip()[:160]}")


def history_crop(image: Image.Image) -> Image.Image:
    width, height = image.size
    left = max(int(width * 0.58), 360)
    top = 62
    right = max(left + 1, width - 12)
    bottom = max(top + 1, height - 176)
    return image.convert("RGB").crop((left, top, right, bottom))


def is_green(pixel: tuple[int, int, int]) -> bool:
    red, green, blue = pixel
    return green >= 145 and green - red >= 24 and green - blue >= 34 and blue <= 190


def green_signature(image: Image.Image) -> tuple[int, list[tuple[int, int]]]:
    rows: list[int] = []
    total = 0
    for y in range(image.height):
        count = sum(1 for pixel in (image.getpixel((x, y)) for x in range(image.width)) if is_green(pixel))
        total += count
        if count >= 12:
            rows.append(y)
    segments: list[tuple[int, int]] = []
    for row in rows:
        if not segments or row > segments[-1][1] + 1:
            segments.append((row, row))
        else:
            segments[-1] = (segments[-1][0], row)
    return total, segments


def normalized(text: str) -> str:
    return "".join(re.findall(r"[\u3400-\u9fffA-Za-z0-9]+", text)).casefold()


def ocr_text(image_path: Path) -> str:
    result = subprocess.run(
        ["tesseract", str(image_path), "stdout", "-l", "chi_sim+eng", "--psm", "6"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
        timeout=20,
    )
    return result.stdout if result.returncode == 0 else ""


def text_evidence(expected: str, actual: str) -> dict[str, float | int | bool]:
    wanted = normalized(expected)
    observed = normalized(actual)
    if not wanted:
        return {"matched": False, "lcs": 0, "ratio": 0.0}
    match = difflib.SequenceMatcher(None, wanted, observed).find_longest_match()
    ratio = match.size / min(len(wanted), 24)
    threshold = min(4, len(wanted))
    return {"matched": match.size >= threshold and ratio >= 0.16, "lcs": match.size, "ratio": ratio}


def verify(window_id: str, baseline_path: Path, after_path: Path, expected: str) -> dict[str, object]:
    capture(window_id, after_path)
    with Image.open(baseline_path) as before_source, Image.open(after_path) as after_source:
        before = history_crop(before_source)
        after = history_crop(after_source)
        if before.size != after.size:
            raise RuntimeError("window geometry changed during send")
        difference = ImageChops.difference(before, after)
        changed = sum(1 for pixel in difference.getdata() if max(pixel) >= 20)
        before_green, before_segments = green_signature(before)
        after_green, after_segments = green_signature(after)
        after_crop_path = after_path.with_name(f"{after_path.stem}-right.png")
        after.save(after_crop_path)

    text = text_evidence(expected, ocr_text(after_crop_path))
    minimum_change = max(250, int(before.width * before.height * 0.002))
    visual_changed = changed >= minimum_change
    green_changed = after_green >= 120 and (
        after_segments != before_segments or abs(after_green - before_green) >= 80
    )
    verified = visual_changed and green_changed and bool(text["matched"])
    return {
        "verified": verified,
        "changedPixels": changed,
        "minimumChangedPixels": minimum_change,
        "beforeGreenPixels": before_green,
        "afterGreenPixels": after_green,
        "beforeGreenSegments": before_segments,
        "afterGreenSegments": after_segments,
        "textEvidence": text,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--window-id", required=True)
    parser.add_argument("--baseline", required=True)
    parser.add_argument("--after", default="")
    parser.add_argument("--text", default="")
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    baseline = Path(args.baseline)
    try:
        if not args.verify:
            capture(args.window_id, baseline)
            print(json.dumps({"captured": True, "bytes": baseline.stat().st_size}))
            return 0
        result = verify(args.window_id, baseline, Path(args.after), args.text)
        print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
        return 0 if result["verified"] else 75
    except Exception as exc:
        print(json.dumps({"verified": False, "error": str(exc)[:300]}), file=sys.stderr)
        return 75 if args.verify else 1


if __name__ == "__main__":
    raise SystemExit(main())
