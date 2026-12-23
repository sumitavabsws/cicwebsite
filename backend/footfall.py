"""Persistent daily browser visits; no IP addresses or personal details stored."""

import os
import sqlite3
import threading
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, Response
from pydantic import BaseModel

router = APIRouter(prefix="/api/footfall", tags=["footfall"])
START_DATE = "2026-10-30"
IST = timezone(timedelta(hours=5, minutes=30))
BASE_DIR = Path(__file__).resolve().parent
# Kept outside content/ so deploying content files never replaces live counts.
DEFAULT_DB_PATH = BASE_DIR / "data" / "footfall.sqlite3"
# Earlier releases stored the counts here; moved once to the configured path.
LEGACY_DB_PATH = BASE_DIR / "content" / "footfall.sqlite3"
# Explicit override (used by tests); None means CIC_FOOTFALL_DB or the default.
DB_PATH = None

_prepared = set()
_prepare_lock = threading.Lock()


class Visit(BaseModel):
    visitor_id: UUID


def database_path():
    """Resolved at call time so CIC_FOOTFALL_DB from backend/.env is honoured."""
    if DB_PATH is not None:
        return Path(DB_PATH)
    configured = os.getenv("CIC_FOOTFALL_DB", "").strip()
    path = Path(configured) if configured else DEFAULT_DB_PATH
    return path if path.is_absolute() else BASE_DIR / path


def migrate_legacy_database(target, legacy):
    """Copy the legacy database to target once; never replaces an existing target."""
    if target.exists() or not legacy.is_file() or target.resolve() == legacy.resolve():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(f"{target.name}.{os.getpid()}.{uuid4().hex}.tmp")
    try:
        # SQLite's backup API yields a consistent copy, even with a pending journal.
        # mode=rw never creates an empty legacy file if another worker just moved it.
        try:
            with closing(sqlite3.connect(f"{legacy.resolve().as_uri()}?mode=rw", uri=True, timeout=10)) as source, \
                    closing(sqlite3.connect(temp)) as copy:
                source.backup(copy)
        except sqlite3.OperationalError:
            if target.exists():
                return  # Another worker finished the move first.
            raise
        try:
            os.link(temp, target)  # Atomic and fails if another worker already migrated.
        except FileExistsError:
            return
        except OSError:
            if target.exists():
                return
            os.replace(temp, target)  # Filesystems without hard links.
    finally:
        temp.unlink(missing_ok=True)
    try:
        # The target exists before this rename, so no worker can start an empty database.
        legacy.replace(legacy.with_name(f"{legacy.name}.migrated"))
    except OSError:
        pass  # Harmless: a legacy file is ignored once the target exists.


def prepare_database(path):
    key = str(path)
    if key in _prepared:
        return
    with _prepare_lock:
        if key in _prepared:
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        if DB_PATH is None:
            migrate_legacy_database(path, LEGACY_DB_PATH)
        _prepared.add(key)


def count_visits(visitor_id=None, now=None):
    day = (now or datetime.now(IST)).astimezone(IST).date().isoformat()
    path = database_path()
    prepare_database(path)
    with closing(sqlite3.connect(path, timeout=10)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, visits INTEGER NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS visitors (day TEXT, visitor TEXT, PRIMARY KEY(day, visitor))")
        db.execute("BEGIN IMMEDIATE")
        if visitor_id is not None and day >= START_DATE:
            # Keep only today's deduplication tokens; aggregate counts persist.
            db.execute("DELETE FROM visitors WHERE day < ?", (day,))
            inserted = db.execute("INSERT OR IGNORE INTO visitors VALUES (?, ?)", (day, str(visitor_id)))
            if inserted.rowcount:
                db.execute("INSERT INTO daily VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET visits = visits + 1", (day,))
        total = db.execute("SELECT COALESCE(SUM(visits), 0) FROM daily").fetchone()[0]
        today = db.execute("SELECT visits FROM daily WHERE day = ?", (day,)).fetchone()
    return {"total": total, "today": today[0] if today else 0, "startDate": START_DATE, "date": day}


@router.get("")
def get_footfall(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return count_visits()


@router.post("")
def record_footfall(visit: Visit, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return count_visits(visit.visitor_id)
