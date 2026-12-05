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


def save(directory, packet, replay, report):
    # A fresh directory prevents an old packet being paired with a new replay.
    directory.mkdir()
    entries = {"inventory.json": report}
    if packet is not None:
        entries.update({"packet.json": packet, "replay.json": replay})
    for name, payload in entries.items():
        (directory / name).write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("review", type=Path)
    parser.add_argument("output_directory", type=Path, help="a new directory, not an existing one")
    parser.add_argument("--critique", action="store_true", help="audit peer critiques instead of drafts")
    args = parser.parse_args()
    try:
        review = json.loads(args.review.read_text(encoding="utf-8-sig"))
        packet, replay, report = convert(review, "peer_review" if args.critique else "draft")
        save(args.output_directory, packet, replay, report)
        if packet is None:
            print("No excerpts: inventory only; quote replay is unavailable.")
    except (OSError, ValueError) as exc:
        parser.exit(2, f"evidence bridge: {exc}\n")


if __name__ == "__main__":
    main()
