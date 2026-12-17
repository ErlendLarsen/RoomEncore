"""Queue endpoints. The queue is the speakers' own Sonos queue."""

from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Response
from pydantic import BaseModel, Field

from roomencore.api.deps import get_backend, get_registry, get_store
from roomencore.errors import RoomEncoreError, error_code
from roomencore.model import to_jsonable
from roomencore.music.play import Run, play_ref, safe_uri
from roomencore.music.radio import radio_ref
from roomencore.music.ref_registry import Registry
from roomencore.music.refs import annotate_refs
from roomencore.sonos.backend import EnqueueMode, SonosBackend
from roomencore.state import StateStore

log = logging.getLogger(__name__)
router = APIRouter(prefix="/groups/{group_id}/queue")
radio_router = APIRouter(prefix="/groups/{group_id}")  # fills the queue, lives beside it
Backend = Annotated[SonosBackend, Depends(get_backend)]
Store = Annotated[StateStore, Depends(get_store)]
Reg = Annotated[Registry, Depends(get_registry)]


class Enqueue(BaseModel):
    uri: str = Field(min_length=1)
    metadata: str | None = None
    mode: EnqueueMode


class PlayItem(BaseModel):
    ref: str = Field(min_length=1, max_length=500)
    mode: EnqueueMode = "play_now"
    context: str | None = Field(default=None, max_length=500)
    start: int | None = Field(default=None, ge=0)


class Radio(BaseModel):
    ref: str = Field(min_length=1, max_length=500)


class Move(BaseModel):
    from_position: int = Field(ge=0)
    to_position: int = Field(ge=0)


@router.get("")
async def get_queue(group_id: str, backend: Backend, store: Store, reg: Reg,
                    offset: Annotated[int, Query(ge=0)] = 0,
                    limit: Annotated[int, Query(ge=1, le=500)] = 100) -> dict:
    items, total = await backend.get_queue(group_id, offset, limit)
    group = store.snapshot().groups.get(group_id)
    return {"items": annotate_refs(to_jsonable(items), reg.ref_for_uri), "total": total,
            "queue_version": group.queue_version if group else 0}


async def _guarded(store: StateStore, group_id: str, run: Run) -> None:
    try:
        await run()
    except RoomEncoreError as exc:
        log.warning("Enqueue on %s failed: %s (%s)", group_id, exc, run.detail)
        store.enqueue_failed(group_id, error_code(exc)[1], str(exc))


@router.post("", status_code=202)
async def enqueue(group_id: str, body: Enqueue, backend: Backend, store: Store,
                  tasks: BackgroundTasks) -> dict:
    async def run() -> None:
        await backend.enqueue(group_id, body.uri, body.metadata, body.mode)
    run.detail = f"mode={body.mode} uri={safe_uri(body.uri)}"
    tasks.add_task(_guarded, store, group_id, run)
    return {"accepted": True}


@router.post("/items", status_code=202)
async def play_item(group_id: str, body: PlayItem, backend: Backend, store: Store,
                    registry: Reg, tasks: BackgroundTasks) -> dict:
    run = await play_ref(backend, store, registry, group_id, body.ref, body.mode,
                         body.context, body.start)
    tasks.add_task(_guarded, store, group_id, run)
    return {"accepted": True}


@radio_router.post("/radio", status_code=202)
async def radio(group_id: str, body: Radio, backend: Backend, store: Store,
                registry: Reg, tasks: BackgroundTasks) -> dict:
    run = await radio_ref(backend, store, registry, group_id, body.ref)
    tasks.add_task(_guarded, store, group_id, run)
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


@router.post("/clear-played", status_code=204)
async def clear_played(group_id: str, backend: Backend, store: Store) -> Response:
    """Drop the songs before the current one. The current song keeps playing."""
    group = store.snapshot().groups.get(group_id)
    played = group.queue_position if group else None
    if played:
        await backend.queue_remove_range(group_id, 0, played)
    return Response(status_code=204)


@router.post("/resume", status_code=204)
async def resume(group_id: str, backend: Backend) -> Response:
    """Back to the queue, at the track it was on before a station or episode took over."""
    await backend.resume_queue(group_id)
    return Response(status_code=204)


@router.post("/{position}/play", status_code=204)
async def play_position(group_id: str, position: int, backend: Backend) -> Response:
    await backend.queue_play(group_id, position)
    return Response(status_code=204)
