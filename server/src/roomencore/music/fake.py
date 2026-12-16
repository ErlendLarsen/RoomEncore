"""In-memory provider and service catalogue for tests and ROOMENCORE_FAKE."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from typing import Any

from ..errors import NotFound
from ..model import MediaItem, MediaKind
from .providers.service_provider import ServiceProvider
from .service_items import ServiceInfo
from .smapi import SmapiService
from .sonos_accounts import SonosAccounts
from .tokens import TokenFile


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


DEMO_SERVICES = [ServiceInfo(901, "Demo Radio", "Anonymous"),
                 ServiceInfo(902, "Demo Podcasts", "Anonymous"),
                 ServiceInfo(903, "Demo Streams", "AppLink")]


class FakeMusicService:
    """The parts of SoCo's MusicService that a ServiceProvider uses: one station."""

    available_search_categories = ["stations"]

    def __init__(self, service_id: str, token_store: TokenFile) -> None:
        self.service_id, self._tokens = service_id, token_store

    def begin_authentication(self) -> str:
        return "https://link.example/code"

    def complete_authentication(self) -> None:
        self._tokens.save_token_pair(self.service_id, "demo", ("token", "key"))

    def _stations(self) -> list:
        return [SimpleNamespace(metadata={"id": "demo", "title": "Demo Station",
                                          "item_type": "stream"})]

    def search(self, category: str, term: str = "", index: int = 0, count: int = 100) -> list:
        return self._stations() if term.lower() in "demo station" else []

    def get_metadata(self, item: str = "root", index: int = 0, count: int = 100) -> list:
        return self._stations() if index == 0 else []

    def get_media_metadata(self, item_id: str) -> dict:
        return {"title": "Demo Station"}


class FakeCatalogue:
    def __init__(self, tokens: TokenFile, accounts: SonosAccounts,
                 infos: list[ServiceInfo] | None = None) -> None:
        self._tokens, self._accounts = tokens, accounts
        self._infos = DEMO_SERVICES if infos is None else infos

    def all(self) -> list[ServiceInfo]:
        return list(self._infos)

    def provider(self, info: ServiceInfo) -> ServiceProvider:
        def factory(name: str, **kwargs: Any) -> FakeMusicService:
            return FakeMusicService(str(info.id), kwargs["token_store"])
        service = SmapiService(info.name, device=object, tokens=self._tokens,
                               factory=factory, anonymous=info.anonymous)
        return ServiceProvider(info, service, self._accounts)

    def forget(self, sid: int) -> None:
        self._tokens.drop_service(str(sid))
