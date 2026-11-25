"""Automation persistence in SQLite, plus the per-automation run log."""

from __future__ import annotations

import json
import sqlite3
from typing import Any

from roomencore.automations.model import DEFAULT_COOLDOWN_S, Automation
from roomencore.automations.registry import Registry
from roomencore.errors import InvalidRequest, NotFound
from roomencore.scenes.store import slugify

RUN_LOG_SIZE = 50


class AutomationStore:
    def __init__(self, conn: sqlite3.Connection, registry: Registry) -> None:
        self._conn = conn
        self.registry = registry

    def validate(self, draft: dict[str, Any]) -> dict[str, Any]:
        """Check a client draft and return the normalised body (without id/name)."""
        name = draft.get("name")
        if not isinstance(name, str) or not name.strip():
            raise InvalidRequest("automation name is empty")
        cooldown = draft.get("cooldown_s", DEFAULT_COOLDOWN_S)
        if isinstance(cooldown, bool) or not isinstance(cooldown, int) or cooldown < 0:
            raise InvalidRequest("cooldown_s must be a whole number ≥ 0")
        enabled = draft.get("enabled", True)
        if not isinstance(enabled, bool):
            raise InvalidRequest("enabled must be true or false")
        body: dict[str, Any] = {"enabled": enabled, "cooldown_s": cooldown}
        for kind in ("triggers", "conditions", "actions"):
            items = draft.get(kind) or []
            if not isinstance(items, list):
                raise InvalidRequest(f"{kind} must be a list")
            for cfg in items:
                self.registry.validate(kind, cfg)
            body[kind] = items
        if not body["actions"]:
            raise InvalidRequest("automation needs at least one action")
        return body

    def list(self) -> list[Automation]:
        rows = self._conn.execute("SELECT id, name, body FROM automations ORDER BY name, id")
        return [_decode(*r) for r in rows.fetchall()]

    def get(self, id: str) -> Automation:
        row = self._conn.execute(
            "SELECT id, name, body FROM automations WHERE id = ?", (id,)).fetchone()
        if row is None:
            raise NotFound(f"unknown automation {id}")
        return _decode(*row)

    def create(self, draft: dict[str, Any]) -> Automation:
        body = self.validate(draft)
        name = draft["name"].strip()
        base = slugify(name) if slugify(name) != "scene" else "automation"
        with self._conn:
            taken = {r[0] for r in self._conn.execute("SELECT id FROM automations")}
            id, n = base, 2
            while id in taken:
                id, n = f"{base}-{n}", n + 1
            self._conn.execute("INSERT INTO automations (id, name, body) VALUES (?, ?, ?)",
                               (id, name, json.dumps(body)))
        return self.get(id)

    def duplicate(self, id: str) -> Automation:
        src = self.get(id).to_dict()
        del src["id"]
        return self.create({**src, "name": f"{src['name']} copy", "enabled": False})

    def update(self, id: str, draft: dict[str, Any]) -> Automation:
        if "enabled" not in draft:  # the editor's draft leaves it out; keep what is stored
            draft = {**draft, "enabled": self.get(id).enabled}
        body = self.validate(draft)
        with self._conn:
            cur = self._conn.execute("UPDATE automations SET name = ?, body = ? WHERE id = ?",
                                     (draft["name"].strip(), json.dumps(body), id))
        if cur.rowcount == 0:
            raise NotFound(f"unknown automation {id}")
        return self.get(id)

    def set_enabled(self, id: str, enabled: bool) -> Automation:
        a = self.get(id)
        body = {**a.to_dict(), "enabled": enabled}
        del body["id"], body["name"]
        with self._conn:
            self._conn.execute("UPDATE automations SET body = ? WHERE id = ?",
                               (json.dumps(body), id))
        return self.get(id)

    def delete(self, id: str) -> None:
        with self._conn:
            cur = self._conn.execute("DELETE FROM automations WHERE id = ?", (id,))
            self._conn.execute("DELETE FROM automation_runs WHERE automation_id = ?", (id,))
        if cur.rowcount == 0:
            raise NotFound(f"unknown automation {id}")

    def add_run(self, id: str, trigger: str, ok: bool, error: str | None, at: float) -> None:
        self._insert(id, trigger, int(ok), error, None, at)

    def add_skip(self, id: str, trigger: str, reason: str, at: float) -> None:
        self._insert(id, trigger, 0, None, reason, at)

    def _insert(self, id: str, trigger: str, ok: int, error: str | None,
                skipped: str | None, at: float) -> None:
        """Insert a row, then trim that kind (real runs vs skips) to RUN_LOG_SIZE."""
        kind = "skipped IS NULL" if skipped is None else "skipped IS NOT NULL"
        with self._conn:
            self._conn.execute(
                "INSERT INTO automation_runs (automation_id, at, trigger, ok, error, skipped)"
                " VALUES (?, ?, ?, ?, ?, ?)", (id, at, trigger, ok, error, skipped))
            self._conn.execute(
                f"DELETE FROM automation_runs WHERE automation_id = ? AND {kind} AND id NOT IN"
                f" (SELECT id FROM automation_runs WHERE automation_id = ? AND {kind}"
                "  ORDER BY at DESC, id DESC LIMIT ?)", (id, id, RUN_LOG_SIZE))

    def runs(self, id: str, limit: int = RUN_LOG_SIZE) -> list[dict[str, Any]]:
        rows = self._conn.execute(
            "SELECT at, trigger, ok, error, skipped FROM automation_runs WHERE automation_id = ?"
            " ORDER BY at DESC, id DESC LIMIT ?", (id, limit)).fetchall()
        return [_run(r) for r in rows]

    def last_run(self, id: str) -> dict[str, Any] | None:
        row = self._conn.execute(
            "SELECT at, trigger, ok, error, skipped FROM automation_runs"
            " WHERE automation_id = ? AND skipped IS NULL ORDER BY at DESC, id DESC LIMIT 1",
            (id,)).fetchone()
        return _run(row) if row else None


def _run(r: tuple) -> dict[str, Any]:
    at, trigger, ok, error, skipped = r
    return {"at": at, "trigger": trigger, "ok": bool(ok), "error": error, "skipped": skipped}


def _decode(id: str, name: str, body: str) -> Automation:
    return Automation.from_dict({**json.loads(body), "id": id, "name": name})
