"""Read-only full database backup (lossless Extended JSON, zipped with manifest)."""
import hashlib
import json
import os
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from bson import json_util

SCHEMA_VERSION = "1.0"
SENSITIVE_MARKERS = ("password", "token", "secret", "api_key", "apikey", "credential", "private_key")
FILE_DIR_GLOBS = [("/tmp", "po_uploads_*"), ("/app/backend", "uploads"), ("/app/backend", "generated")]

RESTORE_SCRIPT = '''"""Restore a PO Tool full backup into a MongoDB database.
Usage: MONGO_URL=... DB_NAME=... python restore_backup.py /path/to/extracted_backup_folder
Existing documents with the same _id are skipped (never overwritten). Verifies checksums first.
Requires: pip install pymongo
"""
import hashlib, json, os, sys
from pathlib import Path
from bson import json_util
from pymongo import MongoClient, errors

root = Path(sys.argv[1])
manifest = json.loads((root / "manifest.json").read_text())
for rel, info in manifest["files"].items():
    h = hashlib.sha256((root / rel).read_bytes()).hexdigest()
    if h != info["sha256"]:
        sys.exit(f"Checksum mismatch: {rel}")
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
for name, info in manifest["collections"].items():
    coll = db[name]
    batch, inserted = [], 0
    def flush():
        global batch, inserted
        if batch:
            try:
                inserted += len(coll.insert_many(batch, ordered=False).inserted_ids)
            except errors.BulkWriteError as e:
                inserted += e.details.get("nInserted", 0)
            batch = []
    with open(root / info["data_file"], encoding="utf-8") as f:
        for line in f:
            batch.append(json_util.loads(line))
            if len(batch) >= 500:
                flush()
    flush()
    for idx in json_util.loads((root / info["indexes_file"]).read_text()):
        if idx["name"] == "_id_":
            continue
        kw = {k: v for k, v in idx.items() if k not in ("key", "v", "ns")}
        try:
            coll.create_index(list(idx["key"].items()), **kw)
        except Exception as e:
            print(f"  index {idx['name']} skipped: {e}")
    print(f"{name}: inserted {inserted} of {info['record_count']}")
print("Restore complete. Note: password hashes/secrets were excluded from the backup.")
'''


def _is_sensitive(key: str) -> bool:
    k = str(key).lower()
    return any(m in k for m in SENSITIVE_MARKERS)


def _redact(value, removed):
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if _is_sensitive(k):
                removed[k] = removed.get(k, 0) + 1
                continue
            out[k] = _redact(v, removed)
        return out
    if isinstance(value, list):
        return [_redact(v, removed) for v in value]
    return value


class _HashingWriter:
    def __init__(self, zf, arcname):
        self.f = zf.open(arcname, "w", force_zip64=True)
        self.h = hashlib.sha256()
        self.size = 0

    def write(self, data: bytes):
        self.h.update(data)
        self.size += len(data)
        self.f.write(data)

    def close(self):
        self.f.close()
        return {"sha256": self.h.hexdigest(), "size_bytes": self.size}


def _collect_files():
    found = []
    for base, pattern in FILE_DIR_GLOBS:
        for p in Path(base).glob(pattern):
            if p.is_file():
                found.append(p)
            elif p.is_dir():
                found.extend(f for f in p.rglob("*") if f.is_file())
    return found


async def build_backup_zip(db, exported_by: str) -> tuple:
    """Returns (zip_path, filename). Only reads from the database."""
    now = datetime.now(timezone.utc)
    filename = f"PO_Tool_Full_Backup_{now.strftime('%Y-%m-%d_%H-%M')}.zip"
    fd, zip_path = tempfile.mkstemp(suffix=".zip", prefix="po_backup_")
    os.close(fd)

    manifest = {
        "backup_type": "PO_Tool_Full_Backup",
        "schema_version": SCHEMA_VERSION,
        "export_date_utc": now.isoformat(),
        "database_name": db.name,
        "exported_by": exported_by,
        "format": "MongoDB Extended JSON (canonical, lossless), one document per line (JSONL)",
        "collections": {},
        "files": {},
        "uploaded_files": [],
        "excluded_sensitive_fields": {},
        "missing_or_separate_backup_required": [],
    }
    removed = {}

    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, allowZip64=True) as zf:
        names = sorted(n for n in await db.list_collection_names() if not n.startswith("system."))
        for name in names:
            coll = db[name]
            expected = await coll.count_documents({})
            data_arc, idx_arc = f"data/{name}.jsonl", f"indexes/{name}.json"
            w = _HashingWriter(zf, data_arc)
            written = 0
            async for doc in coll.find({}):
                clean = _redact(doc, removed)
                line = json_util.dumps(clean, json_options=json_util.CANONICAL_JSON_OPTIONS)
                w.write(line.encode("utf-8") + b"\n")
                written += 1
            manifest["files"][data_arc] = w.close()
            indexes = await _indexes(coll)
            idx_bytes = json_util.dumps(indexes, json_options=json_util.CANONICAL_JSON_OPTIONS, indent=2).encode()
            zf.writestr(idx_arc, idx_bytes)
            manifest["files"][idx_arc] = {"sha256": hashlib.sha256(idx_bytes).hexdigest(), "size_bytes": len(idx_bytes)}
            manifest["collections"][name] = {
                "record_count": written,
                "count_in_db_at_start": expected,
                "data_file": data_arc,
                "indexes_file": idx_arc,
            }

        for p in _collect_files():
            arc = f"files/{p.parent.name}/{p.name}"
            h = hashlib.sha256()
            with open(p, "rb") as src, zf.open(arc, "w", force_zip64=True) as dst:
                for chunk in iter(lambda: src.read(1024 * 1024), b""):
                    h.update(chunk)
                    dst.write(chunk)
            manifest["uploaded_files"].append({"path": arc, "sha256": h.hexdigest(), "size_bytes": p.stat().st_size})

        manifest["excluded_sensitive_fields"] = removed
        manifest["missing_or_separate_backup_required"] = [
            "Original uploaded PO / Stock / Sales Excel files: the app processes them from a temporary folder and deletes them afterwards, so they are not stored anywhere and cannot be exported. Parsed line items and results are fully preserved in the 'uploads' collection.",
            "Generated Excel/CSV/ZIP documents (Analysis, EXPORT, BOX, Production Sheets, EAN, Packing List) are created on demand and not stored; regenerate them from restored upload history.",
            "backend/reference_data.xlsx is part of the code repository (GitHub) and is not in the database.",
            "Secrets and credentials (backend/.env: JWT_SECRET, ADMIN_PASSWORD, MONGO_URL, etc.) are intentionally excluded; configure them in the new account.",
            "User password hashes and any token/secret fields are excluded; users must sign up again (invite codes) or use the seeded default admin in the new account.",
        ]
        manifest["restore"] = "See restore_backup.py and README.txt in this archive."

        zf.writestr("restore_backup.py", RESTORE_SCRIPT)
        zf.writestr("README.txt", (
            "PO Tool Full Backup\n===================\n"
            "data/*.jsonl      one MongoDB Extended JSON document per line (original _id, dates, types preserved)\n"
            "indexes/*.json    index definitions per collection\n"
            "files/            any uploaded files that existed on disk at export time\n"
            "manifest.json     collections, record counts, schema version, export date, SHA-256 checksums\n"
            "restore_backup.py extract the zip, then: MONGO_URL=... DB_NAME=... python restore_backup.py <extracted_folder>\n"
        ))
        zf.writestr("manifest.json", json.dumps(manifest, indent=2))

    return zip_path, filename


async def _indexes(coll):
    info = await coll.index_information()
    return [{"name": n, "key": dict(v["key"]), **{k: x for k, x in v.items() if k not in ("key", "v", "ns")}}
            for n, v in info.items()]
