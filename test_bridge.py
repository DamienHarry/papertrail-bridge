import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from bridge import convert, save

HERE = Path(__file__).resolve().parent
def fixture():
    return json.loads((HERE / "example-review.json").read_text(encoding="utf-8"))

class BridgeTests(unittest.TestCase):
    def test_preserves_excerpts_and_separates_citation_classes(self):
        x = fixture()
        packet, replay, info = convert(x)
        self.assertEqual(packet["sources"], {r["id"]: r["text"] for r in x["sources"][:2]})
        self.assertEqual(replay["deepseek"], x["responses"]["deepseek"]["draft"])
        self.assertEqual(info["citations"]["deepseek"], {
            "with_excerpt":["S1"], "metadata_only":["S3"], "unknown":["S9"]})

    def test_fingerprint_ignores_source_order(self):
        x = fixture()
        a = convert(x)[2]["duet_packet_sha256"]
        x["sources"].reverse()
        self.assertEqual(a, convert(x)[2]["duet_packet_sha256"])

    def test_all_metadata_writes_only_inventory(self):
        x = fixture()
        for row in x["sources"]:
            row["text"] = " "
        packet, replay, info = convert(x)
        self.assertIsNone(packet)
        self.assertIsNone(info["duet_packet_sha256"])
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "out"
            save(out, packet, replay, info)
            self.assertEqual([p.name for p in out.iterdir()], ["inventory.json"])

    def test_duplicate_ids_and_missing_answer_are_rejected(self):
        x = fixture()
        x["sources"].append(x["sources"][0])
        with self.assertRaisesRegex(ValueError, "duplicate source ID"):
            convert(x)
        x = fixture()
        x["responses"]["kimi"]["draft"] = " "
        with self.assertRaisesRegex(ValueError, "missing draft for kimi"):
            convert(x)

    def test_critique_cli_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "out"
            cmd = [sys.executable, str(HERE/"bridge.py"), str(HERE/"example-review.json"),
                   str(out), "--critique"]
            subprocess.run(cmd, check=True, capture_output=True, text=True)
            report = json.loads((out/"inventory.json").read_text(encoding="utf-8"))
            self.assertEqual(report["response_kind"], "peer_review")
            self.assertEqual(report["citations"]["kimi"]["metadata_only"], ["S3"])
            self.assertEqual(subprocess.run(cmd, capture_output=True).returncode, 2)

if __name__ == "__main__":
    unittest.main()
