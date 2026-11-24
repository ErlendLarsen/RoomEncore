"""Play history and time-of-day suggestions.

Items are built from the stored row, not a provider, so plays from a provider
that has since been removed still list. Handlers are async so the shared SQLite
connection is only touched on the event loop.
"""

from __future__ import annotations

import time
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response

from roomencore.history.store import Play
from roomencore.history.suggest import WINDOW_S, suggest
from roomencore.settings import location

router = APIRouter()
Limit = Annotated[int, Query(ge=1, le=50)]


def _played_at(at: float) -> str:
    return datetime.fromtimestamp(at, UTC).isoformat().replace("+00:00", "Z")


def _item(play: Play) -> dict:
    return play.to_item().to_json()


def _now_playing_refs(request: Request, room_id: str | None) -> set[str]:
    registry = request.app.state.registry
    refs: set[str] = set()
    for group in request.app.state.store.snapshot().groups.values():
        if group.playback != "playing" or group.track is None or not group.track.uri:
            continue
        if room_id is not None and room_id not in group.member_ids:
            continue
        ref = registry.ref_for_uri(group.track.uri)
        if ref is not None:
            refs.add(ref)
    return refs


@router.get("/history/recent")
async def recent(request: Request, limit: Limit = 20, room_id: str | None = None) -> dict:
    plays = request.app.state.history.recent(limit, room_id)
    return {"items": [{**_item(p), "played_at": _played_at(p.at), "rooms": list(p.rooms)}
                      for p in plays]}


@router.get("/suggestions")
async def suggestions(request: Request, limit: Limit = 10,
                      room_id: str | None = None) -> dict:
    now = time.time()
    plays = request.app.state.history.plays_since(now - WINDOW_S)
    tz = location.tz(request.app.state.settings_store)
    found = suggest(plays, now, tz, limit, room_id,
                    exclude_refs=_now_playing_refs(request, room_id))
    return {"items": [{**_item(s.play), "score": round(s.score, 3)} for s in found]}


@router.delete("/history", status_code=204)
async def clear(request: Request) -> Response:
    request.app.state.history.clear()
    return Response(status_code=204)
