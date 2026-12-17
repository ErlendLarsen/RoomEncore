"""Played songs leave the queue by themselves, as in Spotify: the queue shows the song that is
playing and what comes after it. Only while the queue plays in order (no shuffle or repeat, where
"before the current song" does not mean "already played") and only on the speakers' own queue."""
from __future__ import annotations

import asyncio
import contextlib
import logging

from roomencore.settings.store import SettingsStore
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateChanged, StateStore

log = logging.getLogger(__name__)


class QueueTidy:
    def __init__(self, state: StateStore, backend: SonosBackend, settings: SettingsStore) -> None:
        self._store, self._backend, self._settings = state, backend, settings
        self._busy: set[str] = set()
        self._tasks: set[asyncio.Task] = set()
        self._listener: asyncio.Task | None = None

    async def start(self) -> None:
        ready = asyncio.Event()
        self._listener = asyncio.create_task(self._listen(ready))
        await ready.wait()

    async def stop(self) -> None:
        tasks = [t for t in (self._listener, *self._tasks) if t]
        for t in tasks:
            t.cancel()
        for t in tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await t
        self._tasks.clear()

    async def drain(self) -> None:
        while self._tasks:
            await asyncio.gather(*list(self._tasks), return_exceptions=True)

    async def _listen(self, ready: asyncio.Event) -> None:
        async with self._store.subscribe() as events:
            ready.set()
            async for event in events:
                await self.handle(event)

    async def handle(self, event) -> None:
        try:
            if not isinstance(event, StateChanged) or not self._settings.tidy_queue():
                return
            for g in event.state.groups.values():
                played = g.queue_position
                if (played and g.playback == "playing" and not g.shuffle and g.repeat == "off"
                        and g.id not in self._busy):
                    self._busy.add(g.id)
                    task = asyncio.create_task(self._remove(g.id, played))
                    self._tasks.add(task)
                    task.add_done_callback(self._tasks.discard)
        except Exception:
            log.exception("queue tidy: failed to handle %s", type(event).__name__)

    async def _remove(self, group_id: str, played: int) -> None:
        try:
            await self._backend.queue_remove_range(group_id, 0, played)
        except Exception as exc:  # noqa: BLE001 - tidying must never disturb playback
            log.warning("queue tidy failed on %s: %s: %s", group_id, type(exc).__name__, exc)
        finally:
            self._busy.discard(group_id)
