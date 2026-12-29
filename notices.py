"""Audit recorded Crossref publication notices for a PaperTrail source inventory."""

import argparse
import json
import math
import re
from collections import Counter, defaultdict
from datetime import date, datetime
from pathlib import Path

MAX_BYTES = 8_000_000
MAX_ROWS = 10_000


def doi(value):
    if not isinstance(value, str):
        raise ValueError("missing DOI")
    value = re.sub(
        r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", value.strip(), flags=re.I
    )
    if len(value) > 512 or not re.fullmatch(
        r"10\.[0-9]{4,9}/[^\s\x00-\x1f\x7f-\x9f\ud800-\udfff]+", value
    ):
        raise ValueError("unrecognized DOI")
    return value.lower()


def notice_date(row):
    updated = row.get("updated")
    if updated is None:
        return None
    if not isinstance(updated, dict):
        raise ValueError("invalid notice date")
    parts = updated.get("date-parts", [])
    if not isinstance(parts, list) or len(parts) > 1:
        raise ValueError("invalid date-parts")
    if not parts or parts == [[]]:
        return None
    values = parts[0]
    if (
        not isinstance(values, list)
        or not 1 <= len(values) <= 3
        or any(type(x) is not int for x in values)
    ):
        raise ValueError("invalid date precision")
    if any(abs(x) > 9999 for x in values):
        raise ValueError("notice date component outside supported bounds")
    return date(*([*values, 1, 1][:3])).isoformat()[: {1: 4, 2: 7, 3: 10}[len(values)]]


def document_rows(key, document):
    if (
        not isinstance(document, dict)
        or document.get("status") != "ok"
        or document.get("message-type") != "work"
    ):
        raise ValueError("expected a Crossref work response")
    work = document.get("message")
    if not isinstance(work, dict) or doi(work.get("DOI")) != key:
        raise ValueError("response DOI does not match manifest DOI")
    result = []
    for field in ("updated-by", "update-to"):
        rows = work.get(field, [])
        if not isinstance(rows, list) or len(rows) > MAX_ROWS:
            raise ValueError(f"invalid {field} field")
        for row in rows:
            if not isinstance(row, dict):
                raise ValueError(f"invalid {field} record")
            other = doi(row.get("DOI"))
            original, notice = (key, other) if field == "updated-by" else (other, key)
            kind = row.get("type")
            if not isinstance(kind, str) or not re.fullmatch(
                r"[A-Za-z0-9][A-Za-z0-9 _-]{0,63}", kind.strip()
            ):
                raise ValueError("invalid notice type")
            kind = re.sub(r"[ -]+", "_", kind.strip().lower())
            evidence = {
                "source": row.get("source"),
                "field": field,
                "response_doi": key,
            }
            if evidence["source"] is not None and (
                not isinstance(evidence["source"], str) or len(evidence["source"]) > 128
            ):
                raise ValueError("invalid notice source")
            if "record-id" in row:
                record = row["record-id"]
                if type(record) is not int and (
                    not isinstance(record, str) or len(record) > 128
                ):
                    raise ValueError("invalid record-id")
                evidence["record_id"] = record
            result.append(((original, notice, kind, notice_date(row)), evidence))
    return result


def audit(inventory, manifest):
    if not isinstance(inventory, dict) or not isinstance(
        inventory.get("sources"), dict
    ):
        raise ValueError("expected a PaperTrail inventory with a sources object")
    if not isinstance(manifest, dict) or not isinstance(
        manifest.get("snapshots"), dict
    ):
        raise ValueError("expected a manifest with a snapshots object")
    captured = manifest.get("captured_at")
    if not isinstance(captured, str) or not re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?Z",
        captured,
    ):
        raise ValueError("captured_at must be a UTC RFC3339 timestamp")
    datetime.fromisoformat(captured[:-1] + "+00:00")
    if max(len(manifest["snapshots"]), len(inventory["sources"])) > MAX_ROWS:
        raise ValueError("too many snapshots or sources")
    snapshots = {}
    for raw, document in manifest["snapshots"].items():
        key = doi(raw)
        if key in snapshots:
            raise ValueError("duplicate normalized snapshot DOI")
        snapshots[key] = document

    issues, coverage, events = [], {}, {}
    seen = defaultdict(set)
    for key, document in sorted(snapshots.items()):
        if document is None:
            continue
        try:
            rows = document_rows(key, document)
        except ValueError as exc:
            issues.append({"doi": key, "reason": str(exc)})
            coverage[key] = "invalid_snapshot"
            continue
        coverage[key] = "recorded"
        for identity, evidence in rows:
            original, notice, kind, when = identity
            event = events.setdefault(
                identity,
                {
                    "doi": original,
                    "notice_doi": notice,
                    "type": kind,
                    "date": when,
                    "in_situ": original == notice,
                    "provenance": [],
                },
            )
            marker = tuple(evidence.items())
            if marker not in seen[identity]:
                seen[identity].add(marker)
                event["provenance"].append(evidence)

    by_doi = {}
    for event in sorted(
        events.values(),
        key=lambda e: (e["doi"], e["date"] or "", e["type"], e["notice_doi"]),
    ):
        by_doi.setdefault(event["doi"], []).append(event)

    sources = {}
    for label, row in inventory["sources"].items():
        if (
            not isinstance(label, str)
            or not re.fullmatch(r"S[1-9][0-9]*", label)
            or not isinstance(row, dict)
        ):
            raise ValueError("invalid inventory source record")
        try:
            key = doi(row.get("doi"))
        except ValueError:
            sources[label] = {"doi": None, "status": "invalid_doi", "events": []}
            continue
        snapshot = coverage.get(key, "no_snapshot")
        found = by_doi.get(key, [])
        status = (
            "notices_found"
            if found
            else ("no_notice_in_snapshot" if snapshot == "recorded" else snapshot)
        )
        sources[label] = {
            "doi": key,
            "status": status,
            "snapshot": snapshot,
            "events": found,
        }
    return {"captured_at": captured, "sources": sources, "issues": issues}


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON object key")
        result[key] = value
    return result


def read_json(path):
    with Path(path).open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("input exceeds the 8 MB limit")

    def constant(_):
        raise ValueError("non-finite JSON number")

    def bounded_float(text):
        value = float(text)
        if not math.isfinite(value):
            constant(text)
        return value

    def bounded_integer(text):
        if len(text) > 24:
            raise ValueError("JSON number exceeds supported precision")
        return int(text)

    return json.loads(
        raw.decode("utf-8-sig"),
        object_pairs_hook=unique_keys,
        parse_int=bounded_integer,
        parse_float=bounded_float,
        parse_constant=constant,
    )


def from_csl(data):
    """Keep row order and identifiers. No URLs, article bodies or contributor data."""
    if not isinstance(data, list) or not 1 <= len(data) <= MAX_ROWS:
        raise ValueError("expected a nonempty CSL array of at most 10,000 entries")
    keys, sources = {}, {}
    for pos, item in enumerate(data, 1):
        key = item.get("id") if isinstance(item, dict) else None
        if not isinstance(key, str) or not re.fullmatch(
            r"[^\s\x00-\x1f\x7f-\x9f\ud800-\udfff]{1,256}", key
        ):
            raise ValueError("invalid CSL ID")
        if key in keys:
            raise ValueError("duplicate CSL ID")
        label = "S" + str(pos)
        keys[key] = label
        sources[label] = {"doi": item.get("DOI") if "doi" not in item else None}
    return {"sources": sources}, keys


def work_index(report):
    # Multiple citation keys can point at one DOI. Count works and notice
    # relationships once, while retaining the citation labels in the report.
    return {item["doi"]: item for item in report["sources"].values() if item["doi"]}


def groups(item):
    dates = defaultdict(set)
    for event in item["events"]:
        dates[(event["notice_doi"], event["type"])].add(event["date"])
    return dates


def snapshot_summary(report):
    works = work_index(report)
    links = Counter()
    coverage = Counter()
    for item in works.values():
        coverage[item["snapshot"]] += 1
        for _, kind in groups(item):
            links[
                kind
                if kind in {"correction", "expression_of_concern", "retraction"}
                else "other"
            ] += 1
    return {
        "recorded": coverage["recorded"],
        "unavailable": coverage["no_snapshot"],
        "invalid": coverage["invalid_snapshot"],
        "issues": len(report["issues"]),
        "works_with_notices": sum(bool(row["events"]) for row in works.values()),
        "corrections": links["correction"],
        "concerns": links["expression_of_concern"],
        "retractions": links["retraction"],
        "other": links["other"],
    }


CHANGES = (
    "first_observed",
    "prior_gap",
    "not_repeated",
    "current_gap",
    "dates_changed",
    "repeated",
)


def compare(old, current):
    """Compare recorded evidence without assigning an event to the interval."""

    def when(report):
        return datetime.fromisoformat(report["captured_at"][:-1] + "+00:00")

    if when(old) >= when(current):
        raise ValueError("the baseline must have an earlier captured_at timestamp")
    before, now = work_index(old), work_index(current)
    if set(before) != set(now):
        raise ValueError("compare both snapshots against the same inventory")
    counts = dict.fromkeys(CHANGES, 0)
    changes = []
    for work in sorted(before):
        a, b = before[work], now[work]
        start, end = a["snapshot"], b["snapshot"]
        earlier, later = groups(a), groups(b)
        rows = []
        for relation in sorted(set(earlier) | set(later)):
            notice, kind = relation
            left, right = earlier.get(relation, set()), later.get(relation, set())
            if not left:
                status = "first_observed" if start == "recorded" else "prior_gap"
            elif not right:
                status = "not_repeated" if end == "recorded" else "current_gap"
            elif left != right:
                status = "dates_changed"
            else:
                status = "repeated"
            counts[status] += 1
            rows.append(
                {
                    "type": kind,
                    "notice_doi": notice,
                    "state": status,
                    "before": sorted(left, key=lambda x: x or ""),
                    "after": sorted(right, key=lambda x: x or ""),
                }
            )
        if rows or start != end:
            changes.append(
                {
                    "doi": work,
                    "before_snapshot": start,
                    "after_snapshot": end,
                    "relations": rows,
                }
            )
    return {
        "captured_at": old["captured_at"],
        "issues": old["issues"],
        "works": changes,
    }, counts


def review(inventory, manifest, before=None, *, csl=False):
    keys = {}
    if csl:
        inventory, keys = from_csl(inventory)
    result = audit(inventory, manifest)
    for ident, label in keys.items():
        result["sources"][label]["citation_key"] = ident
    sources = result["sources"]
    unique = len(work_index(result))
    invalid = sum(s["doi"] is None for s in sources.values())
    stats = {
        "schema": "papertrail.notices.counts.v1",
        "scope": "csl" if csl else "inventory",
        "sources": len(sources),
        "works": unique,
        "invalid_dois": invalid,
        "duplicate_works": len(sources) - invalid - unique,
        "current": snapshot_summary(result),
        "earlier": None,
        "changes": None,
    }
    if before is not None:
        baseline = audit(inventory, before)
        result["comparison"], stats["changes"] = compare(baseline, result)
        stats["earlier"] = snapshot_summary(baseline)
    attention = not unique or invalid > 0
    for snapshot in (stats["current"], stats["earlier"]):
        if snapshot and (
            snapshot["recorded"] != unique
            or snapshot["issues"]
            or snapshot["works_with_notices"]
        ):
            attention = True
    stats["review"] = attention
    return result, stats


def check_detail_limit(result):
    # One event list may otherwise be repeated thousands of times in JSON
    # when several records cite the same DOI. Counts remain available.
    weights = {}
    total = 0
    for source in result["sources"].values():
        key = source["doi"]
        if key not in weights:
            weights[key] = sum(1 + len(item["provenance"]) for item in source["events"])
        total += weights[key]
        if total > 50000:
            raise ValueError(
                "too many repeated event details, use --counts-only or a smaller inventory"
            )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "inventory", help="inventory.json written by bridge.py or CSL JSON with --csl"
    )
    parser.add_argument(
        "manifest", help="manifest containing saved Crossref /works responses"
    )
    parser.add_argument(
        "--csl",
        action="store_true",
        help="check citation IDs and DOIs in a CSL JSON bibliography",
    )
    parser.add_argument(
        "--before", help="compare an earlier capture against the same works"
    )
    parser.add_argument(
        "--counts-only",
        action="store_true",
        help="omit all IDs, dates, types outside the standard categories and provenance",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="exit 1 for notices or incomplete evidence in either capture",
    )
    args = parser.parse_args()
    try:
        baseline = read_json(args.before) if args.before is not None else None
        if args.before is not None and baseline is None:
            raise ValueError("invalid baseline")
        report, stats = review(
            read_json(args.inventory), read_json(args.manifest), baseline, csl=args.csl
        )
        if not args.counts_only:
            check_detail_limit(report)
        if args.check or args.csl or baseline is not None:
            report["summary"] = stats
        print(json.dumps(stats if args.counts_only else report, indent=2))
        return int(args.check and stats["review"])
    except (OSError, ValueError, OverflowError, RecursionError) as exc:
        if args.counts_only:
            parser.exit(
                2, "notices: check the input files, date order and supported limits\n"
            )
        parser.exit(2, f"notices: {exc}\n")


if __name__ == "__main__":
    raise SystemExit(main())
