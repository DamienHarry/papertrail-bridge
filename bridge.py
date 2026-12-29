#!/usr/bin/env python3
"""Convert a saved Deep Brain Research review to an offline Duet replay."""
from pathlib import Path
import argparse
import hashlib
import json
import re

PROVIDERS = ("deepseek", "kimi")
ID = re.compile(r"[A-Za-z][A-Za-z0-9_-]{0,39}")
CITE = re.compile(r"\[([A-Za-z][A-Za-z0-9_-]{0,39})\]")


def convert(review, field="draft"):
    if field not in ("draft", "peer_review"):
        raise ValueError("expected draft or peer_review")
    if not isinstance(review, dict):
        raise ValueError("review must be a JSON object")
    question = review.get("question")
    if not isinstance(question, str) or not question.strip():
        raise ValueError("expected a nonempty question")
    rows = review.get("sources")
    if not isinstance(rows, list) or not rows:
        raise ValueError("expected a nonempty sources array")
    corpus, inventory = {}, {}
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("each source must be an object")
        source_id, excerpt = row.get("id"), row.get("text")
        if not isinstance(source_id, str) or not ID.fullmatch(source_id):
            raise ValueError("source ID is not compatible with Duet")
        if source_id in inventory:
            raise ValueError(f"duplicate source ID: {source_id}")
        meta = {key: row.get(key, "") for key in ("title", "doi", "scope")}
        if not isinstance(excerpt, str) or any(not isinstance(v, str) for v in meta.values()):
            raise ValueError(f"expected text and bibliographic strings for {source_id}")
        has_excerpt = bool(excerpt.strip())
        if meta["scope"].strip().lower() == "metadata only" and has_excerpt:
            raise ValueError(f"metadata-only record {source_id} contains excerpt text")
        inventory[source_id] = {**meta, "has_excerpt": has_excerpt}
        if has_excerpt:
            corpus[source_id] = excerpt

    providers = review.get("responses")
    if not isinstance(providers, dict):
        raise ValueError("expected responses keyed by provider")
    replay, citations = {}, {}
    for provider in PROVIDERS:
        response = providers.get(provider)
        answer = response.get(field) if isinstance(response, dict) else None
        if not isinstance(answer, str) or not answer.strip():
            raise ValueError(f"missing {field} for {provider}")
        replay[provider] = answer
        ids = set(CITE.findall(answer))
        citations[provider] = {
            "with_excerpt": sorted(ids & corpus.keys()),
            "metadata_only": sorted((ids & inventory.keys()) - corpus.keys()),
            "unknown": sorted(ids - inventory.keys()),
        }

    packet = {"question": question, "sources": corpus} if corpus else None
    report = {
        "response_kind": field, "sources": inventory, "citations": citations,
        "quote_replay_available": bool(corpus),
        "duet_packet_sha256": (
            hashlib.sha256(json.dumps(packet, ensure_ascii=False, sort_keys=True,
                                      separators=(",", ":")).encode("utf-8")).hexdigest()
            if packet else None
        ),
    }
    return packet, replay, report


def compare_stages(drafts, critiques):
    """A critique reviews the opposite provider's draft, never its own."""
    result = {}
    for author, reviewer in zip(PROVIDERS, reversed(PROVIDERS)):
        draft = set().union(*drafts[author].values())
        critique = set().union(*critiques[reviewer].values())
        result[author] = {
            "reviewer": reviewer,
            "both": sorted(draft & critique),
            "draft_only": sorted(draft - critique),
            "critique_only": sorted(critique - draft),
        }
    return result


def counts(report):
    """A fixed-key projection. Exclude identifiers, prose, metadata and digests."""
    def projected(citations):
        return {p: {key:len(citations[p][key]) for key in ("with_excerpt", "metadata_only", "unknown")}
                for p in PROVIDERS}
    result = {"schema":"papertrail.citation-counts.v1",
              "sources":len(report["sources"]),
              "with_excerpt":sum(x["has_excerpt"] for x in report["sources"].values()),
              report["response_kind"]:projected(report["citations"])}
    if "critique_citations" in report:
        result["peer_review"] = projected(report["critique_citations"])
        result["comparison"] = {name:{key:len(row[key]) for key in ("both","draft_only","critique_only")}
                                for name,row in report["comparison"].items()}
    return result


def needs_review(report):
    for stage in (report["citations"], report.get("critique_citations",{})):
        for citations in stage.values():
            if not citations["with_excerpt"] or citations["metadata_only"] or citations["unknown"]:
                return True
    return False


def save(directory, packet, replay, report, critiques=None):
    # Serialize everything before creating the directory. Never reuse a
    # directory where a previous packet could be mistaken for this one.
    entries = {"inventory.json": report}
    if packet is not None:
        entries.update({"packet.json": packet, "replay.json": replay})
        if critiques is not None:
            entries["critique.json"] = critiques
    encoded = {name:(json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
               for name,payload in entries.items()}
    directory.mkdir(mode=0o700)
    for name, data in encoded.items():
        with (directory / name).open("xb") as stream:
            stream.write(data)


def read_review(path):
    def unique(pairs):
        data = {}
        for name, value in pairs:
            if name in data:
                raise ValueError("duplicate object key in review")
            data[name] = value
        return data

    def invalid(_value):
        raise ValueError("non-JSON constant in review")
    with path.open("rb") as stream:
        raw = stream.read(16_000_001)
    if len(raw) > 16_000_000:
        raise ValueError("review files are limited to 16 MB")
    data = json.loads(raw.decode("utf-8-sig"),object_pairs_hook=unique,parse_constant=invalid)
    json.dumps(data,ensure_ascii=False,allow_nan=False).encode("utf-8")
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("review", type=Path)
    parser.add_argument("output_directory", type=Path, nargs="?", help="new directory for replay files")
    stage = parser.add_mutually_exclusive_group()
    stage.add_argument("--critique", action="store_true", help="audit peer critiques instead of drafts")
    stage.add_argument("--both", action="store_true", help="compare each draft with the other provider's critique")
    parser.add_argument("--counts-only", action="store_true", help="print counts without writing any files")
    parser.add_argument("--check", action="store_true", help="exit 1 on unknown, metadata-only or missing citations")
    args = parser.parse_args()
    if args.counts_only == (args.output_directory is not None):
        parser.error("choose either a new output directory or --counts-only")
    try:
        review = read_review(args.review)
        packet, replay, report = convert(review, "peer_review" if args.critique else "draft")
        critiques = None
        if args.both:
            _, critiques, extra = convert(review, "peer_review")
            report["critique_citations"] = extra["citations"]
            report["comparison"] = compare_stages(report["citations"], extra["citations"])
        if args.counts_only:
            print(json.dumps(counts(report),indent=2))
        else:
            save(args.output_directory, packet, replay, report, critiques)
            if packet is None:
                print("No excerpts: inventory only. Quote replay is unavailable.")
        if args.check and needs_review(report):
            raise SystemExit(1)
    except (OSError, ValueError, RecursionError) as exc:
        parser.exit(2, f"evidence bridge: {exc}\\n")


if __name__ == "__main__":
    main()
