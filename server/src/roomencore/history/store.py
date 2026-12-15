"""Play history in SQLite: what was played, where, and when."""
from __future__ import annotations

import json
import sqlite3
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, cast

from roomencore.music.model import Item, Kind, parse_ref

RETENTION_S = 180 * 86400
MAX_ROWS = 20_000
PRUNE_EVERY_S = 3600

_COLS = "at, ref, kind, title, provider, group_id, speakers, origin, subtitle, art_url, context"


@dataclass(frozen=True)
class Play:
    at: float
    ref: str
    kind: str
    title: str
    provider: str
    group_id: str
    speakers: tuple[str, ...]
    origin: str  # "roomencore" | "external"
    subtitle: str | None = None
    art_url: str | None = None
    context: str | None = None  # "album\x1fartist" for external plays

    def to_item(self) -> Item:
        return Item(ref=self.ref, kind=cast(Kind, self.kind), title=self.title,
                    subtitle=self.subtitle, art_url=self.art_url, provider=self.provider)


def ref_label(ref: str) -> str:
    """A readable stand-in title; never the raw id (Spotify ids are full URIs)."""
    provider, kind, _ = parse_ref(ref)
    return f"{provider.capitalize()} {kind}"


def _decode(row: tuple[Any, ...]) -> Play:
    at, ref, kind, title, provider, group_id, speakers, origin, subtitle, art_url, context = row
    if title == ref.split(":", 2)[-1]:  # older rows used the raw id as title
        title = ref_label(ref)
    return Play(at, ref, kind, title, provider, group_id, tuple(json.loads(speakers)), origin,
                subtitle, art_url, context)


class HistoryStore:
    def __init__(self, conn: sqlite3.Connection,
                 clock: Callable[[], float] = time.time) -> None:
        self._conn = conn
        self._clock = clock
        self._last_prune: float | None = None
        self._cleared_at = float("-inf")

    def add(self, play: Play) -> None:
        if play.at <= self._cleared_at:  # started before "Clear play history"; lookup was in flight
            return
        with self._conn:
            self._conn.execute(
                f"INSERT INTO plays ({_COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (play.at, play.ref, play.kind, play.title, play.provider, play.group_id,
                 json.dumps(list(play.speakers)), play.origin, play.subtitle, play.art_url,
                 play.context))
        now = self._clock()
        if self._last_prune is None or now - self._last_prune >= PRUNE_EVERY_S:
            self.prune(now)

    def recent(self, limit: int, speaker_id: str | None = None) -> list[Play]:
        """Distinct by ref, newest first; each ref is its newest play (in `speaker_id` if given)."""
        where, args = "", []
        if speaker_id is not None:
            where = ("WHERE EXISTS (SELECT 1 FROM json_each(plays.speakers) WHERE value = ?)")
            args.append(speaker_id)
        rows = self._conn.execute(
            f"SELECT {_COLS} FROM plays WHERE id IN"
            f" (SELECT id FROM (SELECT id, ref, MAX(at) FROM plays {where} GROUP BY ref))"
            " ORDER BY at DESC, id DESC LIMIT ?", (*args, limit))
        return [_decode(r) for r in rows.fetchall()]

    def plays_since(self, ts: float) -> list[Play]:
        rows = self._conn.execute(
            f"SELECT {_COLS} FROM plays WHERE at >= ? ORDER BY at, id", (ts,))
        return [_decode(r) for r in rows.fetchall()]

    def latest(self, group_id: str, origin: str | None = None) -> Play | None:
        sql = f"SELECT {_COLS} FROM plays WHERE group_id = ?"
        args: list[Any] = [group_id]
        if origin is not None:
            sql += " AND origin = ?"
            args.append(origin)
        row = self._conn.execute(sql + " ORDER BY at DESC, id DESC LIMIT 1", args).fetchone()
        return _decode(row) if row else None

    def latest_for(self, ref: str, group_id: str) -> Play | None:
        row = self._conn.execute(
            f"SELECT {_COLS} FROM plays WHERE ref = ? AND group_id = ?"
            " ORDER BY at DESC, id DESC LIMIT 1", (ref, group_id)).fetchone()
        return _decode(row) if row else None

    def clear(self) -> None:
        self._cleared_at = self._clock()
        with self._conn:
            self._conn.execute("DELETE FROM plays")

    def prune(self, now: float) -> int:
        """Drop rows past retention, then all but the newest MAX_ROWS."""
        self._last_prune = now
        with self._conn:
            n = self._conn.execute(
                "DELETE FROM plays WHERE at < ?", (now - RETENTION_S,)).rowcount
            n += self._conn.execute(
                "DELETE FROM plays WHERE id NOT IN"
                " (SELECT id FROM plays ORDER BY at DESC, id DESC LIMIT ?)",
                (MAX_ROWS,)).rowcount
        return n
