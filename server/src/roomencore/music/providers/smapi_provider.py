"""Spotify through the Spotify account linked in the Sonos app (SMAPI), as a provider.

Search, and the library by SMAPI browse (8a.3c): the containers are found by matching
(``smapi_library``). Ref ids are Spotify URIs, taken from the SMAPI item id or, failing that,
from the Sonos uri SoCo builds for it.
"""
from __future__ import annotations

import logging
import re
from collections import Counter
from typing import Any
from urllib.parse import unquote

from ...errors import InvalidRequest, NeedsLink, NotSupported, ProviderAuthExpired
from ..model import Capability, Item, Page, PlayTarget, ProviderStatus, Shelf, make_ref, parse_ref
from .base import ProviderBase
from .smapi_library import LIBRARY_KINDS, library_root, match_library
from .spotify_sonos import SPOTIFY_SID, spotify_ref_for_uri, spotify_targets, spotify_uri_in

log = logging.getLogger(__name__)
_SEARCHABLE = ("track", "album", "playlist")
_ITEM_KIND = {"playlists": "playlist", "albums": "album", "tracks": "track"}
PAGE = 50
SHELF = 20  # items per Discover shelf
TOP_SONGS = 10
MAX_RELEASES = 200
SPOTIFY_MADE = "37i9dQZ"  # playlist ids Spotify itself makes (mixes, Discover Weekly)


class SmapiProvider(ProviderBase):
    capabilities = {Capability.SEARCH, Capability.LIBRARY, Capability.RECOMMENDATIONS,
                    Capability.LINKS}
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
        if cursor is not None and not cursor.isdigit():
            raise InvalidRequest("bad cursor")
        index = int(cursor or 0)
        try:
            found = await self.service.search(q, wanted, limit, index)
        except NeedsLink:
            self._expired = True
            raise ProviderAuthExpired(f"relink {self.name} in RoomEncore") from None
        self._expired = False
        out: dict[str, Page] = {k: Page([]) for k in wanted}
        for m in found:
            item = self._item(m)
            if item and item.kind in out:
                out[item.kind].items.append(item)
        # A full page: there may be another.
        return {k: Page(p.items, str(index + limit) if len(p.items) >= limit else None)
                for k, p in out.items()}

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

    async def home(self) -> list[Shelf]:
        """The personal Discover shelves, as Home suggestions."""
        return await self._build_shelves("suggestions", (
            ("Made for you", self._made_for_you), ("Your mixes", self._mixes)))

    async def discover(self) -> list[Shelf]:
        """Spotify's own shelves."""
        return await self._build_shelves("discover", (
            ("Made for you", self._made_for_you), ("Your mixes", self._mixes),
            ("Popular playlists", lambda r: self._menu(r, "featured_pls")),
            ("Charts", lambda r: self._menu(r, "charts")),
            ("New releases", lambda r: self._menu(r, "new_releases")),
            ("Genres and moods", self._genres)))

    async def _build_shelves(self, section: str, wanted) -> list[Shelf]:
        """Each shelf is built on its own: a failing one is skipped."""
        try:
            root = {cid: cid for cid, _ in await self._guard(self.service.containers("root"))}
        except ProviderAuthExpired:
            raise
        except Exception:  # noqa: BLE001 - no menu at all is an empty page, not an error
            log.warning("discover: root menu failed for %s", self.id, exc_info=True)
            return []
        out: list[Shelf] = []
        for title, build in wanted:
            try:
                items = await build(root)
            except NeedsLink:
                self._expired = True
                raise ProviderAuthExpired(f"relink {self.name} in RoomEncore") from None
            except Exception:  # noqa: BLE001 - one broken menu must not sink the page
                log.warning("discover: skipped %r shelf for %s", title, self.id, exc_info=True)
                continue
            if items:
                out.append(Shelf(title, self.id, items[:SHELF], section=section))
        self._expired = False
        return out

    async def _guard(self, call):
        try:
            return await call
        except NeedsLink:
            self._expired = True
            raise ProviderAuthExpired(f"relink {self.name} in RoomEncore") from None

    async def _items(self, cid: str, count: int = SHELF) -> list[Item]:
        found, _ = await self.service.browse(cid, 0, count)
        return [i for i in map(self._item, found) if i]

    async def _menu(self, root: dict[str, str], key: str) -> list[Item]:
        return await self._items(root[key]) if key in root else []

    async def _genre_containers(self, root: dict[str, str]) -> list[tuple[str, str]]:
        if "genres_and_moods" not in root:
            return []
        return await self.service.containers(root["genres_and_moods"])

    async def _made_for_you(self, root: dict[str, str]) -> list[Item]:
        for cid, title in await self._genre_containers(root):
            if title.strip().lower() == "discover":
                return await self._items(cid)
        return []

    async def _mixes(self, root: dict[str, str]) -> list[Item]:
        if "yourmusic_root" not in root:
            return []
        for cid, title in await self.service.containers(root["yourmusic_root"]):
            if cid == "playlists" or title.strip().lower() == "playlists":
                mine = await self._items(cid, PAGE)
                return [i for i in mine if i.ref.rsplit(":", 1)[-1].startswith(SPOTIFY_MADE)]
        return []

    async def _genres(self, root: dict[str, str]) -> list[Item]:
        return [Item(ref=make_ref(self.id, "shelf", cid), kind="shelf", title=title,
                     playable=False, browsable=True, provider=self.id)
                for cid, title in await self._genre_containers(root)
                if title.strip().lower() != "discover"]

    async def children(self, ref: str, cursor: str | None = None) -> Page:
        _, kind, cid = parse_ref(ref)
        if kind not in ("shelf", "album"):
            raise NotSupported(f"{self.name} {kind} has no children")
        if cursor is not None and not cursor.isdigit():
            raise InvalidRequest("bad cursor")
        index = int(cursor or 0)
        found, raw = await self._guard(self.service.browse(cid, index, PAGE))
        self._expired = False
        items = [i for i in map(self._item, found) if i]
        return Page(items, str(index + PAGE) if raw >= PAGE else None)

    async def item(self, ref: str) -> Item:
        _, kind, id_ = parse_ref(ref)
        if kind == "artist":
            return (await self.artist(ref))[0]
        if kind != "album":
            raise NotSupported(f"{self.name} {kind} cannot be looked up")
        head, _ = await self._guard(self.service.album(id_))
        self._expired = False
        return Item(ref=ref, kind="album", title=head.title, subtitle=head.subtitle,
                    art_url=head.art_url, browsable=True, provider=self.id)

    async def links(self, ref: str) -> dict[str, Item | None]:
        """The album and artist of a track."""
        _, kind, id_ = parse_ref(ref)
        if kind != "track":
            raise NotSupported(f"{self.name} {kind} has no album or artist link")
        info = await self._guard(self.service.track_info(id_))
        self._expired = False
        return {
            "album": self._link("album", info["album_id"], info["album"],
                                subtitle=info["artist"], art_url=info["album_art_uri"]),
            "artist": self._link("artist", info["artist_id"], info["artist"], playable=False),
        }

    async def radio(self, ref: str) -> list[Item]:
        """A song's radio: the song itself first, then similar ones, none twice."""
        _, kind, id_ = parse_ref(ref)
        if kind != "track":
            raise NotSupported(f"{self.name} {kind} has no radio")
        bare = id_.rsplit(":", 1)[-1]
        found = await self._guard(self._items(f"spotify:trackRadio:{bare}", PAGE))
        self._expired = False
        tracks = {i.ref: i for i in found if i.kind == "track"}
        seed = make_ref(self.id, "track", f"spotify:track:{bare}")
        head = tracks.pop(seed, None) or Item(ref=seed, kind="track", title="", provider=self.id)
        return [head, *tracks.values()]

    def _link(self, kind, raw_id: str | None, title: str | None, **extra) -> Item | None:
        found = re.search(rf"spotify:{kind}:[A-Za-z0-9]+", unquote(raw_id or ""))
        if not found:
            return None
        return Item(ref=make_ref(self.id, kind, found[0]), kind=kind, title=title or "",
                    browsable=True, provider=self.id, **extra)

    async def artist(self, ref: str) -> tuple[Item, list[Item], list[Item]]:
        """(header, top songs, releases)."""
        _, kind, id_ = parse_ref(ref)
        if kind != "artist":
            raise NotSupported(f"{self.name} {kind} is not an artist")
        bare = id_.rsplit(":", 1)[-1]
        found, _ = await self._guard(
            self.service.browse(f"spotify:artistTopTracks:{bare}", 0, TOP_SONGS))
        top = [i for i in map(self._item, found) if i]
        releases = await self._releases(bare)
        # SMAPI has no artist lookup: the name is the releases' usual subtitle, else a top
        # song's. The usual one, as a release can be led by another artist.
        names = Counter(r.subtitle for r in releases if r.subtitle).most_common(1)
        name = names[0][0] if names else next(
            (t.subtitle.split(" - ")[0] for t in top if t.subtitle), "")
        art = await self._artist_art(name, bare) if name else None
        self._expired = False
        head = Item(ref=ref, kind="artist", title=name, art_url=art, playable=False,
                    browsable=True, provider=self.id)
        return head, top, releases

    async def _releases(self, bare: str) -> list[Item]:
        out: list[Item] = []
        # The index bound ends a service that keeps sending full pages with no albums in them.
        for index in range(0, MAX_RELEASES * 5, PAGE):
            found, raw = await self._guard(
                self.service.browse(f"spotify:artist:{bare}", index, PAGE))
            out += [i for i in map(self._item, found) if i and i.kind == "album"]
            if raw < PAGE or len(out) >= MAX_RELEASES:
                break
        return out[:MAX_RELEASES]

    async def _artist_art(self, name: str, bare: str) -> str | None:
        """Only the search hit with this artist's id: never another artist's picture."""
        try:
            hits = await self._guard(self.service.search(name, ["artist"], 10))
        except ProviderAuthExpired:
            raise
        except Exception:  # noqa: BLE001 - a missing picture must not sink the artist page
            log.warning("no artist picture for %s", self.id, exc_info=True)
            return None
        return next((m.art_url for m in hits if m.id == f"spotify:artist:{bare}"), None)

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
                    browsable=kind == "album", provider=self.id)

    async def sonos_target(self, ref: str) -> PlayTarget:
        return (await self.sonos_targets([ref]))[0]

    async def sonos_targets(self, refs: list[str]) -> list[PlayTarget]:
        return await spotify_targets(refs, self.sonos_accounts, self.sid)

    async def connect(self, body: dict[str, Any]) -> dict[str, Any]:
        return {"step": "open_url", "url": await self.service.begin_link()}

    async def complete(self, body: dict[str, Any]) -> dict[str, Any]:
        await self.service.complete_link()
        self._expired = False
        return {"step": "done"}

    async def disconnect(self, which: str | None = None) -> None:
        await self.service.unlink()
        self._expired = False
