"""What's new on swrepo: a scheduled full read, compared with the previous one.

Apache dates a folder only by its direct children, so a file added deep inside
/Ansys/ leaves /Ansys/ looking unchanged, and a three-level index never sees
it. Instead, every CIC_SWREPO_SWEEP_MINUTES (default 60) a background thread
reads every folder on swrepo (about 7,000 listings, under two minutes) and
compares the files it finds with the previous read:

- a path not seen before is "added", dated by the read that found it;
- a path whose size or date changed is "updated";
- a path that is gone is "removed" (remembered for RETENTION_DAYS).

A file whose own date on swrepo falls in the window is "changed" even without
a before/after comparison, so the list is useful from the very first read.

The state (one entry per file) is kept in data/swrepo_sweep.json.gz and served,
grouped by software folder, at /api/repo/whats-new.
"""

import gzip
import json
import logging
import os
import tempfile
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, Query, Request, Response

import repo_index
from repo_index import IST, _env_int, _json, _require_campus

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/repo", tags=["repo"])

RETENTION_DAYS = 90
MAX_GROUPS = 80
FILES_PER_GROUP = 8
# Changes are grouped by the folder this many levels down, e.g. /Ansys/2025R1/.
GROUP_DEPTH = 2
LOCK_STALE_SECONDS = 30 * 60

_sweep_lock = threading.Lock()
_state_lock = threading.Lock()
_state: dict | None = None
_state_mtime = 0.0
_summaries: dict[tuple, dict] = {}
_thread: threading.Thread | None = None


def state_path() -> Path:
    configured = os.getenv("CIC_SWREPO_SWEEP_PATH", "").strip()
    if configured:
        path = Path(configured)
        return path if path.is_absolute() else repo_index.BASE_DIR / path
    return repo_index.index_path().parent / "swrepo_sweep.json.gz"


def _now() -> str:
    return datetime.now(IST).isoformat(timespec="seconds")


def _ago(days: int) -> str:
    return (datetime.now(IST) - timedelta(days=days)).isoformat(timespec="seconds")


# --- State -------------------------------------------------------------------


def load_state(path: Path | None = None) -> dict | None:
    global _state, _state_mtime
    path = path or state_path()
    with _state_lock:
        try:
            mtime = path.stat().st_mtime
        except OSError:
            return None
        if _state is None or mtime != _state_mtime:
            try:
                with gzip.open(path, "rt", encoding="utf-8") as stream:
                    _state = json.load(stream)
                _state_mtime = mtime
            except (OSError, ValueError):
                logger.warning("Could not read %s", path)
                return _state
        return _state


def save_state(state: dict, path: Path | None = None) -> Path:
    global _state, _state_mtime
    path = path or state_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temp_name = tempfile.mkstemp(dir=path.parent, prefix=".swrepo-sweep-", suffix=".gz")
    try:
        with os.fdopen(handle, "wb") as raw, gzip.open(raw, "wt", encoding="utf-8") as stream:
            json.dump(state, stream, ensure_ascii=False, separators=(",", ":"))
        os.replace(temp_name, path)
    except BaseException:
        Path(temp_name).unlink(missing_ok=True)
        raise
    with _state_lock:
        _state, _state_mtime = state, path.stat().st_mtime
    return path


# --- Sweep -------------------------------------------------------------------


def _files_of(node: dict, out: dict) -> dict:
    for child in node.get("children", []):
        if child["type"] == "dir":
            _files_of(child, out)
        else:
            out[child["path"]] = [child.get("size"), child.get("modified")]
    return out


def compare(previous: dict | None, result: dict) -> dict:
    """The new state: this read's files, marked against the previous state."""
    now = result["generatedAt"]
    current = _files_of(result["root"], {})
    if previous is None:
        # First read: nothing to compare with; dates on swrepo still count.
        return {
            "baselineAt": now,
            "files": {path: [size, modified, None, None] for path, (size, modified) in current.items()},
            "removed": {},
        }

    old = previous["files"]
    recent = _ago(RETENTION_DAYS)
    files: dict[str, list] = {}
    removed = {
        path: entry for path, entry in previous.get("removed", {}).items() if entry[2] >= recent
    }
    for path, (size, modified) in current.items():
        before = old.get(path)
        if before is None:
            files[path] = [size, modified, now, "added"]
            removed.pop(path, None)
        elif before[0] != size or before[1] != modified:
            # A file still being uploaded grows between reads: it stays "added".
            still_new = before[3] == "added" and (before[2] or "") >= recent
            files[path] = [size, modified, now, "added" if still_new else "updated"]
        else:
            files[path] = before

    failed = tuple(error["path"] for error in result["errors"])
    complete = not result["stats"].get("truncated")
    for path, before in old.items():
        if path in current:
            continue
        if not complete or (failed and path.startswith(failed)):
            # Its folder could not be read this time, so it may well still be there.
            files[path] = before
        else:
            removed[path] = [before[0], before[1], now]
    return {"baselineAt": previous.get("baselineAt") or now, "files": files, "removed": removed}


def sweep() -> dict:
    """Read all of swrepo, compare with the saved state and save the result."""
    result = repo_index.crawl(
        max_depth=64,
        max_dirs=_env_int("CIC_SWREPO_SWEEP_MAX_DIRS", 100000),
        workers=_env_int("CIC_SWREPO_SWEEP_WORKERS", 16),
        # A missed listing would look like removed files; give big ones time.
        timeout=max(_env_int("CIC_SWREPO_TIMEOUT_SECONDS", 15), 60),
    )
    state = compare(load_state(), result)
    state.update(
        {
            "version": 1,
            "source": result["source"],
            "sweptAt": result["generatedAt"],
            "durationMs": result["durationMs"],
            "stats": result["stats"],
            "errors": result["errors"][:50],
        }
    )
    save_state(state)
    logger.info(
        "swrepo sweep: %s files in %s folders, %s ms, %s errors",
        result["stats"]["files"],
        result["stats"]["directories"],
        result["durationMs"],
        len(result["errors"]),
    )
    return state


def _lock_path() -> Path:
    return state_path().with_name(".swrepo-sweep.lock")


def run_sweep() -> bool:
    """Sweep unless another thread or worker process is already sweeping."""
    if not _sweep_lock.acquire(blocking=False):
        return False
    lock = _lock_path()
    try:
        lock.parent.mkdir(parents=True, exist_ok=True)
        try:
            if time.time() - lock.stat().st_mtime > LOCK_STALE_SECONDS:
                lock.unlink(missing_ok=True)  # left behind by a crashed worker
        except OSError:
            pass
        try:
            os.close(os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
        except FileExistsError:
            return False
        try:
            sweep()
        finally:
            lock.unlink(missing_ok=True)
        return True
    except Exception:
        logger.exception("swrepo sweep failed")
        return False
    finally:
        _sweep_lock.release()


def sweep_minutes() -> int:
    return _env_int("CIC_SWREPO_SWEEP_MINUTES", 60)


def _due() -> bool:
    try:
        age = time.time() - state_path().stat().st_mtime
    except OSError:
        return True
    return age >= sweep_minutes() * 60


def _loop() -> None:
    while True:
        if _due():
            run_sweep()
        time.sleep(60)


def start_sweeper() -> None:
    """Start the background sweeps; CIC_SWREPO_SWEEP_MINUTES=0 turns them off."""
    global _thread
    if sweep_minutes() <= 0 or (_thread and _thread.is_alive()):
        return
    _thread = threading.Thread(target=_loop, name="swrepo-sweep", daemon=True)
    _thread.start()


# --- Folder totals -----------------------------------------------------------

_totals_cache: tuple[str, dict] | None = None


def folder_totals() -> dict | None:
    """{"at": read time, "folders": {"/A/B/": [bytes, files]}} from the last read.

    Every file adds its size to each folder above it, so totals are exact as of
    that read, however deep the folder. Computed once per read.
    """
    global _totals_cache
    state = load_state()
    if state is None:
        return None
    if _totals_cache and _totals_cache[0] == state["sweptAt"]:
        return _totals_cache[1]
    folders: dict[str, list] = {}
    for path, entry in state["files"].items():
        size = entry[0] or 0
        parts = path.split("/")[1:-1]
        current = "/"
        for index in range(len(parts) + 1):
            if index:
                current += parts[index - 1] + "/"
            total = folders.get(current)
            if total is None:
                folders[current] = [size, 1]
            else:
                total[0] += size
                total[1] += 1
    totals = {"at": state["sweptAt"], "folders": folders}
    _totals_cache = (state["sweptAt"], totals)
    return totals


repo_index.set_folder_totals(folder_totals)


# --- What's new --------------------------------------------------------------


def file_url(path: str) -> str:
    parts = [part for part in path.split("/") if part]
    return repo_index.repository_url() + "/".join(quote(part, safe="") for part in parts)


def group_of(path: str) -> str:
    """'/Ansys/2025R1/Disk1/setup.exe' -> '/Ansys/2025R1/'."""
    folders = [part for part in path.split("/") if part][:-1][:GROUP_DEPTH]
    return "/" + "".join(f"{part}/" for part in folders)


def summarise(state: dict, days: int) -> dict:
    cutoff = _ago(days)
    groups: dict[str, dict] = {}

    def note(path: str, size, modified, when: str, kind: str) -> None:
        key = group_of(path)
        group = groups.get(key)
        if group is None:
            name = key.rstrip("/").rsplit("/", 1)[-1]
            group = groups[key] = {
                "path": key,
                "name": name,
                "latest": when,
                "counts": {"added": 0, "updated": 0, "changed": 0, "removed": 0},
                "bytes": 0,
                "files": [],
            }
        group["counts"][kind] += 1
        if kind != "removed":
            group["bytes"] += size or 0
        group["latest"] = max(group["latest"], when)
        group["files"].append(
            {
                "path": path,
                "name": path.rsplit("/", 1)[-1],
                "url": None if kind == "removed" else file_url(path),
                "size": size,
                "modified": modified,
                "kind": kind,
                "at": when,
            }
        )

    for path, (size, modified, changed_at, kind) in state["files"].items():
        if changed_at and changed_at >= cutoff:
            note(path, size, modified, max(changed_at, modified or ""), kind)
        elif modified and modified >= cutoff:
            note(path, size, modified, modified, "changed")
    for path, (size, modified, removed_at) in state.get("removed", {}).items():
        if removed_at >= cutoff:
            note(path, size, modified, removed_at, "removed")

    ordered = sorted(groups.values(), key=lambda group: group["latest"], reverse=True)
    totals = {"added": 0, "updated": 0, "changed": 0, "removed": 0}
    for group in ordered:
        for kind, count in group["counts"].items():
            totals[kind] += count
        group["fileCount"] = len(group["files"])
        group["files"] = sorted(group["files"], key=lambda item: item["at"], reverse=True)[
            :FILES_PER_GROUP
        ]
        group["url"] = repo_index.folder_url(group["path"])
    return {"groups": ordered[:MAX_GROUPS], "groupCount": len(ordered), "totals": totals}


@router.get("/whats-new")
def whats_new(request: Request, days: int = Query(30, ge=1, le=RETENTION_DAYS)) -> Response:
    """Recent additions, updates and removals anywhere on swrepo, by folder."""
    _require_campus(request)
    state = load_state()
    sweeping = _lock_path().exists()
    minutes = sweep_minutes()
    payload: dict = {"days": days, "sweeping": sweeping, "sweepMinutes": minutes}
    if state is None:
        payload.update({"sweptAt": None, "groups": [], "groupCount": 0, "totals": None})
        return _json(request, payload)

    key = (state["sweptAt"], days, _ago(days)[:13])  # recomputed at most hourly
    summary = _summaries.get(key)
    if summary is None:
        summary = summarise(state, days)
        _summaries.clear()
        _summaries[key] = summary
    swept = datetime.fromisoformat(state["sweptAt"])
    payload.update(
        {
            "sweptAt": state["sweptAt"],
            "baselineAt": state.get("baselineAt"),
            "nextSweepAt": (swept + timedelta(minutes=minutes)).isoformat(timespec="seconds")
            if minutes > 0
            else None,
            "durationMs": state.get("durationMs"),
            "stats": state.get("stats"),
            "errorCount": len(state.get("errors", [])),
            **summary,
        }
    )
    return _json(request, payload)


if __name__ == "__main__":
    # Manual run: python repo_changes.py  -> one sweep now.
    logging.basicConfig(level=logging.INFO)
    done = sweep()
    print(json.dumps({"sweptAt": done["sweptAt"], "stats": done["stats"],
                      "errors": len(done["errors"])}, indent=2))
