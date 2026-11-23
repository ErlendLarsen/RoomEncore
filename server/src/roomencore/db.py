"""SQLite file for RoomEncore state that must survive restarts."""

import sqlite3
from pathlib import Path

MIGRATIONS: list[str] = [
    "CREATE TABLE scenes (id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL)",
    "CREATE TABLE automations (id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL)",
    "CREATE TABLE automation_runs (id INTEGER PRIMARY KEY, automation_id TEXT NOT NULL,"
    " at REAL NOT NULL, trigger TEXT NOT NULL, ok INTEGER NOT NULL, error TEXT)",
    "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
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
