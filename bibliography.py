#!/usr/bin/env python3
"""Export selected PaperTrail sources from offline CSL-JSON metadata."""

import argparse
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import sys
import unicodedata

from notices import doi


MAX_BYTES = 8_000_000
MAX_ROWS = 10_000
# CSL input item types: https://github.com/citation-style-language/schema
CSL_TYPES = frozenset("""
article article-journal article-magazine article-newspaper bill book broadcast chapter
classic collection dataset document entry entry-dictionary entry-encyclopedia event
figure graphic hearing interview legal_case legislation manuscript map motion_picture
musical_score pamphlet paper-conference patent performance periodical personal_communication
post post-weblog regulation report review review-book software song speech standard thesis
treaty webpage
""".split())
TEXT_FIELDS = (
    "container-title", "container-title-short", "collection-title", "publisher",
    "publisher-place", "event-title", "event-place", "language", "genre",
    "ISBN", "ISSN",
)
NUMBER_FIELDS = ("volume", "issue", "page", "edition", "number", "collection-number")
NAME_FIELDS = ("family", "given", "literal", "suffix", "dropping-particle", "non-dropping-particle")
NAME_ROLES = ("author", "editor", "translator")
_MISSING = object()


def _unicode_text(value, what):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{what} must be a nonempty string")
    try:
        value.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise ValueError(f"{what} must contain valid Unicode") from exc
    return value


def _read_json(path):
    def unique_keys(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate JSON key")
            result[key] = value
        return result

    def reject_constant(value):
        raise ValueError(f"invalid JSON constant {value}")

    def bounded_integer(value):
        if len(value) > 20:
            raise ValueError("JSON integer exceeds supported bounds")
        return int(value)

    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError(f"{path.name}: input is larger than {MAX_BYTES} bytes")
    try:
        return json.loads(
            raw.decode("utf-8-sig"), object_pairs_hook=unique_keys,
            parse_constant=reject_constant, parse_int=bounded_integer,
        )
    except (ValueError, RecursionError) as exc:
        raise ValueError(f"{path.name}: invalid JSON: {exc}") from exc


def normalized_doi(value):
    try:
        key = doi(value)
        key.encode("utf-8")
    except (ValueError, UnicodeEncodeError):
        return None
    return key


def citation_key(normalized):
    return "doi-" + sha256(normalized.encode("utf-8")).hexdigest()[:20]


def comparable_title(value):
    normalized = unicodedata.normalize("NFKC", value)
    return " ".join(normalized.casefold().split())


def _validate_selection(bundle):
    if not isinstance(bundle, dict):
        raise ValueError("selection must be an object")
    reviews, selection = bundle.get("reviews"), bundle.get("select")
    if not isinstance(reviews, dict) or not isinstance(selection, list):
        raise ValueError("selection needs a reviews object and a select array")
    if len(reviews) > MAX_ROWS or len(selection) > MAX_ROWS:
        raise ValueError("too many reviews or selected rows")
    inventory = {}
    for review_id, review in reviews.items():
        _unicode_text(review_id, "review ID")
        if not isinstance(review, dict) or not isinstance(review.get("sources"), dict):
            raise ValueError("each review must contain a sources object")
        if len(inventory) + len(review["sources"]) > MAX_ROWS:
            raise ValueError("too many inventory sources")
        for source_id, source in review["sources"].items():
            _unicode_text(source_id, "source ID")
            if not isinstance(source, dict):
                raise ValueError("each inventory source must be an object")
            title = _unicode_text(source.get("title"), "inventory source title")
            excerpt = source.get("has_excerpt")
            if type(excerpt) is not bool:
                raise ValueError("inventory source has_excerpt must be a boolean")
            inventory[(review_id, source_id)] = (title, normalized_doi(source.get("doi")), excerpt)

    selected = []
    for row in selection:
        if not isinstance(row, dict):
            raise ValueError("each selected row must be an object")
        selected.append((
            _unicode_text(row.get("review"), "selected review ID"),
            _unicode_text(row.get("source"), "selected source ID"),
        ))
    return inventory, selected


def _pick_names(value, field):
    if not isinstance(value, list):
        raise ValueError(f"CSL {field} must be an array of name objects")
    result = []
    for name in value:
        if not isinstance(name, dict):
            raise ValueError(f"CSL {field} must be an array of name objects")
        clean = {
            key: _unicode_text(name[key], f"CSL {field}.{key}").strip()
            for key in NAME_FIELDS if name.get(key) not in (None, "")
        }
        if not any(k in clean for k in ("family", "given", "literal")):
            raise ValueError(f"CSL {field} name must have family, given or literal text")
        result.append(clean)
    return result


def _pick_issued(value):
    if isinstance(value, str):  # CSL permits a date string (EDTF).
        return _unicode_text(value, "CSL issued").strip()
    if not isinstance(value, dict):
        raise ValueError("CSL issued must be a date string or date-parts object")
    if "date-parts" not in value and "literal" in value:
        return {"literal": _unicode_text(value["literal"], "CSL issued literal").strip()}
    parts = value.get("date-parts")
    if not isinstance(parts, list) or not 1 <= len(parts) <= 2:
        raise ValueError("CSL issued date-parts must hold one or two dates")
    clean = []
    for row in parts:
        if not isinstance(row, list) or not 1 <= len(row) <= 3:
            raise ValueError("CSL issued date needs a year and optional month and day")
        numbers = []
        for part in row:
            if isinstance(part, str) and part.isascii() and part.isdecimal() and len(part) <= 4:
                part = int(part)
            if type(part) is not int:
                raise ValueError("CSL issued date-parts must be integers")
            numbers.append(part)
        if not 1 <= numbers[0] <= 9999:
            raise ValueError("CSL issued year must be in 1..9999")
        if len(numbers) >= 2 and not 1 <= numbers[1] <= 12:
            raise ValueError("CSL issued month must be in 1..12")
        if len(numbers) == 3 and not 1 <= numbers[2] <= 31:
            raise ValueError("CSL issued day must be in 1..31")
        date(*([*numbers, 1, 1][:3]))
        clean.append(numbers)
    return {"date-parts": clean}


def _pick_reference(normalized, record):
    kind = _unicode_text(record.get("type"), "CSL type").strip()
    if kind not in CSL_TYPES:
        raise ValueError("CSL type is not a supported item type")
    result = {
        "id": citation_key(normalized), "DOI": normalized,
        "title": _unicode_text(record.get("title"), "CSL title").strip(), "type": kind,
    }
    for key in TEXT_FIELDS + NUMBER_FIELDS:
        if record.get(key) in (None, ""):
            continue
        value = record[key]
        if key in NUMBER_FIELDS and type(value) is int:
            result[key] = value
        else:
            result[key] = _unicode_text(value, f"CSL {key}").strip()
    for role in NAME_ROLES:
        if record.get(role) not in (None, []):
            result[role] = _pick_names(record[role], role)
    if record.get("issued") is not None:
        result["issued"] = _pick_issued(record["issued"])
    return result


def _index_metadata(metadata):
    if not isinstance(metadata, list) or len(metadata) > MAX_ROWS:
        raise ValueError(f"metadata must be a CSL-JSON array of at most {MAX_ROWS} items")
    by_doi, owner_by_key, conflicts = {}, {}, set()
    for number, record in enumerate(metadata, 1):
        if not isinstance(record, dict):
            raise ValueError(f"metadata record {number} must be an object")
        normalized = normalized_doi(record.get("DOI"))
        if normalized is None:
            continue  # Cannot link without a valid DOI, even if the title matches.
        try:
            reference = _pick_reference(normalized, record)
        except ValueError as exc:
            raise ValueError(f"metadata record {number}: {exc}") from exc
        key = reference["id"]
        owner = owner_by_key.setdefault(key, normalized)
        if owner != normalized:
            conflicts.update((owner, normalized))
        if by_doi.setdefault(normalized, reference) != reference:
            conflicts.add(normalized)
    return by_doi, conflicts


def export_bibliography(bundle, metadata):
    """Return (CSL reference array, citation map) without file access."""
    inventory, selected = _validate_selection(bundle)
    by_doi, conflicts = _index_metadata(metadata)
    references, seen, entries = [], set(), []
    for review_id, source_id in selected:
        entry = {
            "review": review_id, "source": source_id, "doi": None,
            "key": None, "citation": None, "status": "unknown_source", "has_excerpt": None,
        }
        entries.append(entry)
        source = inventory.get((review_id, source_id), _MISSING)
        if source is _MISSING:
            continue
        title, normalized, excerpt = source
        entry.update(doi=normalized, has_excerpt=excerpt)
        if normalized is None:
            entry["status"] = "invalid_doi"
        elif normalized in conflicts:
            entry["status"] = "conflicting_metadata"
        elif normalized not in by_doi:
            entry["status"] = "missing_metadata"
        else:
            reference = by_doi[normalized]
            if comparable_title(title) != comparable_title(reference["title"]):
                entry["status"] = "title_mismatch"
                continue
            key = reference["id"]
            entry.update(key=key, citation=f"[@{key}]", status="exported")
            if normalized not in seen:
                references.append(reference)
                seen.add(normalized)
    return references, {"entries": entries}


def write_bundle(output, references, citation_map):
    data = (
        ("references.json", json.dumps(references, indent=2, ensure_ascii=False) + "\n"),
        ("citation-map.json", json.dumps(citation_map, indent=2, ensure_ascii=False) + "\n"),
    )
    output.mkdir()  # Require a new directory; do not overwrite even an empty one.
    written = []
    try:
        for name, content in data:
            path = output / name
            with path.open("x", encoding="utf-8", newline="\n") as stream:
                written.append(path)
                stream.write(content)
    except OSError:
        for path in written:
            path.unlink(missing_ok=True)
        output.rmdir()
        raise


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("selection", type=Path)
    parser.add_argument("metadata", type=Path)
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args(argv)
    try:
        references, citation_map = export_bibliography(_read_json(args.selection), _read_json(args.metadata))
        write_bundle(args.output_dir, references, citation_map)
    except (OSError, ValueError) as exc:
        print(f"{parser.prog}: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
