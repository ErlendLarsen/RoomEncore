"""Apple Music through the web player's API (spec §7.5, §7.8).

The user's Music-User-Token is stored in the account store; the developer token is the
web player's. Sonos plays the items through its own Apple account link (see sonos.py).
"""
from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Any

from ....errors import (
    InvalidRequest,
    NotFound,
    NotSupported,
    ProviderAuthExpired,
    ProviderNotConnected,
)
from ...accounts import AccountStore
from ...model import Capability, Item, Page, PlayTarget, ProviderStatus, Shelf, parse_ref
from ..base import ProviderBase
from . import catalog
from .client import AppleClient
from .mapping import TYPES, is_library, to_item, to_items
from .sonos import APPLE_SID, apple_ref_for_uri, apple_target

PAGE = 100
ME = "/v1/me/library"


class AppleProvider(ProviderBase):
    id = "apple"
    name = "Apple Music"
    library_kinds = ["playlists", "albums", "artists", "songs", "stations"]

    def __init__(self, accounts: AccountStore, sonos_accounts: Any,
                 client_factory: Callable[[str], AppleClient],
                 country: Callable[[], str] = lambda: "us") -> None:
        self._accounts = accounts
        self._sonos = sonos_accounts
        self._factory = client_factory
        self._country = country  # the storefront while signed out
        self._clients: dict[str, AppleClient] = {}
        self._expired = False

    works_signed_out = True  # see Registry.for_ref
    # The Home editor keeps listing Apple's sections while it is signed out.
    layout_capabilities = frozenset(Capability)

    @property
    def capabilities(self) -> set[Capability]:  # type: ignore[override]
        """Signed out, only the catalogue lookups work."""
        return {Capability.LINKS} if self.status() == "not_connected" else set(Capability)

    # -- account ---------------------------------------------------------------------------
    def _account(self) -> dict:
        return self._accounts.get(self.id)

    def status(self) -> ProviderStatus:
        if not self._account().get("user_token"):
            return "not_connected"
        return "needs_reconnect" if self._expired else "connected"

    def _client(self, path: str) -> AppleClient:
        """Signed out, only the catalogue answers (the client then sends no user token)."""
        token = self._account().get("user_token") or ""
        if not token and not path.startswith("/v1/catalog/"):
            raise ProviderNotConnected("Apple Music is not connected")
        if token not in self._clients:
            self._clients = {token: self._factory(token)}
        return self._clients[token]

    def _sf(self) -> str:
        return self._account().get("storefront") or self._country()

    async def _do(self, method: str, path: str, **kw) -> dict:
        try:
            return await getattr(self._client(path), method)(path, **kw)
        except ProviderAuthExpired:
            self._expired = True
            raise

    async def connect(self, body: dict[str, Any]) -> dict[str, Any]:
        token = (body or {}).get("user_token")
        if not isinstance(token, str) or not token.strip():
            raise InvalidRequest("user_token is required")
        try:
            sf = await self._factory(token.strip()).storefront()
        except ProviderAuthExpired:
            raise InvalidRequest("Apple Music didn't accept that token") from None
        self._accounts.set(self.id, {"user_token": token.strip(), "storefront": sf})
        self._expired = False
        return {"step": "done", "storefront": sf}

    async def disconnect(self, which: str | None = None) -> None:
        self._accounts.delete(self.id)
        self._clients = {}
        self._expired = False

    async def sonos_linked(self) -> bool:
        return await self._sonos.get(APPLE_SID) is not None

    def ref_for_uri(self, uri: str) -> str | None:
        return apple_ref_for_uri(uri)

    # -- browse ----------------------------------------------------------------------------
    async def search(self, q, kinds, limit, cursor=None) -> dict[str, Page]:
        wanted = [k for k in kinds if k in TYPES]
        if not wanted:
            return {}
        if cursor is not None and not cursor.isdigit():
            raise InvalidRequest("bad cursor")
        offset, first = int(cursor or 0), cursor is None  # your own library shows on page one only
        cat_types = ",".join(TYPES[k][0] for k in wanted)
        lib_types = ",".join(TYPES[k][1] for k in wanted if TYPES[k][1])
        params = {"term": q, "types": cat_types, "limit": str(limit)}
        if offset:
            params["offset"] = str(offset)
        cat = await self._do("get", f"/v1/catalog/{self._sf()}/search", params=params)
        lib = {}
        if lib_types and first:
            lib = await self._do("get", f"{ME}/search",
                                 params={"term": q, "types": lib_types, "limit": str(limit)})
        cres, lres = cat.get("results") or {}, lib.get("results") or {}
        out: dict[str, Page] = {}
        for k in wanted:
            ctype, ltype = TYPES[k]
            mine = to_items(((lres.get(ltype) or {}).get("data") or []) if ltype else [])
            block = cres.get(ctype) or {}
            theirs = to_items(block.get("data") or [])
            room = max(0, limit - len(mine))  # what the page has left after your own songs
            shown = theirs[:room]
            more = len(theirs) > room or bool(block.get("next"))
            out[k] = Page((mine + shown)[:limit], str(offset + len(shown)) if more else None)
        return out

    async def library(self, kind: str, cursor: str | None = None) -> Page:
        if kind not in self.library_kinds:
            return await super().library(kind, cursor)
        if kind == "stations":
            data = await self._do("get", "/v1/me/recent/radio-stations")
            return Page(to_items(data.get("data") or []), None)
        offset = int(cursor or 0)
        data = await self._do("get", f"{ME}/{kind}",
                              params={"limit": str(PAGE), "offset": str(offset)})
        items = to_items(data.get("data") or [])
        return Page(items, str(offset + PAGE) if data.get("next") else None)

    def _path(self, kind: str, id_: str) -> str:
        ctype, ltype = TYPES[kind]
        if is_library(id_) and ltype:
            return f"{ME}/{ltype[len('library-'):]}/{id_}"
        return f"/v1/catalog/{self._sf()}/{ctype}/{id_}"

    async def item(self, ref: str) -> Item:
        _, kind, id_ = parse_ref(ref)
        data = (await self._do("get", self._path(kind, id_))).get("data") or []
        item = to_item(data[0]) if data else None
        if item is None:
            raise NotSupported(f"{ref} is not an Apple Music item")
        return item

    async def children(self, ref: str, cursor: str | None = None) -> Page:
        _, kind, id_ = parse_ref(ref)
        rel = {"album": "tracks", "playlist": "tracks", "artist": "albums"}.get(kind)
        if rel is None:
            raise NotSupported(f"{kind} has no children")
        offset = int(cursor or 0)
        try:
            data = await self._do("get", f"{self._path(kind, id_)}/{rel}",
                                  params={"limit": str(PAGE), "offset": str(offset)})
        except NotFound:
            if kind != "playlist" or not id_.startswith("p."):
                raise
            data = {}  # Apple 404s the tracks of an empty library playlist
        items = to_items(data.get("data") or [])
        return Page(items, str(offset + PAGE) if data.get("next") else None)

    async def home(self) -> list[Shelf]:
        personal, recent, recs = await asyncio.gather(
            self._do("get", f"/v1/catalog/{self._sf()}/stations",
                     params={"filter[identity]": "personal"}),
            self._do("get", "/v1/me/recent/played", params={"limit": "10"}),
            self._do("get", "/v1/me/recommendations", params={"limit": "10"}),
            return_exceptions=True)
        results = (personal, recent, recs)
        for r in results:
            if isinstance(r, ProviderAuthExpired):
                raise r  # a dead token is not a missing shelf
        personal, recent, recs = (r if isinstance(r, dict) else {} for r in results)
        shelves: list[Shelf] = []
        if items := to_items(personal.get("data") or []):
            shelves.append(Shelf("Your station", self.id, items))
        if items := to_items(recent.get("data") or []):
            shelves.append(Shelf(f"Recently played on {self.name}", self.id, items,
                                 section="recent"))
        for rec in recs.get("data") or []:
            a = rec.get("attributes") or {}
            title = (a.get("title") or {}).get("stringForDisplay") or "For you"
            contents = ((rec.get("relationships") or {}).get("contents") or {}).get("data")
            if items := to_items(contents or []):
                shelves.append(Shelf(title, self.id, items))
        return shelves

    # -- links, artist page, radio ---------------------------------------------------------
    async def _catalog(self, path: str, params: dict | None = None) -> dict:
        if not path.startswith("/"):
            path = f"/v1/catalog/{self._sf()}/{path}"
        return await self._do("get", path, params=params)

    async def links(self, ref: str) -> dict[str, Item | None]:
        return await catalog.links(self._catalog, ref)

    async def artist_sections(self, ref: str):
        return await catalog.artist_sections(self._catalog, ref)

    async def radio(self, ref: str) -> list[Item]:
        return await catalog.radio(self._catalog, ref)

    # -- play ------------------------------------------------------------------------------
    async def sonos_target(self, ref: str) -> PlayTarget:
        _, kind, id_ = parse_ref(ref)
        account = await self._sonos.get(APPLE_SID)
        title = ""
        if account is not None:
            try:  # the title goes in the DIDL Sonos shows until it fetches its own
                title = (await self.item(ref)).title
            except ProviderAuthExpired:
                raise
            except Exception:  # noqa: BLE001 - a missing title must not block playback
                title = ""
        return apple_target(kind, id_, title, account, self._sf())

    # -- playlists -------------------------------------------------------------------------
    @staticmethod
    def _pid(ref: str) -> str:
        _, kind, id_ = parse_ref(ref)
        if kind != "playlist" or not id_.startswith("p."):
            raise NotSupported("only your library playlists can be edited")
        return id_

    async def create_playlist(self, name: str) -> Item:
        data = await self._do("post", f"{ME}/playlists",
                              body={"attributes": {"name": name}})
        made = data.get("data") or []
        item = to_item(made[0]) if made else None
        if item is None:
            raise NotSupported("Apple Music did not return the new playlist")
        return item

    async def rename_playlist(self, ref: str, name: str) -> None:
        await self._do("patch", f"{ME}/playlists/{self._pid(ref)}",
                       body={"attributes": {"name": name}})

    async def delete_playlist(self, ref: str) -> None:
        await self._do("delete", f"{ME}/playlists/{self._pid(ref)}")

    async def add_to_playlist(self, ref: str, refs: list[str],
                              position: int | None = None) -> list[str] | None:
        if position is not None:
            # Copies share one id, so a move after the append could shift the wrong copy.
            raise NotSupported("Apple Music playlists can only be added to at the end")
        pid = self._pid(ref)
        data = []
        for r in refs:
            _, kind, id_ = parse_ref(r)
            if kind != "track":
                raise NotSupported("only songs can be added to an Apple Music playlist")
            data.append({"id": id_, "type": "library-songs" if is_library(id_) else "songs"})
        await self._do("post", f"{ME}/playlists/{pid}/tracks", body={"data": data})
        return None  # Apple assigns new library ids; the editor re-reads

    async def remove_from_playlist(self, ref: str, entries: list[str]) -> None:
        pid = self._pid(ref)
        for e in entries:
            await self._do("delete", f"{ME}/playlists/{pid}/tracks",
                           params={"ids[library-songs]": e, "mode": "all"})

    async def reorder_playlist(self, ref: str, entries: list[str]) -> None:
        await self._do("put", f"{ME}/playlists/{self._pid(ref)}/tracks",
                       body={"data": [{"id": e, "type": "library-songs"} for e in entries]})

    # -- saved -----------------------------------------------------------------------------
    async def save(self, ref: str) -> None:
        _, kind, id_ = parse_ref(ref)
        ctype = TYPES.get(kind, (None, None))[0]
        if ctype is None or kind == "station" or is_library(id_):
            raise NotSupported(f"{kind} cannot be added to your library")
        await self._do("post", ME, params={f"ids[{ctype}]": id_})

    async def unsave(self, ref: str) -> None:
        _, kind, id_ = parse_ref(ref)
        ltype = TYPES.get(kind, (None, None))[1]
        if ltype is None:
            raise NotSupported(f"{kind} is not in your library")
        if not is_library(id_):
            found = (await self._do("get", f"{self._path(kind, id_)}/library")).get("data")
            if not found:
                return
            id_ = found[0]["id"]
        await self._do("delete", f"{ME}/{ltype[len('library-'):]}/{id_}")
