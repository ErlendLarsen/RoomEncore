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

from roomencore.history import shelves
from roomencore.history.store import Play

router = APIRouter()
Limit = Annotated[int, Query(ge=1, le=50)]


def _played_at(at: float) -> str:
    return datetime.fromtimestamp(at, UTC).isoformat().replace("+00:00", "Z")


def _item(play: Play) -> dict:
    return play.to_item().to_json()


@router.get("/history/recent")
async def recent(request: Request, limit: Limit = 20, speaker_id: str | None = None) -> dict:
    plays = request.app.state.history.recent(limit, speaker_id)
    return {"items": [{**_item(p), "played_at": _played_at(p.at), "speakers": list(p.speakers)}
                      for p in plays]}


@router.get("/suggestions")
async def suggestions(request: Request, limit: Limit = 10,
                      speaker_id: str | None = None) -> dict:
    now = time.time()
    st = request.app.state
    found = shelves.suggestions(st.history, st.settings_store, st.store, st.registry,
                                now, limit, speaker_id)
    return {"items": [{**_item(s.play), "score": round(s.score, 3)} for s in found]}


@router.delete("/history", status_code=204)
async def clear(request: Request) -> Response:
    request.app.state.history.clear()
    return Response(status_code=204)
