"""Playlist-start detection for playlists started outside RoomEncore.

Keeps a 10-minute cache of each watched playlist's track URIs and a per-trigger
"session" so a playlist fires once until its group stops or another source starts.
"""
from __future__ import annotations

import logging
import time as _time
from collections.abc import Callable

from roomencore.automations.diff import is_playing
from roomencore.automations.triggers import playlist
from roomencore.model import HouseholdState

log = logging.getLogger(__name__)

CACHE_S = 600
MAX_ITEMS = 1000

Key = tuple[str, int]  # (automation id, trigger index)


class PlaylistWatch:
    def __init__(self, backend, clock: Callable[[], float] = _time.monotonic) -> None:
        self._backend = backend
        self._clock = clock
        self._cache: dict[str, tuple[float, set[str]]] = {}
        self._sessions: dict[Key, str] = {}

    def armed(self, key: Key) -> bool:
        return key not in self._sessions

    def mark(self, key: Key, group_id: str) -> None:
        self._sessions[key] = group_id

    def release_stopped(self, cur: HouseholdState) -> None:
        for key, gid in list(self._sessions.items()):
            if not is_playing(cur.groups.get(gid)):
                del self._sessions[key]

    def release_group(self, group_id: str, keep: set[Key]) -> None:
        """Another source started in `group_id`: re-arm every session there but `keep`."""
        for key, gid in list(self._sessions.items()):
            if gid == group_id and key not in keep:
                del self._sessions[key]

    async def started(self, key: Key, cfg: dict, prev: HouseholdState,
                      cur: HouseholdState) -> str | None:
        """The group id where this playlist just started (by track lookup), else None."""
        if not self.armed(key):
            return None
        uris = playlist.new_track_uris(cfg, prev, cur)
        if not uris:
            return None
        items = await self._items(cfg["playlist_id"])
        for g in cur.groups.values():
            uri = g.track.uri if g.track else None
            if uri in uris and is_playing(g) and playlist.matches_track(cfg, uri, items):
                return g.id
        return None

    async def _items(self, playlist_id: str) -> set[str]:
        hit = self._cache.get(playlist_id)
        if hit and hit[0] > self._clock():
            return hit[1]
        uris: set[str] = set()
        try:
            offset = 0
            while offset < MAX_ITEMS:
                items, total = await self._backend.get_playlist_items(playlist_id, offset, 100)
                uris.update(i.uri for i in items if i.uri)
                offset += len(items)
                if not items or offset >= total:
                    break
        except Exception as e:  # noqa: BLE001 - a missing playlist just never matches
            log.debug("playlist %s lookup failed: %s", playlist_id, e)
        self._cache[playlist_id] = (self._clock() + CACHE_S, uris)
        return uris
