"""SQLite file for RoomEncore state that must survive restarts."""

import sqlite3
from pathlib import Path


def _rename_keys(column: str, keys: list[str]) -> str:
    """SQL expression replacing the JSON key tokens `"room...":` with `"speaker...":`."""
    expr = column
    for key in keys:
        expr = f"replace({expr}, '\"{key}\":', '\"{key.replace('room', 'speaker')}\":')"
    return expr


MIGRATIONS: list[str] = [
    "CREATE TABLE scenes (id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL)",
    "CREATE TABLE automations (id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL)",
    "CREATE TABLE automation_runs (id INTEGER PRIMARY KEY, automation_id TEXT NOT NULL,"
    " at REAL NOT NULL, trigger TEXT NOT NULL, ok INTEGER NOT NULL, error TEXT)",
    "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    "CREATE TABLE plays (id INTEGER PRIMARY KEY, at REAL NOT NULL, ref TEXT NOT NULL,"
    " kind TEXT NOT NULL, title TEXT NOT NULL, subtitle TEXT, art_url TEXT,"
    " provider TEXT NOT NULL, group_id TEXT NOT NULL, rooms TEXT NOT NULL,"
    " origin TEXT NOT NULL, context TEXT)",
    "CREATE INDEX plays_at ON plays(at)",
    "ALTER TABLE automation_runs ADD COLUMN skipped TEXT",
    "CREATE TABLE party (id INTEGER PRIMARY KEY CHECK (id = 1), group_id TEXT NOT NULL,"
    " service TEXT NOT NULL, code TEXT NOT NULL, approval INTEGER NOT NULL,"
    " max_waiting INTEGER NOT NULL, max_total INTEGER, started_at REAL NOT NULL)",
    "CREATE TABLE party_guests (id INTEGER PRIMARY KEY, name TEXT NOT NULL,"
    " token_hash TEXT NOT NULL UNIQUE, blocked INTEGER NOT NULL DEFAULT 0,"
    " joined_at REAL NOT NULL)",
    "CREATE TABLE party_requests (id INTEGER PRIMARY KEY, guest_id INTEGER NOT NULL,"
    " ref TEXT NOT NULL, title TEXT NOT NULL, artist TEXT, art TEXT, uri TEXT NOT NULL,"
    " status TEXT NOT NULL, created_at REAL NOT NULL)",
    "ALTER TABLE plays RENAME COLUMN rooms TO speakers",
    # The rooms -> speakers rename: rewrite the JSON key tokens in stored bodies (never values).
    "UPDATE scenes SET body = "
    + _rename_keys("body", ["rooms", "room_id", "coordinator_room_id"]),
    "UPDATE automations SET body = replace("
    + _rename_keys("body", ["rooms", "room", "room_id", "room_ids"])
    + ", '\"room_playing\"', '\"speaker_playing\"')",
]


def open_db(path: Path) -> sqlite3.Connection:
    """Open (creating if needed) the database at `path` and apply pending migrations."""
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, check_same_thread=False)
    with conn:
        conn.execute("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)")
    current = conn.execute("SELECT MAX(version) FROM schema_version").fetchone()[0] or 0
    for version, sql in enumerate(MIGRATIONS, start=1):
        if version > current:
            with conn:
                conn.execute(sql)
                conn.execute("INSERT INTO schema_version (version) VALUES (?)", (version,))
    return conn
