"""Offline negative cases for the backup manifest; run with Python standard library."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("metadata", Path(__file__).parents[2] / "ops/metadata.py")
metadata = importlib.util.module_from_spec(spec)
spec.loader.exec_module(metadata)


class MetadataTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.root = Path(self.directory.name)
        self.addCleanup(self.directory.cleanup)

    def test_digest_changes_with_content(self):
        path = self.root / "file"
        path.write_bytes(b"first")
        first = metadata.digest(path)
        path.write_bytes(b"other")
        self.assertNotEqual(first, metadata.digest(path))

    def test_symlink_is_rejected(self):
        (self.root / "target").write_bytes(b"data")
        (self.root / "link").symlink_to(self.root / "target")
        with self.assertRaises(ValueError):
            metadata.files(self.root)

    def test_path_escape_is_rejected(self):
        with self.assertRaises(ValueError):
            metadata.inside(self.root, "../outside")

    def test_root_itself_is_rejected(self):
        with self.assertRaises(ValueError):
            metadata.inside(self.root, ".")

    def test_pending_snapshot_is_rejected(self):
        snapshot = self.root / "snapshot.json"
        snapshot.write_text(json.dumps([{"tags": ["complete", "pending"]}]))
        with patch("sys.argv", ["metadata", "verify", str(self.root), str(snapshot)]), self.assertRaises(ValueError):
            metadata.main()

    def test_missing_manifest_is_rejected(self):
        snapshot = self.root / "snapshot.json"
        snapshot.write_text(json.dumps([{"tags": ["complete"], "paths": ["/absent"]}]))
        with patch("sys.argv", ["metadata", "verify", str(self.root), str(snapshot)]), self.assertRaises(ValueError):
            metadata.main()

    def compare_fixture(self, changed):
        data = {"database": {key: [] for key in ["tables", "amounts", "sequences", "migrations", "partialIndexes", "checkConstraints", "secrets"]}, "objects": []}
        before, after, output = [self.root / name for name in ["before", "after", "result"]]
        before.write_text(json.dumps(data))
        changed(data)
        after.write_text(json.dumps(data))
        with patch("sys.argv", ["metadata", "compare", str(before), str(after), str(output)]):
            metadata.main()
        return json.loads(output.read_text())

    def test_exact_comparison_succeeds(self):
        self.assertTrue(self.compare_fixture(lambda data: None)["passed"])

    def test_numeric_mismatch_is_rejected(self):
        with self.assertRaises(ValueError):
            self.compare_fixture(lambda data: data["database"]["amounts"].append({"total": "0.01"}))

    def test_ciphertext_mismatch_is_rejected(self):
        with self.assertRaises(ValueError):
            self.compare_fixture(lambda data: data["database"]["secrets"].append({"ciphertextSha256": "altered"}))


if __name__ == "__main__":
    unittest.main()
