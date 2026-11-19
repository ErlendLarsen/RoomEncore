"""What a music service must offer."""

from __future__ import annotations

from typing import Protocol

from ..errors import ProviderBusy
from ..model import MediaItem, MediaKind


class MusicProvider(Protocol):
    name: str

    async def search(self, query: str, kinds: list[MediaKind], limit: int) -> list[MediaItem]: ...

    async def album(self, album_id: str) -> tuple[MediaItem, list[MediaItem]]: ...

__all__ = ["MusicProvider", "ProviderBusy"]
