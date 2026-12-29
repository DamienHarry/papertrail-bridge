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


    def test_both_stages_compare_against_the_opposite_reviewer(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)/"bundle"
            run = subprocess.run([sys.executable,str(HERE/"bridge.py"),str(HERE/"example-review.json"),
                                  str(out),"--both","--check"],capture_output=True,text=True)
            self.assertEqual(run.returncode,1)
            self.assertEqual({p.name for p in out.iterdir()},
                             {"inventory.json","packet.json","replay.json","critique.json"})
            report = json.loads((out/"inventory.json").read_text(encoding="utf-8"))
            self.assertEqual(report["comparison"]["deepseek"],
                             {"reviewer":"kimi","both":["S3"],"draft_only":["S1","S9"],"critique_only":[]})
            self.assertEqual(report["comparison"]["kimi"]["critique_only"],["S1"])
            self.assertEqual(json.loads((out/"critique.json").read_text(encoding="utf-8"))["kimi"],
                             fixture()["responses"]["kimi"]["peer_review"])

    def test_count_projection_contains_no_input_labels_text_or_hash(self):
        from bridge import counts, needs_review
        review = fixture()
        review["sources"][0].update(id="PRIVATE_ID",title="PRIVATE_TITLE",doi="PRIVATE_DOI")
        review["responses"]["deepseek"]["draft"]="PRIVATE_DRAFT [PRIVATE_ID]"
        _,_,report=convert(review)
        result=counts(report)
        self.assertNotIn("PRIVATE",json.dumps(result))
        self.assertNotIn("sha256",json.dumps(result))
        self.assertEqual(result["draft"]["deepseek"]["with_excerpt"],1)
        self.assertFalse(needs_review(report))
        review["responses"]["kimi"]["draft"]="No references here"
        self.assertTrue(needs_review(convert(review)[2]))

    def test_counts_only_has_no_output_files_and_an_unambiguous_exit_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            cmd=[sys.executable,str(HERE/"bridge.py"),str(HERE/"example-review.json"),"--both","--counts-only"]
            result=subprocess.run(cmd+["--check"],cwd=tmp,capture_output=True,text=True)
            self.assertEqual(result.returncode,1)
            self.assertEqual(list(Path(tmp).iterdir()),[])
            self.assertEqual(json.loads(result.stdout)["comparison"]["deepseek"]["draft_only"],2)
            self.assertEqual(subprocess.run(cmd,cwd=tmp,capture_output=True).returncode,0)
            self.assertEqual(subprocess.run(cmd+["extra"],cwd=tmp,capture_output=True).returncode,2)

    def test_duplicate_keys_or_conflicting_metadata_leave_no_partial_bundle(self):
        review=fixture()
        review["sources"][2]["text"]="not metadata"
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for content in ['{"question":"a","question":"b"}',json.dumps(review)]:
                (root/"review.json").write_text(content,encoding="utf-8")
                run=subprocess.run([sys.executable,str(HERE/"bridge.py"),"review.json","output"],
                                   cwd=root,capture_output=True,text=True)
                self.assertEqual(run.returncode,2)
                self.assertFalse((root/"output").exists())
                self.assertNotIn("Traceback",run.stderr)

if __name__ == "__main__":
    unittest.main()
