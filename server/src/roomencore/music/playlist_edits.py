"""Playlist edits that never act on a stale list (spec §7.8).

Every remove or reorder is checked against the playlist as it is now. A list we just wrote
is trusted for `trust_s`, because services can serve the old list for a few seconds after a
write. Anything that doesn't match is refused with PlaylistChanged: the client reloads.
"""
from __future__ import annotations

import time
from collections import Counter
from collections.abc import Callable

from ..errors import NotEditable, NotSupported, PlaylistChanged
from ..state import StateStore
from .model import Capability, Item, parse_ref
from .providers.base import Provider
from .ref_registry import Registry

Entry = tuple[str, str]  # (entry id, track ref)


class PlaylistEditor:
    def __init__(self, registry: Registry, store: StateStore, trust_s: float = 10.0,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self._registry = registry
        self._store = store
        self._trust_s = trust_s
        self._clock = clock
        self._trusted: dict[str, tuple[float, list[Entry]]] = {}

    async def entries(self, pl_ref: str) -> list[str]:
        return [e for e, _ in await self._read(pl_ref)]

    async def create(self, provider_id: str, name: str) -> Item:
        return await self._registry.require(provider_id, Capability.PLAYLIST_EDIT) \
            .create_playlist(name)

    async def rename(self, pl_ref: str, name: str) -> None:
        await (await self._editable(pl_ref)).rename_playlist(pl_ref, name)
        self._changed(pl_ref, None)

    async def delete(self, pl_ref: str) -> None:
        await (await self._editable(pl_ref)).delete_playlist(pl_ref)
        self._changed(pl_ref, None)

    async def add(self, pl_ref: str, refs: list[str], position: int | None = None) -> dict:
        for ref in refs:
            if parse_ref(ref)[1] == "station":
                raise NotSupported("a station cannot be added to a playlist")
        provider = await self._editable(pl_ref)
        current = await self._read(pl_ref)
        present = {r for _, r in current}
        duplicates = list(dict.fromkeys(r for r in refs if r in present))
        new_ids = await provider.add_to_playlist(pl_ref, refs, position)
        expected = None
        if new_ids is not None and len(new_ids) == len(refs):
            at = len(current) if position is None else min(max(position, 0), len(current))
            expected = current[:at] + list(zip(new_ids, refs, strict=True)) + current[at:]
        self._changed(pl_ref, expected)
        return {"duplicates": duplicates}

    async def remove(self, pl_ref: str, entries: list[str]) -> None:
        provider = await self._editable(pl_ref)
        current = await self._read(pl_ref)
        ids = Counter(e for e, _ in current)
        # An id on more than one row (Apple) can't say which copy goes: refuse, don't guess.
        if not entries or any(ids[e] != 1 for e in entries):
            raise PlaylistChanged("playlist changed; reload and retry")
        await provider.remove_from_playlist(pl_ref, entries)
        gone = set(entries)
        self._changed(pl_ref, self._trust(provider, [x for x in current if x[0] not in gone]))

    async def reorder(self, pl_ref: str, entries: list[str]) -> None:
        provider = await self._editable(pl_ref)
        current = await self._read(pl_ref)
        if Counter(entries) != Counter(e for e, _ in current):
            raise PlaylistChanged("playlist changed; reload and retry")
        await provider.reorder_playlist(pl_ref, entries)
        by_id = dict(current)
        self._changed(pl_ref, self._trust(provider, [(e, by_id[e]) for e in entries]))

    @staticmethod
    def _trust(provider: Provider, expected: list[Entry]) -> list[Entry] | None:
        # Positional ids are renumbered by the write: the next edit must use fresh ones.
        return None if getattr(provider, "positional_entries", False) else expected

    async def _editable(self, pl_ref: str) -> Provider:
        kind = parse_ref(pl_ref)[1]
        provider = self._registry.require(pl_ref, Capability.PLAYLIST_EDIT)
        if kind != "playlist" or not (await provider.item(pl_ref)).editable:
            raise NotEditable(f"{pl_ref} cannot be edited")
        return provider

    async def _read(self, pl_ref: str) -> list[Entry]:
        hit = self._trusted.get(pl_ref)
        if hit is not None and self._clock() - hit[0] < self._trust_s:
            return list(hit[1])
        self._trusted.pop(pl_ref, None)
        provider = self._registry.for_ref(pl_ref)
        out: list[Entry] = []
        cursor: str | None = None
        while True:
            page = await provider.children(pl_ref, cursor)
            out += [(i.entry_id or i.ref, i.ref) for i in page.items]
            cursor = page.next
            if cursor is None:
                return out

    def _changed(self, pl_ref: str, expected: list[Entry] | None) -> None:
        if expected is None:
            self._trusted.pop(pl_ref, None)
        else:
            self._trusted[pl_ref] = (self._clock(), expected)
        self._store.music_event({"type": "playlist_changed", "ref": pl_ref})
