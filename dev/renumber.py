#!/usr/bin/env python3
"""Generate small manuscripts and count genuinely invisible source swaps.

Only synthetic bibliographies and statements are used. Requires Node 22+,
Python 3.10+ and Pandoc 3. Run from any directory. Outputs stay in a private
temporary directory and all JSON is compared to an independent assignment.
"""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import random
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
STYLE = ROOT / "examples/keys/numbers.csl"


def call(*args, data=None, code=0):
    p = subprocess.run(args, input=data, capture_output=True, timeout=35, cwd=ROOT)
    if p.returncode != code or p.stderr:
        raise RuntimeError(f"{args[0]} failed or emitted warnings")
    return p.stdout


def trial(seed):
    rng = random.Random(543130 + seed)
    n = 4 + seed % 13
    keys = [f"bay{i}" for i in range(n)]
    refs = [
        {
            "id": keys[i], "type": "article-journal",
            "DOI": f"10.0000/fictitious.{seed}.{i}", "title": f"Measurement {i}",
            "author": [{"family": f"Researcher{chr(65+i)}", "given": "Jia"}],
            "issued": {"date-parts": [[2003+i]]},
            "container-title": "Synthetic measurements",
        }
        for i in range(n)
    ]
    # Every source appears once. The first-use numbering is identical under
    # *every* permutation. Vary the number of sources within each claim.
    original = list(range(n))
    revised = original[:]
    while revised == original:
        rng.shuffle(revised)
    pieces = []
    pos = 0
    while pos < n:
        stop = min(pos + rng.choice([1, 1, 1, 2, 3]), n)
        pieces.append((pos, stop))
        pos = stop

    def paragraph(pair, order, replace=False):
        left, right = pair
        claim = f"Reading **{left+1}**" if seed % 2 else f"第 **{left+1}** 次观测"
        ids = ["@" + ("new" if replace else "") + keys[order[i]]
               + f", p. {i+3}" for i in range(left, right)]
        return claim + " [" + "; ".join(ids) + "]."

    def document(order):
        return "\n\n".join(paragraph(pair, order) for pair in pieces).encode()

    def save(where, name, values):
        path = where / (name + ".json")
        path.write_text(json.dumps(values), encoding="utf8")
        return path

    def draft(where, name, body):
        raw = call("pandoc", "--sandbox", "--fail-if-warnings", "-f", "markdown",
                   "-t", "json", data=body)
        return save(where, name, json.loads(raw))

    def render(body, library, numeric):
        style = ["--csl", STYLE] if numeric else []
        return call("pandoc", "--fail-if-warnings", "-f", "markdown", "-t", "plain",
                    "--wrap=none", "--citeproc", "--bibliography", library,
                    "-M", "suppress-bibliography=true", *style, data=body)

    with TemporaryDirectory() as tmp:
        base = Path(tmp)
        lib = save(base, "library", refs)
        next_lib = save(base, "changed", [{**r, "id": "new" + r["id"]} for r in reversed(refs)])
        a, b = document(original), document(revised)
        if render(a, lib, True) != render(b, lib, True):
            raise AssertionError(f"Seed {seed} did not preserve printed numbers")
        author_changed = int(render(a, lib, False) != render(b, lib, False))
        old = draft(base, "A", a)
        new = draft(base, "B", b)
        shuffled = pieces[:]
        rng.shuffle(shuffled)
        relabeled = draft(base, "C", "\n\n".join(
            paragraph(pair, original, replace=True) for pair in shuffled
        ).encode())
        changed = [i+1 for i, (s, e) in enumerate(pieces) if original[s:e] != revised[s:e]]
        report = json.loads(call(
            "node", "drafts.cjs", old, new, lib, "--details", "--check", code=1
        ))
        if not (
            report["sameUses"] is True and report["minimum"] == report["maximum"] == len(changed)
            and report["paired"] == len(pieces)
        ):
            raise AssertionError(f"Unexpected counts at seed {seed}")
        for side in ("fewest", "most"):
            seen = [row["before"] for row in report[side] if row["status"] == "source"]
            if seen != changed:
                raise AssertionError(f"Wrong positions at seed {seed}")
        control = json.loads(call(
            "node", "drafts.cjs", old, relabeled, lib, next_lib, "--details", "--check"
        ))
        if control["review"] or any(
            row["status"] != "renamed" or row["after"] != 1 + shuffled.index(pieces[i])
            for i, row in enumerate(control["fewest"])
        ):
            raise AssertionError(f"Renaming control failed at seed {seed}")
        return n, len(pieces), len(changed), author_changed


if __name__ == "__main__":
    runs = int(sys.argv[1]) if len(sys.argv) == 2 else 12
    if not 1 <= runs <= 1000:
        raise SystemExit("Pass the number of trials, 1 to 1000")
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(trial, range(runs)))
    fields = ("uses", "blocks", "changed", "author_date_bodies_changed")
    totals = dict(zip(fields, map(sum, zip(*results))))
    print(json.dumps({"trials": runs, "numeric_bodies_equal": runs, "controls": runs, **totals}))
