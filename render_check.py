#!/usr/bin/env python3
"""Reproduce the numeric citation mix-up with local Pandoc 3 and Node 22+."""

import json
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
EX = ROOT / "examples" / "keys"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def command(*args, status=0):
    result = run(args, cwd=ROOT, capture_output=True, timeout=30, check=False)
    require(result.returncode == status, f"{args[0]} exited {result.returncode}")
    require(not result.stderr, f"{args[0]} emitted a warning or error")
    return result.stdout


def render(library, numeric):
    extra = ["--csl", EX / "numbers.csl"] if numeric else []
    return command(
        "pandoc",
        "-f",
        "markdown",
        "-t",
        "plain",
        "--wrap=none",
        "--citeproc",
        "--bibliography",
        library,
        *extra,
        EX / "manuscript.md",
    )


def main():
    old = EX / "original.json"
    new = EX / "updated.json"
    expected = json.loads((EX / "counts.json").read_bytes())
    with TemporaryDirectory(prefix="papertrail-example-") as cache:
        fixed = Path(cache, "relinked.json")
        args = ["--document", EX / "manuscript.md", "--pandoc", "--counts", "--check"]
        first = command("node", "keys.cjs", old, new, *args, "--out", fixed, status=1)
        require(
            json.loads(first) == expected, "Raw comparison differs from the fixture"
        )
        again = command("node", "keys.cjs", old, fixed, *args)
        require(json.loads(again)["sameDOI"] == 4, "Keys still need attention")
        for numeric in (True, False):
            source = render(old, numeric)
            raw = render(new, numeric)
            restored = render(fixed, numeric)
            require(source != raw, "Expected a different reference after the update")
            require(source == restored, "Restored output differs from the original")
            if numeric:
                boundary = b"\n[1] "
                require(
                    boundary in source and boundary in raw,
                    "Cannot locate reference list",
                )
                require(
                    source.split(boundary)[0] == raw.split(boundary)[0],
                    "The numbered text unexpectedly changed",
                )
        print("0 missing keys, 5 changed citations, 1 three-key cycle")
        print("Restored both numeric and author-date examples byte for byte")


if __name__ == "__main__":
    main()
