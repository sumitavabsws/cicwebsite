"""Packet Runner easter egg: a top-five leaderboard with one entry per connection.

Scores come from the browser, so they can never be fully trusted. To limit cheating,
the server opens each game ("run") itself and rejects any score higher than the
game's top speed could reach in the time since that run started. Each run can
submit only one score. A replayed run, or a run submitted from another address,
is refused.

Only the five best connections are kept, plus open runs for at most two hours.
Public responses mask the middle of every address unless
CIC_PACKET_RUNNER_FULL_IP is set to 1.
"""

import os
import sqlite3
import threading
import time
from contextlib import closing
from ipaddress import ip_address, ip_network
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/packet-runner", tags=["packet-runner"])
BASE_DIR = Path(__file__).resolve().parent
# Kept outside content/ so deploying content files never replaces live scores.
DEFAULT_DB_PATH = BASE_DIR / "data" / "packet_runner.sqlite3"
DB_PATH = None  # Explicit override used by tests.

BOARD_SIZE = 5
# The game's top speed is 13 px per 60 Hz frame and 100 px make 1 MB, so 7.8 MB/s.
# Keep in step with packetRunnerEngine.js: no power-up may raise the scoring rate.
MAX_MB_PER_SECOND = 7.8
SCORE_GRACE_MB = 2.0
MAX_SCORE = 100_000.0
RUN_TTL_SECONDS = 2 * 60 * 60
RUN_LIMIT_PER_PLAYER = 30
RUN_LIMIT_WINDOW_SECONDS = 10 * 60
MAX_OPEN_RUNS = 5_000

_prepared = set()
_prepare_lock = threading.Lock()


def _peer_ip(request: Request) -> str:
    return request.client.host if request.client else ""


# main.py replaces this with its proxy-aware resolver, so X-Forwarded-For is only
# honoured from trusted proxies and players cannot spoof another address.
_resolve_ip = _peer_ip


def configure(resolve_ip):
    global _resolve_ip
    _resolve_ip = resolve_ip


class ScoreSubmission(BaseModel):
    score: float = Field(ge=0, le=MAX_SCORE, allow_inf_nan=False)


def database_path():
    if DB_PATH is not None:
        return Path(DB_PATH)
    configured = os.getenv("CIC_PACKET_RUNNER_DB", "").strip()
    path = Path(configured) if configured else DEFAULT_DB_PATH
    return path if path.is_absolute() else BASE_DIR / path


def _connect():
    path = database_path()
    key = str(path)
    if key not in _prepared:
        with _prepare_lock:
            path.parent.mkdir(parents=True, exist_ok=True)
            _prepared.add(key)
    db = sqlite3.connect(path, timeout=10)
    db.execute("CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, player TEXT NOT NULL, started REAL NOT NULL)")
    db.execute("CREATE INDEX IF NOT EXISTS runs_by_player ON runs (player, started)")
    db.execute("CREATE TABLE IF NOT EXISTS board (player TEXT PRIMARY KEY, score REAL NOT NULL, achieved REAL NOT NULL)")
    return db


def player_key(ip):
    """One key per connection: the IPv4 address, or the /64 network for IPv6.

    A single IPv6 host can use many addresses within its /64, which would otherwise
    let one player fill the whole board.
    """
    try:
        address = ip_address(str(ip).strip())
    except ValueError:
        return None
    if address.version == 6 and address.ipv4_mapped:
        address = address.ipv4_mapped
    if address.version == 6:
        return str(ip_network(f"{address}/64", strict=False))
    return str(address)


def display_ip(key):
    if os.getenv("CIC_PACKET_RUNNER_FULL_IP", "").strip().lower() in {"1", "true", "yes"}:
        return key
    if "/" in key:
        groups = key.split("/")[0].split(":")
        return ":".join(groups[:2]) + ":*:*/64"
    octets = key.split(".")
    return f"{octets[0]}.{octets[1]}.*.{octets[3]}"


def _player(request: Request):
    key = player_key(_resolve_ip(request))
    if key is None:
        raise HTTPException(status_code=400, detail="Unable to identify your connection.")
    return key


def _board(db, player=None):
    rows = db.execute(
        "SELECT player, score FROM board ORDER BY score DESC, achieved ASC LIMIT ?", (BOARD_SIZE,)
    ).fetchall()
    return [
        {"rank": index + 1, "ip": display_ip(key), "score": score, "you": key == player}
        for index, (key, score) in enumerate(rows)
    ]


def read_board(player=None):
    with closing(_connect()) as db:
        return _board(db, player)


def start_run(player, now=None):
    now = time.time() if now is None else now
    with closing(_connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("DELETE FROM runs WHERE started < ?", (now - RUN_TTL_SECONDS,))
        recent = db.execute(
            "SELECT COUNT(*) FROM runs WHERE player = ? AND started >= ?",
            (player, now - RUN_LIMIT_WINDOW_SECONDS),
        ).fetchone()[0]
        open_runs = db.execute("SELECT COUNT(*) FROM runs").fetchone()[0]
        if recent >= RUN_LIMIT_PER_PLAYER or open_runs >= MAX_OPEN_RUNS:
            raise HTTPException(status_code=429, detail="Too many games started. Please wait a few minutes.")
        run_id = str(uuid4())
        db.execute("INSERT INTO runs VALUES (?, ?, ?)", (run_id, player, now))
    return run_id


def submit_score(run_id, player, score, now=None):
    now = time.time() if now is None else now
    score = round(float(score), 1)
    with closing(_connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        run = db.execute("SELECT player, started FROM runs WHERE id = ?", (str(run_id),)).fetchone()
        if run is None or run[0] != player:
            raise HTTPException(status_code=404, detail="This game was not found or has already been scored.")
        db.execute("DELETE FROM runs WHERE id = ?", (str(run_id),))
        accepted = score <= (now - run[1]) * MAX_MB_PER_SECOND + SCORE_GRACE_MB
        improved = False
        if accepted:
            previous = db.execute("SELECT score FROM board WHERE player = ?", (player,)).fetchone()
            if previous is None or score > previous[0]:
                db.execute(
                    "INSERT INTO board VALUES (?, ?, ?) ON CONFLICT(player) "
                    "DO UPDATE SET score = excluded.score, achieved = excluded.achieved",
                    (player, score, now),
                )
                # Ties keep the earlier holder: a newcomer must beat a score to replace it.
                db.execute(
                    "DELETE FROM board WHERE player NOT IN "
                    "(SELECT player FROM board ORDER BY score DESC, achieved ASC LIMIT ?)",
                    (BOARD_SIZE,),
                )
                improved = db.execute("SELECT 1 FROM board WHERE player = ?", (player,)).fetchone() is not None
        board = _board(db, player)
    rank = next((row["rank"] for row in board if row["you"]), None)
    return {"accepted": accepted, "improved": improved, "rank": rank, "leaderboard": board}


def _no_store(response: Response):
    response.headers["Cache-Control"] = "private, no-store, max-age=0"


@router.get("")
def get_leaderboard(request: Request, response: Response):
    _no_store(response)
    return {"size": BOARD_SIZE, "leaderboard": read_board(player_key(_resolve_ip(request)))}


@router.post("/runs")
def create_run(request: Request, response: Response):
    _no_store(response)
    return {"runId": start_run(_player(request))}


@router.post("/runs/{run_id}/score")
def record_score(run_id: UUID, submission: ScoreSubmission, request: Request, response: Response):
    _no_store(response)
    return submit_score(run_id, _player(request), submission.score)
