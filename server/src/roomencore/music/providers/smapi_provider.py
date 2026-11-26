"""Spotify through the Spotify account linked in the Sonos app (SMAPI), as a provider.

Search, and the library by SMAPI browse (8a.3c): the containers are found by matching
(``smapi_library``). Ref ids are Spotify URIs, taken from the SMAPI item id or, failing that,
from the Sonos uri SoCo builds for it.
"""
from __future__ import annotations

from typing import Any

from ...errors import InvalidRequest, NeedsLink, ProviderAuthExpired
from ..model import Capability, Item, Page, PlayTarget, ProviderStatus, make_ref, parse_ref
from .base import ProviderBase
from .smapi_library import LIBRARY_KINDS, library_root, match_library
from .spotify_sonos import SPOTIFY_SID, spotify_ref_for_uri, spotify_target, spotify_uri_in

_SEARCHABLE = ("track", "album", "playlist")
_ITEM_KIND = {"playlists": "playlist", "albums": "album", "tracks": "track"}
PAGE = 50


class SmapiProvider(ProviderBase):
    capabilities = {Capability.SEARCH, Capability.LIBRARY}
    library_kinds = LIBRARY_KINDS

    def __init__(self, service, sonos_accounts, id: str = "spotify",  # noqa: A002
                 name: str = "Spotify", sid: int = SPOTIFY_SID):
        self.service = service
        self.sonos_accounts = sonos_accounts
        self.id, self.name, self.sid = id, name, sid
        self._expired = False
        self._library: dict[str, str] = {}  # kind -> container id, once discovered

    def status(self) -> ProviderStatus:
        if not self.service.linked():
            return "not_connected"
        return "needs_reconnect" if self._expired else "connected"

    def ref_for_uri(self, uri: str) -> str | None:
        ref = spotify_ref_for_uri(uri, self.sid)
        return ref.replace("spotify:", f"{self.id}:", 1) if ref else None

    async def search(self, q, kinds, limit, cursor=None) -> dict[str, Page]:
        wanted = [k for k in kinds if k in _SEARCHABLE]
        try:
            found = await self.service.search(q, wanted, limit)
        except NeedsLink:
            self._expired = True
            raise ProviderAuthExpired(f"relink {self.name} in RoomEncore") from None
        self._expired = False
        out: dict[str, Page] = {k: Page([]) for k in wanted}
        for m in found:
            item = self._item(m)
            if item and item.kind in out:
                out[item.kind].items.append(item)
        return out

    async def library(self, kind, cursor=None) -> Page:
        if cursor is not None and not cursor.isdigit():
            raise InvalidRequest("bad cursor")
        index = int(cursor or 0)
        try:
            cid = (await self._containers()).get(kind)
            if cid is None:
                return Page([])
            found, raw = await self.service.browse(cid, index, PAGE)
        except NeedsLink:
            self._expired = True
            raise ProviderAuthExpired(f"relink {self.name} in RoomEncore") from None
        self._expired = False
        items = [i for i in map(self._item, found) if i and i.kind == _ITEM_KIND[kind]]
        return Page(items, str(index + PAGE) if raw >= PAGE else None)

    async def _containers(self) -> dict[str, str]:
        if not self._library:
            root = await self.service.containers("root")
            lib = library_root(root)
            self._library = match_library(root, await self.service.containers(lib) if lib else [])
        return self._library

    def _item(self, m) -> Item | None:
        uri = spotify_uri_in(m.id) or spotify_uri_in(m.uri)
        if uri is None:
            return None
        kind = uri.split(":")[1]
        return Item(ref=make_ref(self.id, kind, uri), kind=kind, title=m.title,
                    subtitle=m.subtitle, art_url=m.art_url, duration_s=None,
                    provider=self.id)

    async def sonos_target(self, ref: str) -> PlayTarget:
        _, _, uri = parse_ref(ref)
        return spotify_target(uri, "", await self.sonos_accounts.get(self.sid))

    async def connect(self, body: dict[str, Any]) -> dict[str, Any]:
        return {"step": "open_url", "url": await self.service.begin_link()}

    async def complete(self, body: dict[str, Any]) -> dict[str, Any]:
        await self.service.complete_link()
        self._expired = False
        return {"step": "done"}

    async def disconnect(self, which: str | None = None) -> None:
        await self.service.unlink()
        self._expired = False
