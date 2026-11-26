"""Party persistence in SQLite: one party, its guests and their song requests."""
from __future__ import annotations

import hashlib
import secrets
import sqlite3
import time

from roomencore.party.model import Guest, Party, PartyRequest, Status

_PARTY = "group_id, service, code, approval, max_waiting, max_total, started_at"
_GUEST = "id, name, blocked, joined_at"
_REQUEST = "id, guest_id, ref, title, artist, art, uri, status, created_at"
_SETTINGS = ("group_id", "service", "approval", "max_waiting", "max_total")


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _party(row: tuple) -> Party:
    return Party(row[0], row[1], row[2], bool(row[3]), row[4], row[5], row[6])


def _guest(row: tuple) -> Guest:
    return Guest(row[0], row[1], bool(row[2]), row[3])


class PartyStore:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn

    def get(self) -> Party | None:
        row = self._conn.execute(f"SELECT {_PARTY} FROM party").fetchone()
        return _party(row) if row else None

    def start(self, group_id: str, service: str, approval: bool, max_waiting: int,
              max_total: int | None) -> Party:
        """Start a party, replacing any existing one with its guests and requests."""
        with self._conn:
            self._clear()
            self._conn.execute(
                f"INSERT INTO party (id, {_PARTY}) VALUES (1, ?, ?, ?, ?, ?, ?, ?)",
                (group_id, service, secrets.token_urlsafe(16), int(approval), max_waiting,
                 max_total, time.time()))
        return self._current()

    def update(self, **settings: object) -> Party:
        """Change group_id, service, approval, max_waiting or max_total; guests stay."""
        values = {k: (int(v) if isinstance(v, bool) else v) for k, v in settings.items()
                  if k in _SETTINGS and (v is not None or k == "max_total")}
        if values:
            sets = ", ".join(f"{k} = ?" for k in values)
            with self._conn:
                self._conn.execute(f"UPDATE party SET {sets}", tuple(values.values()))
        return self._current()

    def rotate_code(self) -> Party:
        with self._conn:
            self._conn.execute("UPDATE party SET code = ?", (secrets.token_urlsafe(16),))
        return self._current()

    def stop(self) -> None:
        with self._conn:
            self._clear()

    def add_guest(self, name: str) -> tuple[Guest, str]:
        token = secrets.token_urlsafe(32)
        with self._conn:
            cur = self._conn.execute(
                "INSERT INTO party_guests (name, token_hash, joined_at) VALUES (?, ?, ?)",
                (name, _hash(token), time.time()))
        guest = self.guest_by_id(cur.lastrowid)
        assert guest is not None
        return guest, token

    def guest_by_token(self, token: str) -> Guest | None:
        row = self._conn.execute(f"SELECT {_GUEST} FROM party_guests WHERE token_hash = ?",
                                 (_hash(token),)).fetchone()
        return _guest(row) if row else None

    def guest_by_id(self, guest_id: int) -> Guest | None:
        row = self._conn.execute(f"SELECT {_GUEST} FROM party_guests WHERE id = ?",
                                 (guest_id,)).fetchone()
        return _guest(row) if row else None

    def guests(self) -> list[Guest]:
        rows = self._conn.execute(f"SELECT {_GUEST} FROM party_guests ORDER BY id").fetchall()
        return [_guest(r) for r in rows]

    def set_blocked(self, guest_id: int, blocked: bool) -> None:
        """Block or unblock; blocking rejects the guest's pending requests."""
        with self._conn:
            self._conn.execute("UPDATE party_guests SET blocked = ? WHERE id = ?",
                               (int(blocked), guest_id))
            if blocked:
                self._conn.execute("UPDATE party_requests SET status = 'rejected'"
                                   " WHERE guest_id = ? AND status = 'pending'", (guest_id,))

    def add_request(self, guest_id: int, ref: str, title: str, artist: str | None,
                    art: str | None, uri: str, status: Status) -> PartyRequest:
        with self._conn:
            cur = self._conn.execute(
                "INSERT INTO party_requests (guest_id, ref, title, artist, art, uri, status,"
                " created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (guest_id, ref, title, artist, art, uri, status, time.time()))
        request = self.request(cur.lastrowid)
        assert request is not None
        return request

    def request(self, request_id: int) -> PartyRequest | None:
        row = self._conn.execute(f"SELECT {_REQUEST} FROM party_requests WHERE id = ?",
                                 (request_id,)).fetchone()
        return PartyRequest(*row) if row else None

    def set_status(self, request_id: int, status: Status) -> PartyRequest | None:
        with self._conn:
            self._conn.execute("UPDATE party_requests SET status = ? WHERE id = ?",
                               (status, request_id))
        return self.request(request_id)

    def requests(self, limit: int = 100) -> list[PartyRequest]:
        rows = self._conn.execute(
            f"SELECT {_REQUEST} FROM party_requests ORDER BY id DESC LIMIT ?",
            (limit,)).fetchall()
        return [PartyRequest(*r) for r in rows]

    def guest_requests(self, guest_id: int) -> list[PartyRequest]:
        rows = self._conn.execute(
            f"SELECT {_REQUEST} FROM party_requests WHERE guest_id = ? ORDER BY id",
            (guest_id,)).fetchall()
        return [PartyRequest(*r) for r in rows]

    def _current(self) -> Party:
        party = self.get()
        assert party is not None, "no party"
        return party

    def _clear(self) -> None:
        for table in ("party", "party_guests", "party_requests"):
            self._conn.execute(f"DELETE FROM {table}")
