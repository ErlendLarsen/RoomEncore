"""WebSocket stream of household state, queue changes and enqueue errors."""

from __future__ import annotations

import asyncio
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from roomencore.auth import check_ws_token
from roomencore.model import to_jsonable
from roomencore.music.refs import annotate_refs
from roomencore.state import (
    AutomationRan,
    AutomationsChanged,
    EnqueueFailed,
    MusicEvent,
    PartyChanged,
    QueueChanged,
    ScenesChanged,
    SettingsChanged,
    StateChanged,
    StateStore,
)

router = APIRouter()
STATE_INTERVAL_S = 0.05  # at most one state message per 50 ms


def _state_message(websocket: WebSocket, store: StateStore) -> dict:
    state = to_jsonable(store.snapshot())
    return {"type": "state",
            "state": annotate_refs(state, websocket.app.state.registry.ref_for_uri)}


async def _send_events(websocket: WebSocket, store: StateStore) -> None:
    async with store.subscribe() as events:
        await websocket.send_json(_state_message(websocket, store))
        last_state = time.monotonic()
        async for event in events:
            if isinstance(event, StateChanged):
                wait = STATE_INTERVAL_S - (time.monotonic() - last_state)
                if wait > 0:
                    await asyncio.sleep(wait)
                await websocket.send_json(_state_message(websocket, store))  # latest state
                last_state = time.monotonic()
            elif isinstance(event, QueueChanged):
                await websocket.send_json({"type": "queue_changed", "group_id": event.group_id,
                                           "queue_version": event.queue_version})
            elif isinstance(event, EnqueueFailed):
                await websocket.send_json({"type": "error", "group_id": event.group_id,
                                           "error": event.error, "detail": event.detail})
            elif isinstance(event, ScenesChanged):
                await websocket.send_json({"type": "scenes_changed"})
            elif isinstance(event, SettingsChanged):
                await websocket.send_json({"type": "settings_changed"})
            elif isinstance(event, MusicEvent):
                await websocket.send_json(event.payload)
            elif isinstance(event, AutomationRan):
                await websocket.send_json({"type": "automation_ran", "id": event.id,
                                           "name": event.name, "ok": event.ok,
                                           "error": event.error, "trigger": event.trigger})
            elif isinstance(event, PartyChanged):
                await websocket.send_json({"type": "party_changed"})
            elif isinstance(event, AutomationsChanged):
                await websocket.send_json({"type": "automations_changed"})


def _client_gone(exc: BaseException) -> bool:
    """A send racing the client's disconnect is routine, not a server fault."""
    return isinstance(exc, WebSocketDisconnect) or (
        isinstance(exc, RuntimeError) and "websocket.close" in str(exc))


async def _receive(websocket: WebSocket) -> None:
    while True:
        message = await websocket.receive_json()
        if isinstance(message, dict) and message.get("type") == "ping":
            await websocket.send_json({"type": "pong"})


@router.websocket("/api/v1/ws")
async def stream(websocket: WebSocket) -> None:
    # Accept first: a close before accept reaches browsers as 1006, not 4401.
    await websocket.accept()
    if not check_ws_token(websocket):
        await websocket.close(code=4401)
        return
    store: StateStore = websocket.app.state.store
    tasks = [asyncio.create_task(_send_events(websocket, store)),
             asyncio.create_task(_receive(websocket))]
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            exc = task.exception()
            if exc and not _client_gone(exc):
                raise exc
    finally:
        for task in tasks:
            task.cancel()
