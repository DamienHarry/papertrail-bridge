"""Offline black-box regression tests for `bibliography.py`."""

import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


CLI = Path(__file__).with_name("bibliography.py").resolve()
ALPHA = "10.5555/paper-a"
BETA = "10.5555/paper-b"
UNKNOWN = "10.5555/no-snapshot"
WRONG = "10.5555/wrong-title"
CONFLICT = "10.5555/conflicting"


def index_source(doi, title, has_excerpt=False):
    return {"doi": doi, "title": title, "has_excerpt": has_excerpt}


def metadata(doi, title, **fields):
    return {"DOI": doi, "title": title, "type": "article-journal", **fields}


def selection(reviews, *picks):
    return {
        "reviews": {name: {"sources": sources} for name, sources in reviews.items()},
        "select": [{"review": review, "source": label} for review, label in picks],
    }


def key_for(normalized_doi):
    return "doi-" + hashlib.sha256(normalized_doi.encode("utf-8")).hexdigest()[:20]


class BibliographyCliTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.output = self.root / "output"

    def invoke(self, request, records):
        select = self.root / "selection.json"
        csl = self.root / "metadata.json"
        write_json(select, request)
        write_json(csl, records)
        return subprocess.run(
            [sys.executable, str(CLI), str(select), str(csl), str(self.output)],
            cwd=self.root, capture_output=True, encoding="utf-8", timeout=15, check=False,
        )

    def export(self, request, records):
        run = self.invoke(request, records)
        self.assertEqual(run.returncode, 0, run.stderr)
        references = json.loads((self.output / "references.json").read_text(encoding="utf-8"))
        citation_map = json.loads((self.output / "citation-map.json").read_text(encoding="utf-8"))
        return references, citation_map["entries"]

    def assert_rejected(self, request, records):
        run = self.invoke(request, records)
        self.assertNotEqual(run.returncode, 0, run.stdout)
        self.assertTrue(run.stderr.strip())
        self.assertNotIn("Traceback (most recent call last)", run.stderr)

    def test_same_doi_deduplicates_across_reviews_but_distinct_dois_with_same_sid_do_not(self):
        alpha_title, beta_title = "Test α: population layout", "Test β: a distinct work"
        request = selection(
            {
                "A": {"S1": index_source("https://doi.org/10.5555/PAPER-A", alpha_title, True)},
                "B": {
                    "S1": index_source(BETA, beta_title, False),
                    "S2": index_source("doi:10.5555/Paper-A", alpha_title, False),
                },
            },
            ("A", "S1"), ("B", "S1"), ("B", "S2"),
        )
        alpha = metadata(
            "10.5555/PAPER-A", alpha_title,
            author=[{"family": "李", "given": "明"}],
            issued={"date-parts": [[2025, 4]]},
            abstract="EXCLUDED ABSTRACT CONTENT",
            note="EXCLUDED NOTE CONTENT",
        )
        beta = metadata(BETA, beta_title)
        references, entries = self.export(request, [beta, alpha])

        self.assertIsInstance(references, list)
        by_key = {ref["id"]: ref for ref in references}
        a, b = key_for(ALPHA), key_for(BETA)
        self.assertEqual(len(references), 2)
        self.assertEqual(set(by_key), {a, b})
        self.assertEqual(by_key[a]["DOI"], ALPHA)
        self.assertEqual(by_key[b]["DOI"], BETA)
        self.assertEqual(by_key[a]["author"], alpha["author"])
        self.assertEqual(by_key[a]["issued"], alpha["issued"])
        self.assertNotIn("abstract", by_key[a])
        self.assertNotIn("note", by_key[a])
        self.assertNotIn("EXCLUDED", json.dumps([references, entries]))

        self.assertEqual(len(entries), 3)
        by_source = {(row["review"], row["source"]): row for row in entries}
        expected = [
            (("A", "S1"), ALPHA, a, True),
            (("B", "S1"), BETA, b, False),
            (("B", "S2"), ALPHA, a, False),
        ]
        self.assertEqual([(row["review"], row["source"]) for row in entries], [item[0] for item in expected])
        for label, doi, key, has_excerpt in expected:
            with self.subTest(review_and_sid=label):
                row = by_source[label]
                self.assertEqual(row["status"], "exported")
                self.assertEqual(row["doi"], doi)
                self.assertEqual(row["key"], key)
                self.assertEqual(row["citation"], "[@"+key+"]")
                self.assertIs(row["has_excerpt"], has_excerpt)

    def test_every_nonexport_status_is_explicit_and_has_no_citation_key(self):
        request = selection(
            {"R": {
                "S1": index_source("not a doi", "Invalid identifier", True),
                "S2": index_source(UNKNOWN, "No CSL record"),
                "S3": index_source(WRONG, "The selected paper"),
                "S4": index_source(CONFLICT, "Same title, ambiguous bibliography"),
                "S5": index_source(ALPHA, "The valid record"),
            }},
            *(("R", f"S{i}") for i in range(1, 7)),
        )
        records = [
            metadata(WRONG, "Entirely different work"),
            metadata(CONFLICT, "Same title, ambiguous bibliography", page="1–3"),
            metadata(CONFLICT, "Same title, ambiguous bibliography", page="8–10"),
            metadata(ALPHA, "The valid record"),
        ]
        references, entries = self.export(request, records)
        self.assertEqual([ref["id"] for ref in references], [key_for(ALPHA)])
        expected = {
            "S1": "invalid_doi", "S2": "missing_metadata", "S3": "title_mismatch",
            "S4": "conflicting_metadata", "S5": "exported", "S6": "unknown_source",
        }
        self.assertEqual(len(entries), len(expected))
        self.assertEqual({row["source"]: row["status"] for row in entries}, expected)
        for row in entries:
            if row["status"] != "exported":
                with self.subTest(status=row["status"]):
                    self.assertIsNone(row["key"])
                    self.assertIsNone(row["citation"])

    def test_does_not_touch_existing_output_directory(self):
        self.output.mkdir()
        existing = self.output / "references.json"
        existing.write_bytes(b'previous bibliographic export\n')
        unexpected = self.output / "unrelated.txt"
        unexpected.write_bytes(b'do not touch\n')
        good = selection({"A": {"S1": index_source(ALPHA, "Alpha")}}, ("A", "S1"))
        self.assert_rejected(good, [metadata(ALPHA, "Alpha")])
        self.assertEqual(existing.read_bytes(), b'previous bibliographic export\n')
        self.assertEqual(unexpected.read_bytes(), b'do not touch\n')
        self.assertEqual(set(self.output.iterdir()), {existing, unexpected})

    def test_bad_json_and_top_level_schemas_fail_without_output_files(self):
        good = selection({"A": {"S1": index_source(ALPHA, "Alpha")}}, ("A", "S1"))
        csl = [metadata(ALPHA, "Alpha")]
        for request, records in (
            ('{"reviews":', csl),
            ([], csl),
            ({"reviews": [], "select": []}, csl),
            ({"reviews": {}, "select": {}}, csl),
            ({"reviews": {"A": {"sources": []}}, "select": [{"review": "A", "source": "S1"}]}, csl),
            ({"reviews": {}, "select": [{"review": "A"}]}, csl),
            (good, '{"DOI":'),
            (good, {"items": csl}),
            (good, [False]),
        ):
            with self.subTest(request=request, records=records):
                self.assert_rejected(request, records)
                self.assertFalse(self.output.exists())


def write_json(path, value):
    path.write_text(value if isinstance(value, str) else json.dumps(value, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    unittest.main()
