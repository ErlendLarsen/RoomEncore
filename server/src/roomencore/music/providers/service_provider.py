"""Any Sonos music service as a provider: browse, search and play (no per-service code)."""
from __future__ import annotations

import asyncio
import logging
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import replace
from typing import Any

from ...errors import (
    InvalidRequest,
    NeedsLink,
    NotFound,
    NotSupported,
    ProviderAuthExpired,
    ProviderNotConnected,
    RoomEncoreError,
    ServiceError,
)
from ..model import Capability, DirectPlay, Item, Page, PlayTarget, ProviderStatus, parse_ref
from ..service_items import (
    ServiceInfo,
    https_art,
    is_episode,
    iso_date,
    rank,
    seconds,
    to_item,
)
from ..service_targets import direct, ref_for_uri, target
from ..smapi import SmapiService
from ..sonos_accounts import ServiceAccount, SonosAccounts
from .base import ProviderBase

log = logging.getLogger(__name__)
PAGE = 50
CACHE_MAX = 2000
FEW_FOLDERS = 3  # a search category with only this many folders shows what is in them
FOLDER_WAIT_S = 1.0  # opening them shares the search timeout
PEEK_WAIT_S = 2.0
DATES_WAIT_S = 2.0  # for the publish dates a list did not send; the list shows without them
DATES_AT_ONCE = 6
_SECTIONS = ("station", "shelf", "track", "album", "playlist")
_CONTAINERS = ("album", "playlist")


def _ids(found: list) -> tuple:
    return tuple(getattr(r, "metadata", {}).get("id") for r in found)


class ServiceProvider(ProviderBase):
    capabilities = {Capability.SEARCH, Capability.LIBRARY}
    library_kinds = ["browse"]
    has_episodes = True

    def __init__(self, info: ServiceInfo, service: SmapiService, accounts: SonosAccounts):
        self.info, self.service, self.accounts = info, service, accounts
        self.id, self.name, self.service_id = f"s{info.id}", info.name, info.id
        self._expired = False
        self._seen: OrderedDict[str, tuple[Item, str | None]] = OrderedDict()  # ref -> item, mime
        self._pages: OrderedDict[str, dict[tuple, int]] = OrderedDict()  # id -> page -> index
        self._dates: OrderedDict[str, str | None] = OrderedDict()  # ref -> looked-up date

    def status(self) -> ProviderStatus:
        if self.info.anonymous:
            return "connected"
        if self._expired:  # first: the rejected token is already dropped
            return "needs_reconnect"
        return "connected" if self.service.has_token(self.service_id) else "not_connected"

    def ref_for_uri(self, uri: str) -> str | None:
        return ref_for_uri(self.info, uri)

    async def _call(self, fn: Callable[[Any], Any]) -> Any:
        try:
            if self.status() == "not_connected":
                raise ProviderNotConnected(f"connect {self.name} in RoomEncore")
            return await self.service.call(fn)
        except NeedsLink as exc:
            if exc.__cause__ is not None:  # the service rejected a saved sign-in
                self._expired = True
            if self._expired:
                raise ProviderAuthExpired(f"relink {self.name} in RoomEncore") from None
            raise ProviderNotConnected(f"connect {self.name} in RoomEncore") from None
        except RoomEncoreError:
            raise
        except Exception as exc:  # a service that is down or answers junk
            log.warning("%s failed: %s: %s", self.id, type(exc).__name__, exc or "no detail")
            raise ServiceError(f"{self.name} is not answering") from exc

    def _remember(self, item: Item, mime: str | None) -> None:
        self._seen[item.ref] = (item, mime)
        self._seen.move_to_end(item.ref)
        while len(self._seen) > CACHE_MAX:
            self._seen.popitem(last=False)

    def _items(self, found: list) -> list[Item]:
        out = []
        for raw in found:
            try:
                item = to_item(raw, self.id)
                if item:
                    self._remember(item, raw.metadata.get("mime_type"))
                    out.append(item)
            except Exception:  # noqa: BLE001 - one junk entry must not sink the list
                log.warning("%s: skipped an unreadable item", self.id)
        return out

    async def _page(self, container: str, cursor: str | None) -> Page:
        if cursor is not None and not cursor.isdigit():
            raise InvalidRequest("bad cursor")
        index = int(cursor or 0)
        res = await self._call(lambda s: s.get_metadata(item=container, index=index, count=PAGE))
        found = list(res)
        if not found or self._repeated(container, index, found):
            return Page([])
        # Services return more or fewer than asked. Without a total, only an empty page ends it.
        total = getattr(res, "total_matches", None)
        end = index + len(found)
        if total is not None:
            more = end < int(total)
        else:
            more = len(found) >= PAGE or await self._has_more(container, end, found)
        return Page(await self._dated(self._items(found)), str(end) if more else None)

    async def _has_more(self, container: str, index: int, found: list) -> bool:
        """A short page without a total: peek, so "Show more" never loads nothing."""
        try:
            res = await asyncio.wait_for(self._call(
                lambda s: list(s.get_metadata(item=container, index=index, count=PAGE))),
                PEEK_WAIT_S)
        except (RoomEncoreError, TimeoutError):
            return False
        served = set(_ids(found)).union(*self._pages.get(container, {}))
        return bool(set(_ids(res)) - served - {None})

    def _repeated(self, container: str, index: int, found: list) -> bool:
        """True when this page was already served at an earlier index (index ignored)."""
        key = _ids(found)
        if index == 0:
            self._pages.pop(container, None)
        pages = self._pages.setdefault(container, {})
        while len(self._pages) > CACHE_MAX:
            self._pages.popitem(last=False)
        return pages.setdefault(key, index) < index

    async def library(self, kind: str, cursor: str | None = None) -> Page:
        if kind != "browse":
            raise NotSupported(f"{self.name} has no {kind} library")
        return await self._page("root", cursor)

    async def children(self, ref: str, cursor: str | None = None) -> Page:
        _, kind, id_ = parse_ref(ref)
        if kind not in ("shelf", *_CONTAINERS):
            raise NotSupported(f"{self.name} {kind} has no children")
        return await self._page(id_, cursor)

    async def search(self, q, kinds, limit, cursor=None) -> dict[str, Page]:
        if cursor is not None and not cursor.isdigit():
            raise InvalidRequest("bad cursor")
        start = int(cursor or 0)  # how many of the ranked results were shown already
        categories = await self._call(lambda s: s.available_search_categories)
        # What is inside a folder only shows in the other sections.
        open_folders = any(k != "shelf" and k in _SECTIONS for k in kinds)
        results = await asyncio.gather(*(self._category(c, q, open_folders) for c in categories),
                                       return_exceptions=True)
        failed = [r for r in results if isinstance(r, BaseException)]
        for exc in failed:
            if isinstance(exc, ProviderAuthExpired):
                raise exc
        if failed and len(failed) == len(results):
            raise failed[0]
        out: dict[str, dict[str, Item]] = {k: {} for k in kinds if k in _SECTIONS}
        for found in results:
            if isinstance(found, BaseException):
                continue
            for item in found:
                if item.kind in out:
                    out[item.kind].setdefault(item.ref, item)
        ranked = {k: rank(list(v.values()), q) for k, v in out.items()}
        pages = {k: v[start:start + limit] for k, v in ranked.items()}
        if "track" in pages:
            pages["track"] = await self._dated(pages["track"])
        return {k: Page(v, str(start + limit) if len(ranked[k]) > start + limit else None)
                for k, v in pages.items()}

    async def _dated(self, items: list[Item]) -> list[Item]:
        """Fill in the publish date of episodes whose list entry had none."""
        wanted = [i for i in items
                  if i.episode and not i.published and i.ref not in self._dates]
        if wanted:
            gate = asyncio.Semaphore(DATES_AT_ONCE)

            async def look(item: Item) -> None:
                async with gate:
                    try:
                        meta = await self._call(
                            lambda s: s.get_media_metadata(parse_ref(item.ref)[2]))
                    except RoomEncoreError:
                        return  # not remembered: asked again next time
                    self._dates[item.ref] = self._released(meta or {})
                    while len(self._dates) > CACHE_MAX:
                        self._dates.popitem(last=False)

            tasks = [asyncio.create_task(look(i)) for i in wanted]
            _, late = await asyncio.wait(tasks, timeout=DATES_WAIT_S)
            for task in late:
                task.cancel()
        out = []
        for item in items:
            if not item.published and self._dates.get(item.ref):
                item = replace(item, published=self._dates[item.ref])
                self._remember(item, self._seen.get(item.ref, (None, None))[1])
            out.append(item)
        return out

    @staticmethod
    def _released(meta: Any) -> str | None:
        nested = meta.get("trackMetadata") or {}
        return iso_date(meta.get("releaseDate") or nested.get("releaseDate"))

    async def _category(self, category: str, q: str, open_folders: bool) -> list[Item]:
        # A whole page, not `limit`: the best title match need not be among the first few.
        found = self._items(await self._call(lambda s: list(s.search(category, q, 0, PAGE))))
        if not open_folders or len(found) > FEW_FOLDERS or any(i.kind != "shelf" for i in found):
            return found
        inside = await asyncio.gather(*(self._open(folder) for folder in found))
        return [item for items in inside for item in items]

    async def _open(self, folder: Item) -> list[Item]:
        """A folder's contents, or the folder itself when there are none to show."""
        id_ = parse_ref(folder.ref)[2]
        try:
            res = await asyncio.wait_for(self._call(
                lambda s: list(s.get_metadata(item=id_, index=0, count=PAGE))), FOLDER_WAIT_S)
        except ProviderAuthExpired:
            raise
        except (RoomEncoreError, TimeoutError):
            return [folder]
        return self._items(res) or [folder]

    async def _lookup(self, id_: str, kind: str, ref: str) -> tuple[Item, str | None]:
        """A track or station not seen since the start: ask the service."""
        meta = await self._call(lambda s: s.get_media_metadata(id_))
        if not meta or not meta.get("title"):
            raise NotFound(f"{self.name} has no such item")
        nested = meta.get("trackMetadata") or meta.get("streamMetadata") or {}
        item = Item(ref=ref, kind=kind, title=meta["title"], 
                    subtitle=nested.get("artist") or nested.get("album"),
                    art_url=https_art(nested.get("albumArtURI") or nested.get("logo")),
                    duration_s=seconds(nested.get("duration")),
                    description=meta.get("summary") or None, provider=self.id,
                    show=nested.get("podcast") or None,
                    published=self._released(meta) if kind == "track" else None,
                    episode=kind == "track" and is_episode(meta.get("semanticType")))
        self._remember(item, meta.get("mimeType"))
        return item, meta.get("mimeType")

    def seed(self, item: Item) -> None:
        """A stored copy of an album or playlist: its title can't be looked up after a restart.
        Tracks and stations are asked for, since playing them needs the mime type."""
        if item.kind in _CONTAINERS and item.title and item.ref not in self._seen:
            self._remember(item, None)

    async def item(self, ref: str) -> Item:
        _, kind, id_ = parse_ref(ref)
        if ref in self._seen:
            return self._seen[ref][0]
        if kind in ("track", "station"):
            return (await self._lookup(id_, kind, ref))[0]
        if kind not in ("shelf", *_CONTAINERS):
            raise NotSupported(f"{self.name} {kind} cannot be looked up")
        return Item(ref=ref, kind=kind, title="", playable=kind != "shelf", browsable=True,
                    provider=self.id)

    async def episode(self, ref: str) -> Item | None:
        if parse_ref(ref)[1] != "track":
            return None
        item = await self.item(ref)
        return item if item.episode else None

    async def direct_play(self, ref: str) -> DirectPlay | None:
        """The stream address, asked for each time: it expires and can name the listener."""
        _, kind, id_ = parse_ref(ref)
        if kind not in ("track", "station"):
            return None
        item = await self.item(ref)
        url = await self._call(lambda s: s.get_media_uri(id_))
        if not str(url or "").startswith(("http://", "https://")):
            return None
        return direct(item, str(url))

    async def _target(self, ref: str, account: ServiceAccount | None) -> PlayTarget:
        _, kind, id_ = parse_ref(ref)
        seen = self._seen.get(ref)
        if seen is None and kind in ("track", "station"):
            seen = await self._lookup(id_, kind, ref)
        item, mime = seen or (None, None)
        return target(self.info, kind, id_, item.title if item else "", mime, account)

    async def sonos_target(self, ref: str) -> PlayTarget:
        return await self._target(ref, await self.accounts.get(self.service_id))

    async def sonos_targets(self, refs: list[str]) -> list[PlayTarget]:
        account = await self.accounts.get(self.service_id)  # one lookup: a miss rescans
        return [await self._target(ref, account) for ref in refs]

    async def connect(self, body: dict[str, Any]) -> dict[str, Any]:
        if self.info.anonymous:
            return {"step": "done"}
        try:
            url = await self.service.begin_link()
        except RoomEncoreError:
            raise
        except Exception as exc:
            raise ServiceError(f"{self.name} is not answering") from exc
        return {"step": "open_url", "url": url}

    async def complete(self, body: dict[str, Any]) -> dict[str, Any]:
        if not self.info.anonymous:
            await self.service.complete_link()
            self._expired = False
        return {"step": "done"}

    async def disconnect(self, which: str | None = None) -> None:
        if not self.info.anonymous:
            await self.service.unlink()
            self._expired = False
