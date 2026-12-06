"""Audit recorded Crossref publication notices for a PaperTrail source inventory."""
import argparse
from datetime import date, datetime
import json
from pathlib import Path
import re

MAX_BYTES = 8_000_000
MAX_ROWS = 10_000


def doi(value):
    if not isinstance(value, str):
        raise ValueError("missing DOI")
    value = re.sub(r"^(?:https://(?:dx\.)?doi\.org/|doi:\s*)", "", value.strip(), flags=re.I)
    if len(value) > 512 or not re.fullmatch(r"10\.[0-9]{4,9}/[^\s\x00-\x1f\x7f]+", value):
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
    if not isinstance(values, list) or not 1 <= len(values) <= 3 or any(type(x) is not int for x in values):
        raise ValueError("invalid date precision")
    return date(*([*values, 1, 1][:3])).isoformat()[:{1: 4, 2: 7, 3: 10}[len(values)]]


def document_rows(key, document):
    if not isinstance(document, dict) or document.get("status") != "ok" or document.get("message-type") != "work":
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
            if not isinstance(kind, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 _-]{0,63}", kind.strip()):
                raise ValueError("invalid notice type")
            kind = re.sub(r"[ -]+", "_", kind.strip().lower())
            evidence = {"source": row.get("source"), "field": field, "response_doi": key}
            if evidence["source"] is not None and (not isinstance(evidence["source"], str) or len(evidence["source"]) > 128):
                raise ValueError("invalid notice source")
            if "record-id" in row:
                record = row["record-id"]
                if type(record) is not int and (not isinstance(record, str) or len(record) > 128):
                    raise ValueError("invalid record-id")
                evidence["record_id"] = record
            result.append(((original, notice, kind, notice_date(row)), evidence))
    return result


def audit(inventory, manifest):
    if not isinstance(inventory, dict) or not isinstance(inventory.get("sources"), dict):
        raise ValueError("expected a PaperTrail inventory with a sources object")
    if not isinstance(manifest, dict) or not isinstance(manifest.get("snapshots"), dict):
        raise ValueError("expected a manifest with a snapshots object")
    captured = manifest.get("captured_at")
    if not isinstance(captured, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?Z", captured):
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
            event = events.setdefault(identity, {"doi": original, "notice_doi": notice,
                                                "type": kind, "date": when,
                                                "in_situ": original == notice, "provenance": []})
            if evidence not in event["provenance"]:
                event["provenance"].append(evidence)

    by_doi = {}
    for event in sorted(events.values(), key=lambda e: (e["doi"], e["date"] or "", e["type"], e["notice_doi"])):
        by_doi.setdefault(event["doi"], []).append(event)

    sources = {}
    for label, row in inventory["sources"].items():
        if not re.fullmatch(r"S[1-9][0-9]*", label) or not isinstance(row, dict):
            raise ValueError("invalid inventory source record")
        try:
            key = doi(row.get("doi"))
        except ValueError:
            sources[label] = {"doi": None, "status": "invalid_doi", "events": []}
            continue
        snapshot = coverage.get(key, "no_snapshot")
        found = by_doi.get(key, [])
        status = "notices_found" if found else ("no_notice_in_snapshot" if snapshot == "recorded" else snapshot)
        sources[label] = {"doi": key, "status": status, "snapshot": snapshot, "events": found}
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
    return json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_keys)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inventory", help="inventory.json written by bridge.py")
    parser.add_argument("manifest", help="manifest containing saved Crossref /works responses")
    args = parser.parse_args()
    try:
        print(json.dumps(audit(read_json(args.inventory), read_json(args.manifest)), indent=2))
    except (OSError, ValueError, RecursionError) as exc:
        parser.exit(2, f"notices: {exc}\n")


if __name__ == "__main__":
    main()
