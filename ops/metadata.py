#!/usr/bin/env python3
"""Private backup metadata. Never print database contents, object names or exceptions."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import sys


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def files(root, hash_content=True):
    result = []
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError("Symlink forbidden")
        if path.is_file():
            entry = {"path": path.relative_to(root).as_posix(), "size": path.stat().st_size}
            if hash_content:
                entry["sha256"] = digest(path)
            result.append(entry)
        elif not path.is_dir():
            raise ValueError("Special file forbidden")
    return result


def write(path, value):
    target = Path(path)
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n")
    os.chmod(temporary, 0o600)
    temporary.replace(target)


def inside(root, relative):
    target = (root / relative).resolve()
    if not target.is_relative_to(root.resolve()) or target == root.resolve():
        raise ValueError("Invalid path")
    return target


def main():
    command, *args = sys.argv[1:]
    if command == "event":
        event, run, elapsed = args
        print(json.dumps({"timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(), "level": "info", "component": "operations", "event": event, "correlationId": run, "durationMs": int(elapsed)}))
    elif command == "manifest":
        payload, storage, revision, image_file = args
        payload, storage = Path(payload), Path(storage)
        # Restic authenticates physical files. Stored immutable-object hashes come from PostgreSQL.
        objects = json.loads((payload / "inventory.json").read_text())["objects"]
        write(payload / "manifest.json", {"format": 2, "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat(), "commit": revision, "postgresMajor": 17, "images": json.loads(Path(image_file).read_text()), "payloadPath": str(payload), "storagePath": str(storage), "files": files(payload, False), "storageFiles": files(storage, False), "objects": objects, "privacyRegistryVersion": 1 if (payload / "ledger-checkpoint.json").exists() else 0})
    elif command == "verify":
        target, snapshot_file = args
        target = Path(target).resolve()
        snapshot = json.loads(Path(snapshot_file).read_text())[0]
        if "complete" not in snapshot["tags"] or "pending" in snapshot["tags"]:
            raise ValueError("Incomplete snapshot")
        candidates = [inside(target, path.lstrip("/")) for path in snapshot["paths"]]
        manifests = [path / "manifest.json" for path in candidates if (path / "manifest.json").is_file()]
        if len(manifests) != 1:
            raise ValueError("Missing manifest")
        manifest_path = manifests[0]
        manifest = json.loads(manifest_path.read_text())
        if manifest["format"] not in (1, 2) or manifest["postgresMajor"] != 17:
            raise ValueError("Unsupported format")
        payload = inside(target, manifest["payloadPath"].lstrip("/"))
        storage = inside(target, manifest["storagePath"].lstrip("/"))
        if payload not in candidates or storage not in candidates:
            raise ValueError("Unlisted source")
        expected = manifest["files"]
        legacy = manifest["format"] == 1
        actual = [entry for entry in files(payload, legacy) if entry["path"] != "manifest.json"]
        if actual != expected or files(storage, legacy) != manifest["storageFiles"]:
            raise ValueError("Checksum mismatch")
        if not legacy and manifest["objects"] != json.loads((payload / "inventory.json").read_text())["objects"]:
            raise ValueError("Object manifest mismatch")
        # Cryptographic verification/replay uses the CURRENT independent registry before reopening.
        if manifest["privacyRegistryVersion"] not in (0, 1):
            raise ValueError("Unsupported ledger")
        if manifest["privacyRegistryVersion"] == 1 and not (payload / "ledger-checkpoint.json").is_file():
            raise ValueError("Missing ledger checkpoint")
        if manifest["privacyRegistryVersion"] == 0 and any((payload / "erasure-ledger").iterdir()):
            raise ValueError("Unversioned ledger")
        write(target / "verified.json", {"payload": str(payload), "storage": str(storage), "commit": manifest["commit"], "images": manifest["images"]})
    elif command == "compare":
        before, after, output = args
        before = json.loads(Path(before).read_text())
        after = json.loads(Path(after).read_text())
        result = {key: before["database"][key] == after["database"][key] for key in ["tables", "amounts", "sequences", "migrations", "partialIndexes", "checkConstraints", "secrets"]}
        result["objects"] = before["objects"] == after["objects"]
        result["passed"] = all(result.values())
        result["tableCount"] = len(before["database"]["tables"])
        result["objectCount"] = len(before["objects"])
        write(output, result)
        if not result["passed"]:
            raise ValueError("Restoration differs")
    else:
        raise ValueError("Unknown command")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print('{"level":"error","event":"BACKUP_METADATA_FAILED"}', file=sys.stderr)
        sys.exit(1)
