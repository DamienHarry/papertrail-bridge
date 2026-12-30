#!/usr/bin/env python3
"""Render both drafts with Pandoc 3. Use local, synthetic inputs only."""

import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent
DRAFTS = ROOT / "examples" / "drafts"
KEYS = ROOT / "examples" / "keys"


def run(*command, data=None, expect=0):
    process = subprocess.run(
        command, input=data, capture_output=True, cwd=ROOT, timeout=25
    )
    if process.returncode != expect or process.stderr:
        raise RuntimeError(f"Check failed for {command!r} ({process.returncode})")
    return process.stdout


def render(path, body_only=False):
    # All paths refer to the checked-in examples. A style that numbers in
    # order of first use hides a swap in the body, yet exposes it at the end.
    return run(
        "pandoc", "--fail-if-warnings", "-f", "markdown", "-t", "plain",
        "--wrap=none", "--citeproc", "--csl", KEYS / "numbers.csl",
        "--bibliography", KEYS / "original.json",
        *(["-M", "suppress-bibliography=true"] if body_only else []),
        data=path.read_bytes(),
    )


def verify(lang):
    def source(name, ext="md"):
        return DRAFTS / f"{name}{lang}.{ext}"

    old, new = source("before"), source("after")
    body = render(old, True)
    output, revised = render(old), render(new)
    wind, waves = b"10.0000/tide.wind", b"10.0000/tide.waves"
    if not (
        body == render(new, True)
        and b"[1, p. 8]" in body and b"[2, p. 8]" in body
        and b"10.0000" not in body
        and output.startswith(body) and revised.startswith(body)
        and output.index(wind) < output.index(waves)
        and revised.index(waves) < revised.index(wind)
    ):
        raise AssertionError("Expected equal body bytes and reversed first two entries")

    def compare(a, b, expected, updated=False, pin=False):
        for ext in ["md", "json"]:
            result = json.loads(run(
                "node", "drafts.cjs", source(a, ext), source(b, ext),
                KEYS / "original.json", *([KEYS / "updated.json"] if updated else []),
                *(["--pair", "1=1"] if pin else []), "--counts", "--check",
                *(["--pandoc"] if ext == "md" else []), expect=int(bool(expected[1])),
            ))
            actual = result["minimum"], result["maximum"], result["sameUses"]
            if actual != expected or result["paired"] != result["before"]["blocks"]:
                raise AssertionError(f"Unexpected result for {a}, {b}, {ext}: {actual}")

    compare("before", "after", (2, 2, True))
    compare("before", "rekeyed", (0, 0, True), updated=True)
    compare("copies", "revised", (1, 3, False))
    compare("copies", "revised", (1, 1, False), pin=True)
    print(f"{lang[1:] or 'en'}  {len(body)} equal body bytes, reversed entries, 8 comparisons passed")


if __name__ == "__main__":
    for suffix in ["", "-zh"]:
        verify(suffix)
