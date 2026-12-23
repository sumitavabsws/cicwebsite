"""Browse the swrepo Apache directory listing as JSON, live, with a cache.

swrepo.iitkgp.ac.in is a plain Apache autoindex. Two endpoints serve it:

- /api/repo/list?path=/MATLAB/ reads that folder (and one level below it)
  from swrepo at request time, so what the user opens is always current. The
  result is merged into the cached tree in data/swrepo_index.json.
- /api/repo/manifest?path=/MATLAB/ lists every file below a folder as a curl
  config, so one command downloads the whole folder.
- /api/repo/index returns the cached tree at once, so the page can show any
  folder before its live read comes back, and refreshes the cache in the
  background.

If swrepo is unreachable the cached copy is served with "stale": true. Files
are never proxied: entries carry swrepo URLs.
"""

import gzip
import hashlib
import html
import json
import logging
import os
import re
import tempfile
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, unquote, urljoin, urlsplit
from urllib.request import Request as UrlRequest, urlopen

from fastapi import APIRouter, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse, Response

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/repo", tags=["repo"])

BASE_DIR = Path(__file__).resolve().parent
# Kept outside content/ so deploying content files never replaces the index.
DEFAULT_INDEX_PATH = BASE_DIR / "data" / "swrepo_index.json"
IST = timezone(timedelta(hours=5, minutes=30))
SIZE_UNITS = {"": 1, "K": 1024, "M": 1024**2, "G": 1024**3, "T": 1024**4}
SIZE_PATTERN = re.compile(r"^(\d+(?:\.\d+)?)([KMGT]?)$")

# Held for the whole of a full crawl, so only one runs at a time.
_crawl_lock = threading.Lock()
# Guards the in-memory cache below and every change to it.
_state_lock = threading.RLock()
_cache: dict | None = None
_cache_path: Path | None = None
_cache_mtime = 0.0
_save_timer: threading.Timer | None = None
_background: threading.Thread | None = None
_last_full_crawl = 0.0
_is_allowed: Callable[[Request], bool] = lambda request: True
# Exact folder totals from the hourly full read (repo_changes), if any.
_folder_totals: Callable[[], dict | None] = lambda: None


def configure(is_allowed: Callable[[Request], bool]) -> None:
    """Let main.py restrict the index to campus requests."""
    global _is_allowed
    _is_allowed = is_allowed


def set_folder_totals(provider: Callable[[], dict | None]) -> None:
    """Let repo_changes supply {"at": ..., "folders": {path: [bytes, files]}}."""
    global _folder_totals
    _folder_totals = provider


def _totals() -> dict | None:
    try:
        return _folder_totals()
    except Exception:  # sizes are a nicety; never fail a listing over them
        logger.exception("Could not read folder totals")
        return None


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, "").strip() or default)
    except ValueError:
        return default


def repository_url() -> str:
    url = os.getenv("CIC_SOFTWARE_REPOSITORY_URL", "").strip()
    url = url or "http://swrepo.iitkgp.ac.in/"
    return url if url.endswith("/") else f"{url}/"


def index_path() -> Path:
    configured = os.getenv("CIC_SWREPO_INDEX_PATH", "").strip()
    path = Path(configured) if configured else DEFAULT_INDEX_PATH
    return path if path.is_absolute() else BASE_DIR / path


class _ListingParser(HTMLParser):
    """Collects the rows of an Apache 'Index of' table."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.rows: list[list[str]] = []
        self.hrefs: list[str | None] = []
        self._cells: list[str] | None = None
        self._href: str | None = None
        self._in_cell = False

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self._cells, self._href = [], None
        elif tag == "td" and self._cells is not None:
            self._cells.append("")
            self._in_cell = True
        elif tag == "a" and self._cells is not None and self._href is None:
            self._href = dict(attrs).get("href")

    def handle_endtag(self, tag):
        if tag == "td":
            self._in_cell = False
        elif tag == "tr" and self._cells is not None:
            if self._cells:
                self.rows.append(self._cells)
                self.hrefs.append(self._href)
            self._cells = None

    def handle_data(self, data):
        if self._in_cell and self._cells:
            self._cells[-1] += data


def parse_size(text: str) -> int | None:
    match = SIZE_PATTERN.match(text.strip())
    if not match:
        return None
    return int(float(match.group(1)) * SIZE_UNITS[match.group(2)])


def parse_modified(text: str) -> str | None:
    try:
        stamp = datetime.strptime(text.strip(), "%Y-%m-%d %H:%M")
    except ValueError:
        return None
    return stamp.replace(tzinfo=IST).isoformat()


def parse_listing(page: str, page_url: str) -> list[dict]:
    """Entries of one listing page; sort links and the parent link are skipped."""
    parser = _ListingParser()
    parser.feed(page)
    entries = []
    for cells, href in zip(parser.rows, parser.hrefs):
        if not href or href.startswith(("?", "/", "#")) or "://" in href:
            continue
        # Columns: icon, name, last modified, size, description.
        if len(cells) < 4:
            continue
        is_dir = href.endswith("/")
        name = unquote(href.rstrip("/"))
        if not name or name in {".", ".."} or "/" in name:
            continue
        entry = {
            "name": html.unescape(name),
            "type": "dir" if is_dir else "file",
            "url": urljoin(page_url, href),
            "modified": parse_modified(cells[2]),
        }
        if not is_dir:
            entry["size"] = parse_size(cells[3])
            entry["sizeLabel"] = cells[3].strip() or None
        description = cells[4].strip() if len(cells) > 4 else ""
        if description:
            entry["description"] = description
        entries.append(entry)
    return entries


def fetch(url: str, timeout: float) -> str:
    request = UrlRequest(url, headers={"User-Agent": "cic-website-repo-index"})
    with urlopen(request, timeout=timeout) as response:
        charset = response.headers.get_content_charset() or "utf-8"
        return response.read().decode(charset, errors="replace")


def crawl(
    root_url: str | None = None,
    *,
    root_path: str = "/",
    max_depth: int | None = None,
    max_dirs: int | None = None,
    workers: int | None = None,
    timeout: float | None = None,
) -> dict:
    """Crawl swrepo breadth-first and return the whole tree.

    Folders below max_depth are listed but not opened: they get
    "partial": "depth" and empty children, and their size covers only what was
    read. Raises if the root listing cannot be fetched; failures below the root
    are recorded in "errors" and the folder gets "partial": "error".
    """
    root_url = root_url or repository_url()
    max_depth = max_depth if max_depth is not None else _env_int("CIC_SWREPO_MAX_DEPTH", 3)
    max_dirs = max_dirs if max_dirs is not None else _env_int("CIC_SWREPO_MAX_DIRS", 20000)
    workers = workers or _env_int("CIC_SWREPO_WORKERS", 16)
    timeout = timeout or _env_int("CIC_SWREPO_TIMEOUT_SECONDS", 15)

    started = time.monotonic()
    root_host = urlsplit(root_url).netloc
    root = {
        "name": root_path.rstrip("/").rsplit("/", 1)[-1],
        "path": root_path,
        "type": "dir",
        "url": root_url,
        "modified": None,
    }
    errors: list[dict] = []
    seen = {root_url}
    fetched = 0
    truncated = False

    root["children"] = parse_listing(fetch(root_url, timeout), root_url)
    fetched += 1
    level = [root]
    depth = 0

    with ThreadPoolExecutor(max_workers=workers) as pool:
        while level:
            depth += 1
            pending = []
            for parent in level:
                for child in parent["children"]:
                    child["path"] = f"{parent['path']}{child['name']}" + (
                        "/" if child["type"] == "dir" else ""
                    )
                    if child["type"] != "dir":
                        continue
                    child["children"] = []
                    url = child["url"]
                    if urlsplit(url).netloc != root_host or url in seen:
                        continue
                    # Deeper folders are mostly unpacked installer trees; the UI
                    # links them to swrepo instead of listing them.
                    if depth > max_depth or fetched + len(pending) >= max_dirs:
                        child["partial"] = "depth" if depth > max_depth else "limit"
                        truncated = True
                        continue
                    seen.add(url)
                    pending.append(child)

            results = pool.map(lambda node: _fetch_children(node, timeout), pending)
            level = []
            for node, (children, error) in zip(pending, results):
                fetched += 1
                if error:
                    node["partial"] = "error"
                    errors.append({"path": node["path"], "error": error})
                else:
                    node["children"] = children
                    level.append(node)

    totals = _summarise(root)
    return {
        "source": root_url,
        "generatedAt": datetime.now(IST).isoformat(timespec="seconds"),
        "durationMs": int((time.monotonic() - started) * 1000),
        "stats": {
            "directories": totals["dirs"],
            "files": totals["files"],
            "totalBytes": totals["bytes"],
            "listingsFetched": fetched,
            "truncated": truncated,
        },
        "errors": errors,
        "root": root,
    }


def _fetch_children(node: dict, timeout: float) -> tuple[list[dict], str | None]:
    error = None
    for _ in range(2):  # one retry: huge listings sometimes time out once
        try:
            return parse_listing(fetch(node["url"], timeout), node["url"]), None
        except HTTPError as exc:
            return [], f"{type(exc).__name__}: {exc}"
        except Exception as exc:  # one bad folder must not fail the whole crawl
            error = f"{type(exc).__name__}: {exc}"
    return [], error


def _summarise(node: dict) -> dict:
    """Fill in size, file count and folder count for every directory."""
    totals = {"dirs": 0, "files": 0, "bytes": 0}
    for child in node.get("children", []):
        if child["type"] == "dir":
            sub = _summarise(child)
            totals["dirs"] += 1 + sub["dirs"]
            totals["files"] += sub["files"]
            totals["bytes"] += sub["bytes"]
        else:
            totals["files"] += 1
            totals["bytes"] += child.get("size") or 0
    node["size"] = totals["bytes"]
    node["fileCount"] = totals["files"]
    node["dirCount"] = totals["dirs"]
    return totals


def save_index(index: dict, path: Path | None = None) -> Path:
    path = path or index_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temp_name = tempfile.mkstemp(dir=path.parent, prefix=".swrepo-", suffix=".json")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as stream:
            json.dump(index, stream, ensure_ascii=False, separators=(",", ":"))
        os.replace(temp_name, path)
    except BaseException:
        Path(temp_name).unlink(missing_ok=True)
        raise
    return path


def load_index(path: Path | None = None) -> dict | None:
    path = path or index_path()
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None




# --- Paths -------------------------------------------------------------------


def normalise_path(raw: str) -> str:
    """'/MATLAB//Matlab2026B' -> '/MATLAB/Matlab2026B/'; rejects '..' and the like."""
    if "\\" in raw or any(ord(char) < 32 for char in raw):
        raise ValueError("invalid path")
    parts = [part for part in raw.split("/") if part]
    if any(part in {".", ".."} for part in parts):
        raise ValueError("invalid path")
    return "/" + "".join(f"{part}/" for part in parts)


def folder_url(path: str) -> str:
    parts = [part for part in path.split("/") if part]
    return repository_url() + "".join(f"{quote(part, safe='')}/" for part in parts)


def _find(root: dict, path: str) -> dict | None:
    node = root
    for part in [part for part in path.split("/") if part]:
        node = next(
            (c for c in node.get("children", []) if c["type"] == "dir" and c["name"] == part),
            None,
        )
        if node is None:
            return None
    return node


def _ensure(root: dict, path: str) -> dict:
    """The folder at path, creating placeholder ancestors the cache lacks."""
    node, current = root, "/"
    for part in [part for part in path.split("/") if part]:
        current += f"{part}/"
        child = _find(node, f"/{part}/")
        if child is None:
            child = {
                "name": part,
                "path": current,
                "type": "dir",
                "url": folder_url(current),
                "modified": None,
                "children": [],
                "partial": "depth",
            }
            node.setdefault("children", []).append(child)
        node = child
    return node


# --- Cache -------------------------------------------------------------------


def _cached_index() -> dict | None:
    """The cached tree, reloaded when another worker has saved a newer file."""
    global _cache, _cache_path, _cache_mtime
    path = index_path()
    with _state_lock:
        if _cache_path != path:
            _cache, _cache_path, _cache_mtime = None, path, 0.0
        try:
            mtime = path.stat().st_mtime
        except OSError:
            return _cache
        if _cache is None or (mtime > _cache_mtime and _save_timer is None):
            loaded = load_index(path)
            if loaded is not None:
                _cache, _cache_mtime = loaded, mtime
        return _cache


def _set_cache(index: dict) -> None:
    global _cache, _cache_path
    with _state_lock:
        _cache, _cache_path = index, index_path()
        _schedule_save()


def _schedule_save() -> None:
    """Write the cache to disk shortly; bursts of clicks become one write."""
    global _save_timer
    with _state_lock:
        if _save_timer is None:
            _save_timer = threading.Timer(0.5, flush_saves)
            _save_timer.daemon = True
            _save_timer.start()


def flush_saves() -> None:
    global _save_timer, _cache_mtime
    with _state_lock:
        timer, _save_timer = _save_timer, None
        if timer is not None:
            timer.cancel()
        if _cache is None or _cache_path is None:
            return
        written = save_index(_cache, _cache_path)
        _cache_mtime = written.stat().st_mtime


def _carry_over(fresh: dict, cached: dict | None) -> None:
    """Keep cached subfolders the fresh read did not open, so caching survives."""
    if not cached:
        return
    previous = {c["name"]: c for c in cached.get("children", []) if c["type"] == "dir"}
    for child in fresh.get("children", []):
        old = previous.get(child["name"])
        if child["type"] != "dir" or old is None:
            continue
        if child.get("partial"):
            if "partial" not in old or old.get("children"):
                child["children"] = old.get("children", [])
                if "partial" in old:
                    child["partial"] = old["partial"]
                else:
                    child.pop("partial", None)
        else:
            _carry_over(child, old)


def _restat(index: dict) -> None:
    totals = _summarise(index["root"])
    index["stats"] = {
        **index.get("stats", {}),
        "directories": totals["dirs"],
        "files": totals["files"],
        "totalBytes": totals["bytes"],
    }
    index["updatedAt"] = datetime.now(IST).isoformat(timespec="seconds")


def _trim(node: dict, levels: int, totals: dict | None = None) -> dict:
    """Copy of node with children down to `levels`; deeper ones are omitted.

    Folders get totalSize/totalFiles from the last full read when known: Apache
    gives no folder sizes, and node["size"] only sums what has been listed.
    """
    out = {key: value for key, value in node.items() if key != "children"}
    if node["type"] == "dir":
        if totals:
            # A folder the read found no files under holds none (as of that read).
            out["totalSize"], out["totalFiles"] = totals["folders"].get(node.get("path"), (0, 0))
        if levels > 0:
            out["children"] = [
                _trim(child, levels - 1, totals) for child in node.get("children", [])
            ]
        else:
            out["childrenOmitted"] = True
    return out


def refresh_index() -> tuple[dict | None, str | None]:
    """Full crawl merged into the cache; on failure the cache and the error."""
    global _last_full_crawl
    with _crawl_lock:
        try:
            index = crawl()
        except Exception as exc:
            logger.warning("swrepo crawl failed: %s", exc)
            return _cached_index(), f"{type(exc).__name__}: {exc}"
        with _state_lock:
            current = _cached_index()
            _carry_over(index["root"], current["root"] if current else None)
            _restat(index)
            _set_cache(index)
            _last_full_crawl = time.monotonic()
        return index, None


def refresh_in_background() -> threading.Thread | None:
    """Start a full crawl unless one is running or one finished very recently."""
    global _background
    min_age = _env_int("CIC_SWREPO_INDEX_MIN_AGE_SECONDS", 30)
    if _last_full_crawl and time.monotonic() - _last_full_crawl < min_age:
        return None
    if _crawl_lock.locked():
        return None
    _background = threading.Thread(target=refresh_index, name="swrepo-refresh", daemon=True)
    _background.start()
    return _background


class FolderMissing(Exception):
    pass


def read_folder(path: str, levels: int) -> tuple[dict | None, list[dict], str | None]:
    """Read path from swrepo now, merge it into the cache and return it.

    Returns (node, errors, refresh_error). When swrepo cannot be reached the
    cached node is returned with refresh_error set (None if not cached).
    Raises FolderMissing when swrepo says the folder does not exist; the folder
    is dropped from the cache too.
    """
    try:
        fresh = crawl(folder_url(path), root_path=path, max_depth=levels - 1)
    except HTTPError as exc:
        if exc.code == 404:
            _forget(path)
            raise FolderMissing(path) from exc
        error = f"HTTPError: {exc.code}"
    except Exception as exc:
        error = f"{type(exc).__name__}: {exc}"
    else:
        with _state_lock:
            index = _cached_index() or _empty_index()
            node = _ensure(index["root"], path)
            _carry_over(fresh["root"], node)
            node["children"] = fresh["root"]["children"]
            node.pop("partial", None)
            node["checkedAt"] = fresh["generatedAt"]
            _restat(index)
            _set_cache(index)
            return _trim(node, levels, _totals()), fresh["errors"], None

    logger.warning("swrepo read of %s failed: %s", path, error)
    with _state_lock:
        index = _cached_index()
        node = _find(index["root"], path) if index else None
        return (_trim(node, levels, _totals()) if node else None), [], error


def _forget(path: str) -> None:
    if path == "/":
        return
    with _state_lock:
        index = _cached_index()
        parent_path = path.rstrip("/").rsplit("/", 1)[0] + "/"
        parent = _find(index["root"], parent_path) if index else None
        if parent is None:
            return
        name = path.rstrip("/").rsplit("/", 1)[-1]
        parent["children"] = [
            c for c in parent.get("children", []) if not (c["type"] == "dir" and c["name"] == name)
        ]
        _restat(index)
        _set_cache(index)


def _empty_index() -> dict:
    root_url = repository_url()
    return {
        "source": root_url,
        "generatedAt": None,
        "stats": {},
        "errors": [],
        "root": {"name": "", "path": "/", "type": "dir", "url": root_url, "modified": None,
                 "children": [], "partial": "depth"},
    }


# --- Endpoints ---------------------------------------------------------------


def _require_campus(request: Request) -> None:
    if not _is_allowed(request):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The software repository is available on the IIT Kharagpur network or VPN only.",
        )


def _json(request: Request, payload: dict, etag: str | None = None) -> Response:
    headers = {
        "Cache-Control": "private, no-cache",
        "Vary": "Accept-Encoding, X-Forwarded-For, X-Real-IP",
    }
    if etag:
        headers["ETag"] = etag
        if request.headers.get("if-none-match") == etag:
            return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    # Listings are repetitive JSON; gzip cuts them by roughly 10x.
    if len(body) > 1024 and "gzip" in request.headers.get("accept-encoding", "").lower():
        return Response(
            gzip.compress(body, compresslevel=6),
            media_type="application/json",
            headers={**headers, "Content-Encoding": "gzip"},
        )
    return Response(body, media_type="application/json", headers=headers)


@router.get("/index")
def get_repo_index(request: Request, depth: int = Query(3, ge=1, le=20)) -> Response:
    """Cached tree, instantly; a background crawl keeps it current."""
    _require_campus(request)
    index = _cached_index()
    error = None
    if index is None:
        index, error = refresh_index()
    else:
        refresh_in_background()
    if index is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The software repository could not be reached and no saved index exists.",
        )
    with _state_lock:
        payload = {key: value for key, value in index.items() if key != "root"}
        totals = _totals()
        payload["root"] = _trim(index["root"], depth, totals)
        payload["totalsAt"] = totals["at"] if totals else None
    payload["stale"] = error is not None
    if error:
        payload["refreshError"] = error
    return _json(request, payload)


@router.get("/list")
def list_folder(
    request: Request,
    path: str = "/",
    depth: int = Query(2, ge=1, le=3),
) -> Response:
    """One folder read live from swrepo now, `depth` levels deep.

    Send the previous ETag as If-None-Match to poll cheaply: 304 means the
    folder has not changed.
    """
    _require_campus(request)
    try:
        path = normalise_path(path)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid path.")
    try:
        node, errors, error = read_folder(path, depth)
    except FolderMissing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This folder no longer exists on the software repository.",
        )
    if node is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The software repository could not be reached.",
        )

    content = json.dumps(_without_check_times(node), sort_keys=True).encode("utf-8")
    etag = f'"{hashlib.sha1(content).hexdigest()}{"-stale" if error else ""}"'
    payload = {
        "path": path,
        "parent": None if path == "/" else path.rstrip("/").rsplit("/", 1)[0] + "/",
        "fetchedAt": datetime.now(IST).isoformat(timespec="seconds"),
        "stale": error is not None,
        "errors": errors,
        "node": node,
    }
    if error:
        payload["refreshError"] = error
    return _json(request, payload, etag)


MANIFEST_TTL_SECONDS = 60
_manifest_cache: dict[str, tuple[float, dict]] = {}
_manifest_locks: dict[str, threading.Lock] = {}
WINDOWS_FORBIDDEN = re.compile(r'[<>:"|?*\\\x00-\x1f]|[^\x00-\x7f]')


def _crawl_subtree(path: str) -> dict:
    """Every file below `path`, read live (reused for MANIFEST_TTL_SECONDS)."""
    with _state_lock:
        lock = _manifest_locks.setdefault(path, threading.Lock())
    # One crawl per folder at a time: a class running the same command waits for it.
    with lock:
        cached = _manifest_cache.get(path)
        if cached and time.monotonic() - cached[0] < MANIFEST_TTL_SECONDS:
            return cached[1]
        # A download must not miss files, so give big listings time to arrive.
        timeout = max(_env_int("CIC_SWREPO_TIMEOUT_SECONDS", 15), 60)
        result = crawl(folder_url(path), root_path=path, max_depth=64, timeout=timeout)
        _manifest_cache[path] = (time.monotonic(), result)
        for key, (when, _) in list(_manifest_cache.items()):
            if time.monotonic() - when >= MANIFEST_TTL_SECONDS:
                _manifest_cache.pop(key, None)
        return result


def _config_string(text: str) -> str:
    """A double-quoted value for a curl config file."""
    text = "".join(char for char in text if ord(char) >= 32)
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _output_name(relative: str, windows: bool) -> str:
    parts = [part for part in relative.split("/") if part]
    if windows:
        # Forbidden characters, and non-ASCII that PowerShell 5.1's pipe would mangle.
        parts = [WINDOWS_FORBIDDEN.sub("_", part).rstrip(" .") or "_" for part in parts]
    return "/".join(parts)


def _manifest_lines(result: dict, path: str, windows: bool) -> list[str]:
    base = "/" if path == "/" else path.rstrip("/").rsplit("/", 1)[0] + "/"
    lines = [
        f"# swrepo {path}: {result['stats']['files']} files, read {result['generatedAt']}",
    ]
    for error in result["errors"]:
        lines.append(f"# could not list {error['path']}: {error['error']}")
    stack = [result["root"]]
    while stack:
        node = stack.pop()
        for child in sorted(node.get("children", []), key=lambda item: item["name"]):
            if child["type"] == "dir":
                stack.append(child)
                continue
            output = _output_name(child["path"][len(base):], windows)
            lines.append(f"url = {_config_string(child['url'])}")
            lines.append(f"output = {_config_string(output)}")
    return lines


@router.get("/manifest")
def folder_manifest(
    request: Request,
    path: str = "/",
    target: str = Query("unix", alias="os", pattern="^(unix|windows)$"),
) -> Response:
    """A curl config listing every file below `path`, read live from swrepo.

    `curl -fsS <this url> | curl -fL -C - --create-dirs -K -` downloads the
    folder with its full layout, named after the folder, in the current
    directory. os=windows makes the file names valid on Windows.
    """
    _require_campus(request)
    try:
        path = normalise_path(path)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid path.")
    try:
        result = _crawl_subtree(path)
    except HTTPError as exc:
        if exc.code == 404:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="This folder no longer exists on the software repository.",
            )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The software repository could not be reached.",
        )
    except Exception:
        logger.exception("Manifest crawl of %s failed", path)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The software repository could not be reached.",
        )
    body = "\n".join(_manifest_lines(result, path, target == "windows")) + "\n"
    return Response(
        body.encode("utf-8"),
        media_type="text/plain; charset=utf-8",
        headers={"Cache-Control": "private, no-store"},
    )


def _without_check_times(node: dict) -> dict:
    out = {key: value for key, value in node.items() if key not in {"checkedAt", "children"}}
    if "children" in node:
        out["children"] = [_without_check_times(child) for child in node["children"]]
    return out


if __name__ == "__main__":
    # Manual run: python repo_index.py  -> crawls swrepo and writes the JSON.
    logging.basicConfig(level=logging.INFO)
    result = crawl()
    written = save_index(result)
    summary = {
        "written": str(written),
        "durationMs": result["durationMs"],
        "stats": result["stats"],
        "errors": len(result["errors"]),
    }
    print(json.dumps(summary, indent=2))
