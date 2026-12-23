import os
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import footfall


class FootfallTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        override = patch.object(footfall, "DB_PATH", Path(self.temp.name) / "visits.sqlite3")
        override.start()
        self.addCleanup(override.stop)
        self.day = datetime(2026, 10, 30, 12, tzinfo=timezone.utc)

    def test_start_date_and_duplicate_visits(self):
        before = datetime(2026, 10, 29, 12, tzinfo=timezone.utc)
        self.assertEqual(footfall.count_visits("a", before)["total"], 0)
        self.assertEqual(footfall.count_visits("a", self.day)["total"], 1)
        self.assertEqual(footfall.count_visits("a", self.day)["total"], 1)
        self.assertEqual(footfall.count_visits("b", self.day)["total"], 2)
        self.assertEqual(footfall.count_visits(now=self.day)["total"], 2)

    def test_ist_midnight_and_persistent_totals(self):
        footfall.count_visits("a", self.day)
        midnight = datetime(2026, 10, 30, 18, 30, tzinfo=timezone.utc)
        counts = footfall.count_visits("a", midnight)
        self.assertEqual((counts["date"], counts["today"], counts["total"]), ("2026-10-31", 1, 2))

    def test_concurrent_requests_do_not_inflate_or_lose_counts(self):
        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(lambda i: footfall.count_visits(str(i % 10), self.day), range(40)))
        self.assertEqual(footfall.count_visits(now=self.day)["total"], 10)


class FootfallStorageTests(unittest.TestCase):
    """Deploying content/ must never replace or reset the live counts."""

    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.legacy = self.root / "content" / "footfall.sqlite3"
        self.default = self.root / "data" / "footfall.sqlite3"
        for name, value in (("DB_PATH", None), ("LEGACY_DB_PATH", self.legacy),
                            ("DEFAULT_DB_PATH", self.default), ("BASE_DIR", self.root)):
            override = patch.object(footfall, name, value)
            override.start()
            self.addCleanup(override.stop)
        env = patch.dict(os.environ)
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("CIC_FOOTFALL_DB", None)
        self.day = datetime(2026, 11, 2, 12, tzinfo=timezone.utc)

    def seed_legacy(self, visitors):
        with patch.object(footfall, "DB_PATH", self.legacy):
            for visitor in visitors:
                footfall.count_visits(visitor, self.day)

    def test_default_location_is_outside_content(self):
        footfall.count_visits("a", self.day)
        self.assertTrue(self.default.exists())
        self.assertFalse(self.legacy.exists())

    def test_legacy_counts_move_once_and_keep_counting(self):
        self.seed_legacy(["a", "b", "c"])
        counts = footfall.count_visits("d", self.day)
        self.assertEqual((counts["total"], counts["today"]), (4, 4))
        self.assertFalse(self.legacy.exists())
        self.assertTrue(self.legacy.with_name("footfall.sqlite3.migrated").exists())
        # Duplicate visitor from before the move is still deduplicated.
        self.assertEqual(footfall.count_visits("a", self.day)["total"], 4)

    def test_uploaded_legacy_file_never_overwrites_live_counts(self):
        footfall.count_visits("live-1", self.day)
        footfall.count_visits("live-2", self.day)
        # Simulate a later deployment that uploads a stale content/footfall.sqlite3.
        self.seed_legacy(["x"] * 1)
        footfall._prepared.clear()  # As after a server restart.
        self.assertEqual(footfall.count_visits(now=self.day)["total"], 2)
        self.assertTrue(self.legacy.exists())  # Left untouched and ignored.

    def test_concurrent_workers_migrate_without_losing_counts(self):
        self.seed_legacy([str(i) for i in range(5)])
        with ThreadPoolExecutor(max_workers=8) as pool:
            for _ in range(3):  # Repeated attempts mimic several worker processes.
                list(pool.map(lambda _: footfall.migrate_legacy_database(self.default, self.legacy), range(8)))
        self.default.parent.mkdir(parents=True, exist_ok=True)
        self.assertEqual(footfall.count_visits(now=self.day)["total"], 5)
        self.assertEqual(list(self.default.parent.glob("*.tmp")), [])

    def test_env_setting_is_read_at_call_time(self):
        os.environ["CIC_FOOTFALL_DB"] = "store/visits.sqlite3"  # Set after import, as load_dotenv does.
        footfall.count_visits("a", self.day)
        self.assertTrue((self.root / "store" / "visits.sqlite3").exists())
        self.assertFalse(self.default.exists())
