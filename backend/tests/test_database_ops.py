import json
import os
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from app.core.config import settings


class DatabaseOpsTests(unittest.TestCase):
    def test_pool_is_bounded(self):
        self.assertGreater(settings.DB_POOL_SIZE, 0)
        self.assertGreaterEqual(settings.DB_MAX_OVERFLOW, 0)
        self.assertGreater(settings.DB_POOL_RECYCLE, 0)

    def test_invalid_pool_limits_rejected_at_startup(self):
        from pydantic import ValidationError
        for field, invalid in (("DB_POOL_SIZE", 0), ("DB_MAX_OVERFLOW", -1), ("DB_POOL_RECYCLE", 0)):
            with self.subTest(field=field), self.assertRaises(ValidationError):
                type(settings)(_env_file=None, **{field: invalid})

    def test_json_without_archive_is_not_a_backup(self):
        from scripts.ops import backup
        with TemporaryDirectory() as folder, patch.object(backup.psycopg, "connect") as connect:
            dump = Path(folder) / "retail.dump"
            dump.with_suffix(".json").write_text("[1,2,3,4,\"5.00\"]")
            with self.assertRaises(FileNotFoundError):
                backup.verify(dump)
            connect.assert_not_called()

    def test_discrepancy_stops_verification(self):
        from scripts.ops import backup
        with TemporaryDirectory() as folder, patch.object(backup.psycopg, "connect"), \
                patch.object(backup, "totals", return_value=(1, 2, 3, 4, "6.00")):
            dump = Path(folder) / "retail.dump"
            dump.write_bytes(b"fixture")
            dump.with_suffix(".json").write_text(json.dumps([1, 2, 3, 4, "5.00"]))
            with self.assertRaisesRegex(RuntimeError, "Control totals differ"):
                backup.verify(dump)

    def test_failed_dump_preserves_previous_pairs(self):
        from scripts.ops import backup
        with TemporaryDirectory() as folder, patch.dict(os.environ, PGDATABASE="retail"), \
                patch.object(backup.psycopg, "connect"), patch.object(backup, "totals"), \
                patch.object(backup.subprocess, "run", side_effect=subprocess.CalledProcessError(1, "pg_dump")):
            root = Path(folder)
            for n in range(15):
                for ext in ("dump", "json"):
                    (root / f"retail-20261201T000000{n:06d}Z.{ext}").touch()
            before = set(root.iterdir())
            with self.assertRaises(subprocess.CalledProcessError):
                backup.backup(root)
            self.assertEqual(set(root.iterdir()), before)
