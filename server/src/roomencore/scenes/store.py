"""Scene persistence in SQLite."""

from __future__ import annotations

import json
import re
import sqlite3

from roomencore.errors import InvalidRequest, NotFound
from roomencore.model import to_jsonable
from roomencore.scenes.model import Scene, SceneDraft
from roomencore.sonos.sound import check_eq

SOURCE_KINDS = ("favorite", "playlist", "station")


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "scene"


def validate(draft: SceneDraft) -> None:
    if not draft.name.strip():
        raise InvalidRequest("scene name is empty")
    if not draft.speakers:
        raise InvalidRequest("scene needs at least one speaker")
    if any(not 0 <= r.volume <= 100 for r in draft.speakers):
        raise InvalidRequest("volume must be 0-100")
    for r in draft.speakers:
        check_eq(r.bass, r.treble)
    if draft.sleep_timer_min is not None and not 1 <= draft.sleep_timer_min <= 1439:
        raise InvalidRequest("sleep timer must be 1-1439 minutes")
    ids = [r.speaker_id for r in draft.speakers]
    if len(set(ids)) != len(ids):
        raise InvalidRequest("scene lists a speaker twice")
    if draft.coordinator_speaker_id not in {r.speaker_id for r in draft.speakers}:
        raise InvalidRequest("coordinator must be one of the scene speakers")
    if draft.source is not None and draft.source.kind not in SOURCE_KINDS:
        raise InvalidRequest("scene source must be a favorite, playlist or station")


def _encode(draft: SceneDraft) -> tuple[str, str]:
    body = to_jsonable(draft)
    del body["name"]
    return draft.name, json.dumps(body)


def _decode(id: str, name: str, body: str) -> Scene:
    d = SceneDraft.from_dict({**json.loads(body), "name": name})
    return Scene(
        id=id,
        name=d.name,
        speakers=d.speakers,
        coordinator_speaker_id=d.coordinator_speaker_id,
        source=d.source,
        shuffle=d.shuffle,
        repeat=d.repeat,
        crossfade=d.crossfade,
        sleep_timer_min=d.sleep_timer_min,
    )


class SceneStore:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn

    def list(self) -> list[Scene]:
        rows = self._conn.execute("SELECT id, name, body FROM scenes ORDER BY name, id")
        return [_decode(*r) for r in rows.fetchall()]

    def get(self, id: str) -> Scene:
        row = self._conn.execute("SELECT id, name, body FROM scenes WHERE id = ?", (id,)).fetchone()
        if row is None:
            raise NotFound(f"unknown scene {id}")
        return _decode(*row)

    def create(self, draft: SceneDraft) -> Scene:
        validate(draft)
        name, body = _encode(draft)
        base = slugify(name)
        with self._conn:
            taken = {r[0] for r in self._conn.execute("SELECT id FROM scenes")}
            id, n = base, 2
            while id in taken:
                id, n = f"{base}-{n}", n + 1
            self._conn.execute(
                "INSERT INTO scenes (id, name, body) VALUES (?, ?, ?)", (id, name, body)
            )
        return self.get(id)

    def update(self, id: str, draft: SceneDraft) -> Scene:
        validate(draft)
        name, body = _encode(draft)
        with self._conn:
            cur = self._conn.execute(
                "UPDATE scenes SET name = ?, body = ? WHERE id = ?", (name, body, id)
            )
        if cur.rowcount == 0:
            raise NotFound(f"unknown scene {id}")
        return self.get(id)

    def delete(self, id: str) -> None:
        with self._conn:
            cur = self._conn.execute("DELETE FROM scenes WHERE id = ?", (id,))
        if cur.rowcount == 0:
            raise NotFound(f"unknown scene {id}")
