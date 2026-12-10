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

    def test_metadata_listing_never_hashes_files(self):
        (self.root / "volume.dat").write_bytes(b"not read during interruption")
        with patch.object(metadata, "digest", side_effect=AssertionError("Hash forbidden")):
            self.assertEqual(metadata.files(self.root, False), [{"path": "volume.dat", "size": 28}])

    def test_v2_manifest_uses_database_hashes_without_reading_volume(self):
        payload, storage = self.root / "payload", self.root / "storage"
        payload.mkdir(); storage.mkdir()
        objects = [{"key": "immutable", "size": 3, "sha256": "a" * 64}]
        (payload / "inventory.json").write_text(json.dumps({"objects": objects}))
        (payload / "database.dump").write_bytes(b"dump")
        (storage / "1.dat").write_bytes(b"opaque volume")
        images = self.root / "images.json"; images.write_text("[]")
        with patch.object(metadata, "digest", side_effect=AssertionError("Hash forbidden")), patch("sys.argv", ["metadata", "manifest", str(payload), str(storage), "abc", str(images)]):
            metadata.main()
        manifest = json.loads((payload / "manifest.json").read_text())
        self.assertEqual(manifest["format"], 2)
        self.assertEqual(manifest["objects"], objects)
        self.assertNotIn("sha256", manifest["storageFiles"][0])

    def test_symlink_is_rejected(self):
        (self.root / "target").write_bytes(b"data")
        (self.root / "link").symlink_to(self.root / "target")
        with self.assertRaises(ValueError):
            metadata.files(self.root)

    def archive_fixture(self, version):
        payload, storage = self.root / "payload", self.root / "storage"
        payload.mkdir(); storage.mkdir(); (payload / "erasure-ledger").mkdir()
        objects = [{"key": "immutable", "size": 3, "sha256": "a" * 64}]
        (payload / "inventory.json").write_text(json.dumps({"objects": objects}))
        (storage / "1.dat").write_bytes(b"abc")
        manifest = {"format": version, "postgresMajor": 17, "payloadPath": "/payload", "storagePath": "/storage", "commit": "abc", "images": [], "files": metadata.files(payload, version == 1), "storageFiles": metadata.files(storage, version == 1), "objects": objects, "privacyRegistryVersion": 0}
        (payload / "manifest.json").write_text(json.dumps(manifest))
        snapshot = self.root / "snapshot.json"
        snapshot.write_text(json.dumps([{"tags": ["complete"], "paths": ["/payload", "/storage"]}]))
        return payload, storage, snapshot

    def test_v2_archive_and_stored_object_hashes_are_compared(self):
        payload, storage, snapshot = self.archive_fixture(2)
        with patch.object(metadata, "digest", side_effect=AssertionError("Physical hashing delegated to restic")), patch("sys.argv", ["metadata", "verify", str(self.root), str(snapshot)]):
            metadata.main()
            data = json.loads((payload / "inventory.json").read_text())
            data["objects"][0]["sha256"] = "b" * 64
            (payload / "inventory.json").write_text(json.dumps(data))
            with self.assertRaises(ValueError):
                metadata.main()

    def test_v2_rejects_an_extra_physical_file(self):
        payload, storage, snapshot = self.archive_fixture(2)
        (storage / "unexpected").write_bytes(b"x")
        with patch("sys.argv", ["metadata", "verify", str(self.root), str(snapshot)]), self.assertRaises(ValueError):
            metadata.main()

    def test_legacy_archive_keeps_full_checksum_validation(self):
        payload, storage, snapshot = self.archive_fixture(1)
        with patch("sys.argv", ["metadata", "verify", str(self.root), str(snapshot)]):
            metadata.main()
            (storage / "1.dat").write_bytes(b"bad")
            with self.assertRaises(ValueError):
                metadata.main()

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
