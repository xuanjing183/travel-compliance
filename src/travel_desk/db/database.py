"""Connection helpers and database initialization.

Business data uses short-lived synchronous connections (SQLite is local and the
write volume is small); LangGraph checkpoints live in a separate database file
and are accessed asynchronously by `AsyncSqliteSaver` (see workflow/persistence).
"""
from __future__ import annotations

import sqlite3
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from travel_desk.config import Settings
from travel_desk.db.schema import SCHEMA_SQL, SCHEMA_VERSION
from travel_desk.db.seed import reset_demo_data, seed_if_empty


def connect(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


@contextmanager
def db_session(path: Path) -> Iterator[sqlite3.Connection]:
    """Transactional write session: commit on success, roll back on error."""
    conn = connect(path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


@contextmanager
def read_session(path: Path) -> Iterator[sqlite3.Connection]:
    conn = connect(path)
    try:
        yield conn
    finally:
        conn.close()


class SchemaMismatchError(RuntimeError):
    """The database file was created by a different schema version."""


def _migrate_v1_to_v2(conn: sqlite3.Connection) -> None:
    """Stable regression-set numbering for display; existing sets keep chronological #01..#N."""
    cols = {row[1] for row in conn.execute("PRAGMA table_info(eval_sets)")}
    if "set_no" not in cols:
        conn.execute("ALTER TABLE eval_sets ADD COLUMN set_no INTEGER NOT NULL DEFAULT 0")
    rows = conn.execute("SELECT id, set_no FROM eval_sets ORDER BY created_at ASC, id ASC").fetchall()
    next_no = max([row["set_no"] or 0 for row in rows] + [0]) + 1
    for row in rows:
        if not row["set_no"]:
            conn.execute("UPDATE eval_sets SET set_no=? WHERE id=?", (next_no, row["id"]))
            next_no += 1
    max_no = conn.execute("SELECT COALESCE(MAX(set_no),0) FROM eval_sets").fetchone()[0]
    current = conn.execute("SELECT value FROM meta WHERE key='eval_set_seq'").fetchone()
    if current is None or int(current["value"] or 0) < max_no:
        conn.execute(
            "INSERT INTO meta(key,value) VALUES ('eval_set_seq',?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (str(max_no),),
        )


def initialize_database(settings: Settings) -> None:
    settings.db_path.parent.mkdir(parents=True, exist_ok=True)
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    with db_session(settings.db_path) as conn:
        found = conn.execute("PRAGMA user_version").fetchone()[0]
        if found not in (0, 1, SCHEMA_VERSION):
            # No silent migration: refuse to run against an incompatible file.
            raise SchemaMismatchError(
                f"{settings.db_path.name} has schema version {found}, expected {SCHEMA_VERSION};"
                " delete the local data directory or point TRAVEL_DESK_DATA_DIR elsewhere"
            )
        conn.execute("PRAGMA journal_mode = WAL")
        if found == 1:
            _migrate_v1_to_v2(conn)
        conn.executescript(SCHEMA_SQL)
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        seed_if_empty(conn, settings)
        conn.execute("INSERT OR IGNORE INTO meta(key,value) VALUES ('policy_memory_generation',?)", (uuid.uuid4().hex,))


def reset_database(settings: Settings) -> None:
    """Admin demo reset: drop dynamic data and restore the seed state."""
    with db_session(settings.db_path) as conn:
        reset_demo_data(conn, settings)
