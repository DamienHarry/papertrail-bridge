"""Black-box regressions for the offline PaperTrail DOI notice audit.

Run with python3 -m unittest -v test_notices.py. Fixtures are synthetic;
no service credentials, real articles, external files or network are used.
"""

import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


CLI = Path(__file__).with_name("notices.py").resolve()
CAPTURED = "2026-12-06T11:12:13Z"
WORK = "10.5555/demo-work"
NOTICE = "10.5555/demo-notice"
CLEAR = "10.5555/demo-empty"
MISSING = "10.5555/demo-missing"
NULL = "10.5555/demo-null"
BAD = "10.5555/demo-bad"
MISMATCH = "10.5555/demo-mismatch"


def crossref(doi, **metadata):
    return {"status": "ok", "message-type": "work", "message": {"DOI": doi, **metadata}}


def notice(doi, kind="retraction", parts=None, source="publisher", **metadata):
    event = {"DOI": doi, "type": kind, "source": source, **metadata}
    if parts is not None:
        event["updated"] = {"date-parts": [parts]}
    return event


def inventory(**dois):
    return {"sources": {key: {"doi": value, "title": f"Fixture {key}"} for key, value in dois.items()}}


def manifest(snapshots):
    return {"captured_at": CAPTURED, "snapshots": snapshots}


def invoke(inventory_doc, manifest_doc, raw_inventory=None, raw_manifest=None):
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        inv, capture = root / "sources.json", root / "snapshots.json"
        inv.write_text(json.dumps(inventory_doc) if raw_inventory is None else raw_inventory, encoding="utf-8")
        capture.write_text(json.dumps(manifest_doc) if raw_manifest is None else raw_manifest, encoding="utf-8")
        return subprocess.run(
            [sys.executable, str(CLI), str(inv), str(capture)],
            cwd=root, capture_output=True, text=True, encoding="utf-8", timeout=15,
            check=False,
        )


class NoticeAuditTests(unittest.TestCase):
    def audit(self, inventory_doc, manifest_doc):
        run = invoke(inventory_doc, manifest_doc)
        self.assertEqual(run.returncode, 0, run.stderr)
        report = json.loads(run.stdout)
        self.assertEqual(report["captured_at"], CAPTURED)
        self.assertIn("issues", report)
        self.assertEqual(set(report["sources"]), set(inventory_doc["sources"]))
        return report

    def assert_rejected(self, inventory_doc, manifest_doc, **raw):
        run = invoke(inventory_doc, manifest_doc, **raw)
        self.assertNotEqual(run.returncode, 0, run.stdout)
        self.assertTrue(run.stderr.strip())
        self.assertNotIn("Traceback (most recent call last)", run.stderr)

    def test_reconciles_and_deduplicates_forward_reverse_and_in_situ_events(self):
        fwd = notice(NOTICE, parts=[2025, 8, 12])
        reverse = notice(WORK, parts=[2025, 8, 12], source="retraction-watch", **{"record-id": "test-1"})
        direct = notice(WORK, kind="Expression-of-Concern", parts=[2025, 2])
        report = self.audit(
            inventory(S1="https://doi.org/10.5555/DEMO-WORK", S2="doi:10.5555/demo-work"),
            manifest({
                WORK: crossref(WORK, **{"updated-by": [fwd, copy.deepcopy(fwd), direct]}),
                NOTICE: crossref(NOTICE, **{"update-to": [reverse]}),
            }),
        )
        primary, copy_of_source = (report["sources"][key] for key in ("S1", "S2"))
        self.assertEqual(primary["doi"], WORK)
        self.assertEqual(primary["status"], "notices_found")
        self.assertEqual(primary["events"], copy_of_source["events"])
        self.assertEqual(len(primary["events"]), 2)
        by_type = {event["type"]: event for event in primary["events"]}
        linked = by_type["retraction"]
        self.assertEqual(linked["notice_doi"], NOTICE)
        self.assertEqual(linked["date"], "2025-08-12")
        self.assertFalse(linked["in_situ"])
        self.assertCountEqual(
            [(entry["field"], entry["response_doi"]) for entry in linked["provenance"]],
            [("updated-by", WORK), ("update-to", NOTICE)],
        )
        in_situ = by_type["expression_of_concern"]
        self.assertTrue(in_situ["in_situ"])
        self.assertEqual(in_situ["notice_doi"], WORK)
        self.assertEqual(in_situ["date"], "2025-02")

    def test_distinguishes_empty_missing_invalid_and_bad_doi(self):
        report = self.audit(
            inventory(S1=CLEAR, S2=MISSING, S3=NULL, S4=BAD, S5=MISMATCH, S6="not a DOI"),
            manifest({
                CLEAR: crossref(CLEAR, **{"updated-by": [], "update-to": []}),
                NULL: None,
                BAD: crossref(BAD, **{"updated-by": {"not": "a list"}}),
                MISMATCH: crossref(WORK),
            }),
        )
        self.assertEqual(
            {key: source["status"] for key, source in report["sources"].items()},
            {
                "S1": "no_notice_in_snapshot",
                "S2": "no_snapshot",
                "S3": "no_snapshot",
                "S4": "invalid_snapshot",
                "S5": "invalid_snapshot",
                "S6": "invalid_doi",
            },
        )
        for key, source in report["sources"].items():
            with self.subTest(source_id=key):
                self.assertEqual(source["events"], [])
        self.assertTrue(report["issues"])

    def test_malformed_document_and_date_do_not_make_a_source_look_clear(self):
        malformed = [
            [],
            {"status": "failed", "message-type": "work", "message": {"DOI": BAD}},
            crossref(BAD, **{"updated-by": [notice(NOTICE, parts=[2025, 2, 31])]}),
            crossref(BAD, **{"updated-by": [{"type": "retraction"}]}),
        ]
        for snapshot in malformed:
            with self.subTest(snapshot=snapshot):
                report = self.audit(inventory(S1=BAD), manifest({BAD: snapshot}))
                self.assertEqual(report["sources"]["S1"]["status"], "invalid_snapshot")
                self.assertTrue(report["issues"])

    def test_good_snapshot_without_update_fields_is_not_a_clearance_claim(self):
        report = self.audit(inventory(S1=CLEAR), manifest({CLEAR: crossref(CLEAR)}))
        self.assertEqual(report["sources"]["S1"]["status"], "no_notice_in_snapshot")
        self.assertEqual(report["sources"]["S1"]["events"], [])

    def test_reverse_only_notice_is_found_without_claiming_a_work_snapshot(self):
        report = self.audit(
            inventory(S1=WORK),
            manifest({
                WORK: None,
                NOTICE: crossref(NOTICE, **{"update-to": [notice(WORK, parts=[2025])]}),
            }),
        )
        source = report["sources"]["S1"]
        self.assertEqual(source["status"], "notices_found")
        self.assertEqual(source["snapshot"], "no_snapshot")
        self.assertEqual(len(source["events"]), 1)
        self.assertEqual(source["events"][0]["date"], "2025")
        self.assertFalse(source["events"][0]["in_situ"])

    def test_duplicate_json_and_normalized_snapshot_keys_are_rejected(self):
        self.assert_rejected(
            inventory(S1=WORK),
            manifest({}),
            raw_manifest='{"captured_at":"2026-12-06T11:12:13Z","snapshots":{},"snapshots":{}}',
        )
        self.assert_rejected(
            inventory(S1=WORK),
            manifest({WORK: None, "https://doi.org/10.5555/DEMO-WORK": crossref(WORK)}),
        )

    def test_malformed_json_is_rejected_without_traceback(self):
        self.assert_rejected(inventory(S1=WORK), manifest({}), raw_manifest='{"snapshots": ')
        self.assert_rejected(inventory(S1=WORK), manifest({}), raw_inventory='{"sources": ')

    def test_malformed_top_level_fields_are_rejected_without_traceback(self):
        invalid_manifest = [
            [],
            {"captured_at": CAPTURED, "snapshots": []},
            {"captured_at": "not a timestamp", "snapshots": {}},
            {"captured_at": "2026-02-30T00:00:00Z", "snapshots": {}},
            {"captured_at": "2026-12-06T11:12:13", "snapshots": {}},
            {"captured_at": "2026-12-06T11:12:13+08:00", "snapshots": {}},
        ]
        for malformed in invalid_manifest:
            with self.subTest(manifest_doc=malformed):
                self.assert_rejected(inventory(S1=WORK), malformed)
        self.assert_rejected({"sources": []}, manifest({}))


if __name__ == "__main__":
    unittest.main()
