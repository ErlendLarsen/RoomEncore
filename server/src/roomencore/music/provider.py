"""What a music service must offer."""

from __future__ import annotations

from typing import Protocol

from ..model import MediaItem, MediaKind


class MusicProvider(Protocol):
    name: str

    async def search(self, query: str, kinds: list[MediaKind], limit: int) -> list[MediaItem]: ...

    async def album(self, album_id: str) -> tuple[MediaItem, list[MediaItem]]: ...


class ProviderBusy(Exception):
    """The service is rate-limiting us; try again later."""
