"""Offline snapshot comparisons and citation handoff tests."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from notices import check_detail_limit, read_json, review

ROOT = Path(__file__).resolve().parent
EX = ROOT / "examples" / "keys"
DOI = "10.0000/work"
CITE = "10.0000/corr"
INVENTORY = {"sources": {"S1": {"doi": DOI}}}
CSL = [{"id": "PRIVATE-study", "DOI": DOI, "note": "private note"}]


def snap(value, *, month=2, key=DOI):
    return {
        "captured_at": f"2026-{month:02d}-04T11:30:00Z",
        "snapshots": {key: value},
    }


def doc(*dates, reverse=False, kind="correction", raw="publisher"):
    at, target = (CITE, DOI) if reverse else (DOI, CITE)
    updates = [
        {"DOI": target, "type": kind, "source": raw, "updated": {"date-parts": [v]}}
        for v in dates
    ]
    return {
        "status": "ok",
        "message-type": "work",
        "message": {"DOI": at, ("update-to" if reverse else "updated-by"): updates},
    }


def delta(a, b):
    return review(INVENTORY, snap(b), snap(a, month=1))


class NoticeChanges(unittest.TestCase):
    def test_original_and_relinked_keys_use_their_own_doi(self):
        items = read_json(EX / "original.json")
        full, stats = review(
            items,
            read_json(EX / "notices-after.json"),
            read_json(EX / "notices-before.json"),
            csl=True,
        )
        self.assertEqual(stats, read_json(EX / "notice-counts.json"))
        self.assertEqual(full["sources"]["S2"]["citation_key"], "lin24b")
        self.assertEqual(full["sources"]["S2"]["events"][0]["type"], "retraction")
        self.assertEqual(len(full["sources"]["S2"]["events"][0]["provenance"]), 2)
        self.assertEqual(full["sources"]["S3"]["snapshot"], "no_snapshot")
        self.assertTrue(stats["review"])

    def test_unknown_prior_is_not_the_same_as_no_link_in_an_earlier_capture(self):
        for missing in (None, {}, {"status": "failed"}):
            _, counts = delta(missing, doc([2026]))
            self.assertEqual(counts["changes"]["prior_gap"], 1)
            self.assertEqual(counts["changes"]["first_observed"], 0)
            self.assertTrue(counts["review"])
        _, counts = delta(doc(), doc([2026]))
        self.assertEqual(counts["changes"]["first_observed"], 1)

    def test_loss_of_coverage_does_not_imply_that_a_notice_was_rescinded(self):
        for new, key in [
            (None, "current_gap"),
            ({}, "current_gap"),
            (doc(), "not_repeated"),
        ]:
            detailed, counts = delta(doc([2026]), new)
            self.assertEqual(counts["changes"][key], 1)
            self.assertTrue(counts["review"])
            self.assertEqual(
                detailed["comparison"]["works"][0]["relations"][0]["state"], key
            )
            self.assertEqual(counts["current"]["works_with_notices"], 0)

    def test_date_precision_change_does_not_double_count_a_relation(self):
        current = doc([2025], [2025, 10, 3], [2025, 10, 3])
        full, counts = delta(doc([]), current)
        self.assertEqual(counts["current"]["corrections"], 1)
        self.assertEqual(len(full["sources"]["S1"]["events"]), 2)
        self.assertEqual(counts["changes"]["dates_changed"], 1)
        self.assertEqual(counts["changes"]["first_observed"], 0)
        row = full["comparison"]["works"][0]["relations"][0]
        self.assertEqual(row["before"], [None])
        self.assertEqual(row["after"], ["2025", "2025-10-03"])

    def test_inverse_evidence_survives_a_missing_work_response(self):
        old = snap(doc([2026]), month=1)
        new = snap(doc([2026], reverse=True), key=CITE)
        report, counts = review(INVENTORY, new, old)
        self.assertEqual(counts["changes"]["repeated"], 1)
        self.assertEqual(counts["current"]["unavailable"], 1)
        self.assertEqual(
            report["sources"]["S1"]["events"][0]["provenance"][0]["field"], "update-to"
        )
        self.assertTrue(counts["review"])

    def test_duplicate_works_count_once_and_keep_distinct_citation_keys(self):
        refs = CSL + [{"id": "other", "DOI": "https://doi.org/" + DOI.upper()}]
        full, counts = review(refs, snap(doc([2025])), csl=True)
        self.assertEqual(
            [s["citation_key"] for s in full["sources"].values()],
            ["PRIVATE-study", "other"],
        )
        self.assertEqual(counts["sources"], 2)
        self.assertEqual(counts["works"], 1)
        self.assertEqual(counts["duplicate_works"], 1)
        self.assertEqual(counts["current"]["corrections"], 1)
        with self.assertRaises(ValueError):
            review(CSL * 2, snap(doc()), csl=True)

    def test_count_projection_contains_no_source_values_or_custom_type(self):
        _, stats = review(
            CSL,
            snap(doc([2025], kind="PRIVATE_TYPE", raw="PRIVATE_PUBLISHER")),
            csl=True,
        )
        self.assertEqual(stats["current"]["other"], 1)
        text = json.dumps(stats)
        for value in (
            "PRIVATE",
            "2026",
            "2025",
            "10.0000",
            "private note",
            "correction-notice",
        ):
            self.assertNotIn(value, text)

    def test_bad_doi_and_cardinality_do_not_pass(self):
        for x in (
            [{"id": "one"}],
            [{"id": "one", "DOI": "bad"}],
            [{"id": "one", "DOI": DOI, "doi": CITE}],
        ):
            _, stats = review(x, snap(doc()), csl=True)
            self.assertTrue(stats["review"])
            self.assertEqual(stats["invalid_dois"], 1)
        for invalid in ([], {}, None, [{}], [{"id": 1}], [{"id": "has space"}]):
            with self.assertRaises(ValueError):
                review(invalid, snap(doc()), csl=True)
        self.assertTrue(review({"sources": {}}, snap(doc()))[1]["review"])

    def test_disallow_equal_and_reversed_capture_order(self):
        for month in (2, 3):
            with self.assertRaisesRegex(ValueError, "earlier"):
                review(INVENTORY, snap(doc()), snap(doc(), month=month))
        _, stats = delta(doc(), doc())
        self.assertFalse(stats["review"])
        self.assertTrue(delta(None, doc())[1]["review"])
        self.assertTrue(delta(doc(), None)[1]["review"])

    def test_malformed_date_is_a_recorded_problem_even_for_huge_years(self):
        for when in ([10**21], [-(10**18)], [2026, 2, 29], [False], [2026, 1, 10**9]):
            report, stats = review(INVENTORY, snap(doc(when)))
            self.assertEqual(report["sources"]["S1"]["snapshot"], "invalid_snapshot")
            self.assertTrue(stats["review"])

    def test_repeated_provenance_is_bounded_for_detailed_json(self):
        current = doc(*([[2025]] * 105))
        for i, entry in enumerate(current["message"]["updated-by"]):
            entry["record-id"] = str(i)
        items = [{"id": f"k{i}", "DOI": DOI} for i in range(500)]
        full, counts = review(items, snap(current), csl=True)
        self.assertEqual(counts["current"]["corrections"], 1)
        with self.assertRaisesRegex(ValueError, "counts-only"):
            check_detail_limit(full)

    def test_cli_private_counts_exit_and_input_errors(self):
        def run(*args):
            return subprocess.run(
                [
                    sys.executable,
                    "-B",
                    ROOT / "notices.py",
                    *args,
                    "--counts-only",
                    "--check",
                    "--csl",
                ],
                check=False,
                capture_output=True,
                text=True,
                timeout=10,
            )

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            refs = path / "PRIVATE-citations.json"
            manifest = path / "PRIVATE-works.json"
            refs.write_text(json.dumps(CSL))
            manifest.write_text(json.dumps(snap(doc())))
            ok = run(refs, manifest)
            self.assertEqual(ok.returncode, 0)
            self.assertFalse(json.loads(ok.stdout)["review"])
            manifest.write_text(json.dumps(snap(doc([2026]))))
            warning = run(refs, manifest)
            self.assertEqual(warning.returncode, 1)
            self.assertTrue(json.loads(warning.stdout)["review"])
            self.assertNotIn("PRIVATE", warning.stdout + warning.stderr)
            for raw in ("null", '{"bad":NaN}', '{"bad":1e900}', "PRIVATE_invalid", "{"):
                manifest.write_text(raw)
                failed = run(refs, manifest)
                self.assertEqual(failed.returncode, 2)
                self.assertFalse(failed.stdout)
                self.assertNotIn("PRIVATE", failed.stderr)
                self.assertNotIn("Traceback", failed.stderr)


if __name__ == "__main__":
    unittest.main()
