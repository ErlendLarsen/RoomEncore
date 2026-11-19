"""In-memory provider for tests."""

from __future__ import annotations

import asyncio

from ..errors import NotFound
from ..model import MediaItem, MediaKind


class FakeProvider:
    def __init__(self, name: str, items: list[MediaItem],
                 albums: dict[str, list[MediaItem]] | None = None,
                 linkable: bool = False) -> None:
        self.name = name
        self.items = items
        self.albums = albums or {}
        self.delay_s = 0.0
        self._error: Exception | None = None
        if linkable:  # only linkable fakes look like SMAPI services (they have begin_link)
            self._is_linked = False
            self.linked = lambda: self._is_linked
            self.begin_link = self._begin_link
            self.complete_link = self._complete_link

    async def _begin_link(self) -> str:
        return "https://link.example/code"

    async def _complete_link(self) -> None:
        self._is_linked = True

    def fail_with(self, exc: Exception | None) -> None:
        self._error = exc

    async def _gate(self) -> None:
        if self.delay_s:
            await asyncio.sleep(self.delay_s)
        if self._error:
            raise self._error

    async def search(self, query: str, kinds: list[MediaKind], limit: int) -> list[MediaItem]:
        await self._gate()
        q = query.lower()
        hits = [i for i in self.items if i.kind in kinds
                and (q in i.title.lower() or q in (i.subtitle or "").lower())]
        return hits[:limit]

    async def album(self, album_id: str) -> tuple[MediaItem, list[MediaItem]]:
        await self._gate()
        head = next((i for i in self.items if i.id == album_id and i.kind == "album"), None)
        if head is None or album_id not in self.albums:
            raise NotFound(f"unknown album: {album_id}")
        return head, self.albums[album_id]
