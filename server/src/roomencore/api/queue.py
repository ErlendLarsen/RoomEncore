"""Queue endpoints. The queue is the speakers' own Sonos queue."""

from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Response
from pydantic import BaseModel, Field

from roomencore.api.deps import get_backend, get_store
from roomencore.errors import RoomEncoreError, error_code
from roomencore.model import to_jsonable
from roomencore.sonos.backend import EnqueueMode, SonosBackend
from roomencore.state import StateStore

log = logging.getLogger(__name__)
router = APIRouter(prefix="/groups/{group_id}/queue")
Backend = Annotated[SonosBackend, Depends(get_backend)]
Store = Annotated[StateStore, Depends(get_store)]


class Enqueue(BaseModel):
    uri: str = Field(min_length=1)
    metadata: str | None = None
    mode: EnqueueMode


class Move(BaseModel):
    from_position: int = Field(ge=0)
    to_position: int = Field(ge=0)


@router.get("")
async def get_queue(group_id: str, backend: Backend, store: Store,
                    offset: Annotated[int, Query(ge=0)] = 0,
                    limit: Annotated[int, Query(ge=1, le=500)] = 100) -> dict:
    items, total = await backend.get_queue(group_id, offset, limit)
    group = store.snapshot().groups.get(group_id)
    return {"items": to_jsonable(items), "total": total,
            "queue_version": group.queue_version if group else 0}


async def _run_enqueue(backend: SonosBackend, store: StateStore, group_id: str,
                       body: Enqueue) -> None:
    try:
        await backend.enqueue(group_id, body.uri, body.metadata, body.mode)
    except RoomEncoreError as exc:
        log.warning("Enqueue on %s failed: %s", group_id, exc)
        store.enqueue_failed(group_id, error_code(exc)[1], str(exc))


@router.post("", status_code=202)
async def enqueue(group_id: str, body: Enqueue, backend: Backend, store: Store,
                  tasks: BackgroundTasks) -> dict:
    tasks.add_task(_run_enqueue, backend, store, group_id, body)
    return {"accepted": True}


@router.delete("", status_code=204)
async def clear(group_id: str, backend: Backend) -> Response:
    await backend.queue_clear(group_id)
    return Response(status_code=204)


@router.delete("/{position}", status_code=204)
async def remove(group_id: str, position: int, backend: Backend) -> Response:
    await backend.queue_remove(group_id, position)
    return Response(status_code=204)


@router.post("/move", status_code=204)
async def move(group_id: str, body: Move, backend: Backend) -> Response:
    await backend.queue_move(group_id, body.from_position, body.to_position)
    return Response(status_code=204)


@router.post("/{position}/play", status_code=204)
async def play_position(group_id: str, position: int, backend: Backend) -> Response:
    await backend.queue_play(group_id, position)
    return Response(status_code=204)
