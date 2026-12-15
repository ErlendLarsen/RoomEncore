"""Watches state events and writes what was played into the history store.

RoomEncore-started sources are recorded as containers and open a "session" for the group;
while it is open, track changes there are not recorded. With no session, a track that
keeps playing for 30 s is recorded as an external play. Nothing here may disturb playback:
lookups run in background tasks under a timeout, and every error is logged and swallowed.
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass

from roomencore.history.store import HistoryStore, Play, ref_label
from roomencore.model import Group, Track
from roomencore.music.model import Item, parse_ref
from roomencore.music.ref_registry import Registry
from roomencore.settings.store import SettingsStore
from roomencore.state import SourceStarted, StateChanged, StateStore

log = logging.getLogger(__name__)

TRACK_MIN_S = 30
SESSION_IDLE_S = 15 * 60
DEBOUNCE_S = 30 * 60
ALBUM_WINDOW_S = 2 * 3600
LOOKUP_TIMEOUT_S = 5
TICK_S = 5


@dataclass(frozen=True)
class _Pending:
    due: float
    uri: str


class HistoryRecorder:
    def __init__(self, state: StateStore, history: HistoryStore, settings: SettingsStore,
                 registry: Registry, clock: Callable[[], float] = time.time) -> None:
        self._store, self._history, self._settings = state, history, settings
        self._registry, self._clock = registry, clock
        self._sessions: set[str] = set()
        self._idle_since: dict[str, float] = {}
        self._playing_uri: dict[str, str] = {}
        self._pending: dict[str, _Pending] = {}
        self._groups: dict[str, Group] = {}
        self._tasks: set[asyncio.Task] = set()
        self._loops: list[asyncio.Task] = []

    # lifecycle -----------------------------------------------------------------
    async def start(self) -> None:
        ready = asyncio.Event()
        listener = asyncio.create_task(self._listen(ready))
        self._loops = [listener, asyncio.create_task(self._ticker())]
        waiter = asyncio.create_task(ready.wait())
        await asyncio.wait({waiter, listener}, return_when=asyncio.FIRST_COMPLETED)
        waiter.cancel()
        if listener.done():  # subscribing failed; the server still starts
            log.error("history: not recording", exc_info=listener.exception())

    async def stop(self) -> None:
        tasks = [*self._loops, *self._tasks]
        for t in tasks:
            t.cancel()
        for t in tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await t
        self._loops, self._tasks = [], set()
        self._pending.clear()

    async def drain(self) -> None:
        """Wait for background lookups and inserts to finish."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks), return_exceptions=True)

    async def _listen(self, ready: asyncio.Event) -> None:
        async with self._store.subscribe() as sub:
            ready.set()
            async for event in sub:
                await self.handle(event)

    async def _ticker(self) -> None:
        while True:
            await asyncio.sleep(TICK_S)
            await self.tick()

    # events --------------------------------------------------------------------
    async def handle(self, event) -> None:
        try:
            if not self._settings.history_enabled():
                return
            if isinstance(event, SourceStarted):
                self._source_started(event)
            elif isinstance(event, StateChanged):
                self._state_changed(event)
        except Exception:
            log.exception("history: failed to handle %s", type(event).__name__)

    async def tick(self) -> None:
        try:
            now = self._clock()
            for gid in self._sessions:
                g = self._groups.get(gid)
                if g is None or g.playback != "playing":
                    self._idle_since.setdefault(gid, now)
            for gid, since in list(self._idle_since.items()):
                if now - since >= SESSION_IDLE_S:
                    self._sessions.discard(gid)
                    del self._idle_since[gid]
            for gid, pending in list(self._pending.items()):
                if pending.due <= now:
                    del self._pending[gid]
                    if gid not in self._sessions and self._settings.history_enabled():
                        self._external(gid, pending.uri)
        except Exception:
            log.exception("history: tick failed")

    def _source_started(self, ev: SourceStarted) -> None:
        self._sessions.add(ev.group_id)
        self._idle_since.pop(ev.group_id, None)
        self._pending.pop(ev.group_id, None)
        self._spawn(self._record_source(ev, self._clock(), self._speakers(ev.group_id)))

    async def _record_source(self, ev: SourceStarted, at: float,
                             speakers: tuple[str, ...]) -> None:
        try:
            ref = await self._resolve(ev.item_id, ev.uri)
        except Exception:
            log.exception("history: failed to resolve %s", ev.uri)
            return
        if ref is None:
            log.debug("history: dropped source with no ref: %s", ev.uri)
            return

        def fallback() -> tuple[str, str | None, str | None]:
            if ev.title:
                return ev.title, None, ev.art_url
            return self._guess(ref, ev.group_id, ev.art_url)

        await self._record(ref, ev.group_id, speakers, at, "roomencore", None, fallback)

    def _state_changed(self, ev: StateChanged) -> None:
        now = self._clock()
        self._groups = dict(ev.state.groups)
        for gid in set(self._playing_uri) | set(ev.state.groups):
            g = ev.state.groups.get(gid)
            uri = g.track.uri if g is not None and g.track is not None else None
            if g is None or g.playback != "playing":
                self._pending.pop(gid, None)
                self._playing_uri.pop(gid, None)
                self._idle_since.setdefault(gid, now)
                continue
            self._idle_since.pop(gid, None)
            if not uri:
                self._pending.pop(gid, None)
                self._playing_uri.pop(gid, None)
            elif self._playing_uri.get(gid) != uri:
                self._playing_uri[gid] = uri
                self._pending[gid] = _Pending(now + TRACK_MIN_S, uri)

    def _external(self, gid: str, uri: str) -> None:
        ref = self._registry.ref_for_uri(uri)
        if ref is None:
            log.debug("history: dropped external track with no ref: %s", uri)
            return
        g = self._groups.get(gid)
        t: Track | None = g.track if g is not None and g.track and g.track.uri == uri else None
        context = f"{t.album}\x1f{t.artist or ''}" if t is not None and t.album else None
        if context is not None:
            last = self._history.latest(gid, "external")
            # same album, whatever the artist: a compilation changes artist on every track
            if (last is not None and last.context is not None
                    and last.context.split("\x1f")[0] == t.album
                    and self._clock() - last.at < ALBUM_WINDOW_S):
                return

        def fallback() -> tuple[str, str | None, str | None]:
            if t is not None and t.title:
                return t.title, t.artist, t.art_url
            return ref_label(ref), None, None

        self._spawn(self._record(ref, gid, self._speakers(gid), self._clock(), "external",
                                 context, fallback))

    # helpers -------------------------------------------------------------------
    async def _resolve(self, item_id: str | None, uri: str) -> str | None:
        if item_id:
            with contextlib.suppress(Exception):
                parse_ref(item_id)
                return item_id
            if item_id.startswith("FV:"):
                ref = await self._favourite_ref(item_id)
                if ref is not None:
                    return ref
        return self._registry.ref_for_uri(uri)

    async def _favourite_ref(self, fid: str) -> str | None:
        lookup = getattr(self._registry.peek("sonos"), "favourite_ref", None)
        if lookup is None:
            return None
        try:
            return await asyncio.wait_for(lookup(fid), LOOKUP_TIMEOUT_S)
        except Exception:
            log.debug("history: favourite lookup failed for %s", fid)
            return None

    def _guess(self, ref: str, gid: str,
               art: str | None) -> tuple[str, str | None, str | None]:
        """No item and no title: name an album or track from what the group plays."""
        g = self._store.snapshot().groups.get(gid) or self._groups.get(gid)
        t = g.track if g is not None else None
        kind = parse_ref(ref)[1]
        name = (t.album if kind == "album" else t.title if kind == "track" else None) if t else None
        if name:
            return name, t.artist, art or t.art_url
        return ref_label(ref), None, art

    def _speakers(self, gid: str) -> tuple[str, ...]:
        g = self._store.snapshot().groups.get(gid) or self._groups.get(gid)
        return tuple(g.member_ids) if g is not None else (gid,)

    def _spawn(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _record(self, ref: str, gid: str, speakers: tuple[str, ...], at: float,
                      origin: str, context: str | None,
                      fallback: Callable[[], tuple[str, str | None, str | None]]) -> None:
        try:
            item = await self._item(ref)
            provider, kind, _ = parse_ref(ref)
            if item is not None:
                title, subtitle, art = item.title, item.subtitle, item.art_url
                kind, provider = item.kind, item.provider or provider
            else:
                title, subtitle, art = fallback()
            last = self._history.latest_for(ref, gid)
            if last is not None and at - last.at < DEBOUNCE_S:
                return
            self._history.add(Play(at=at, ref=ref, kind=kind, title=title, provider=provider,
                                   group_id=gid, speakers=speakers, origin=origin,
                                   subtitle=subtitle, art_url=art, context=context))
        except Exception:
            log.exception("history: failed to record %s", ref)

    async def _item(self, ref: str) -> Item | None:
        try:
            return await asyncio.wait_for(self._registry.for_ref(ref).item(ref),
                                          LOOKUP_TIMEOUT_S)
        except Exception as exc:
            log.debug("history: item lookup failed for %s: %s", ref, type(exc).__name__)
            return None

