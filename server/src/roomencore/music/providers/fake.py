"""In-memory provider for tests and ROOMENCORE_FAKE=1."""
from __future__ import annotations

import asyncio
from collections import Counter
from typing import Any

from ...errors import NotEditable, NotFound, NotSupported
from ..model import Capability, Item, Page, PlayTarget, ProviderStatus, Shelf, make_ref, parse_ref
from .base import ProviderBase


class FakeProvider(ProviderBase):
    def __init__(
        self,
        id: str = "fake",
        name: str = "Fake",
        caps: set[Capability] | None = None,
        delay_s: float = 0.0,
        fail: Exception | None = None,
        page_size: int = 50,
    ) -> None:
        self.id = id
        self.name = name
        self.capabilities = set(Capability) if caps is None else set(caps)
        self.library_kinds = ["playlist", "album", "track"]
        self.delay_s = delay_s
        self.fail = fail
        self.page_size = page_size
        self.calls: Counter[str] = Counter()
        self._status: ProviderStatus = "connected"
        self.tracks = {f"t{n}": f"Track {n}" for n in range(1, 7)}
        self.albums = {"a1": ("Album 1", ["t1", "t2", "t3"])}
        self.stations = {"s1": "Station 1"}
        self.artists = {"ar1": "Fake Artist"}
        self._next_entry = 4
        # playlist id -> {"name", "editable", "entries": [(entry_id, track_id)]}
        self.playlists: dict[str, dict[str, Any]] = {
            "p1": {"name": "Playlist 1", "editable": True,
                   "entries": [(f"e{n}", f"t{n}") for n in range(1, 5)]},
            "p2": {"name": "Not mine", "editable": False, "entries": [("e1", "t5")]},
        }
        self.saved: set[str] = set()

    # helpers
    def set_status(self, status: ProviderStatus) -> None:
        self._status = status

    def status(self) -> ProviderStatus:
        return self._status

    async def _hit(self, name: str) -> None:
        self.calls[name] += 1
        if self.delay_s:
            await asyncio.sleep(self.delay_s)
        if self.fail is not None:
            raise self.fail

    def _ref(self, kind: str, id_: str) -> str:
        return make_ref(self.id, kind, id_)  # type: ignore[arg-type]

    def _track(self, tid: str, entry_id: str | None = None) -> Item:
        return Item(ref=self._ref("track", tid), kind="track", title=self.tracks[tid],
                    subtitle="Fake Artist", duration_s=180, provider=self.id, entry_id=entry_id)

    def _playlist(self, pid: str) -> Item:
        pl = self.playlists[pid]
        return Item(ref=self._ref("playlist", pid), kind="playlist", title=pl["name"],
                    browsable=True, editable=pl["editable"], provider=self.id)

    def _album(self, aid: str) -> Item:
        return Item(ref=self._ref("album", aid), kind="album", title=self.albums[aid][0],
                    subtitle="Fake Artist", browsable=True, provider=self.id)

    def _artist(self, aid: str) -> Item:
        return Item(ref=self._ref("artist", aid), kind="artist", title=self.artists[aid],
                    playable=False, browsable=True, provider=self.id)

    def _station(self, sid: str) -> Item:
        return Item(ref=self._ref("station", sid), kind="station", title=self.stations[sid],
                    provider=self.id)

    def _page(self, items: list[Item], cursor: str | None) -> Page:
        start = int(cursor or 0)
        end = start + self.page_size
        return Page(items[start:end], str(end) if end < len(items) else None)

    def _own(self, ref: str) -> tuple[str, str]:
        provider, kind, id_ = parse_ref(ref)
        if provider != self.id:
            raise NotFound(ref)
        return kind, id_

    def _editable(self, ref: str) -> dict[str, Any]:
        _, pid = self._own(ref)
        if pid not in self.playlists:
            raise NotFound(ref)
        pl = self.playlists[pid]
        if not pl["editable"]:
            raise NotEditable(ref)
        return pl

    def _new_entry(self) -> str:
        self._next_entry += 1
        return f"e{self._next_entry}"

    # provider surface
    def ref_for_uri(self, uri: str) -> str | None:
        prefix = f"x-{self.id}:"
        return self._ref("track", uri[len(prefix):]) if uri.startswith(prefix) else None

    async def search(self, q, kinds, limit, cursor=None) -> dict[str, Page]:
        await self._hit("search")
        q = q.lower()
        pools = {
            "track": [self._track(t) for t, title in self.tracks.items() if q in title.lower()],
            "album": [self._album(a) for a, (t, _) in self.albums.items() if q in t.lower()],
            "playlist": [self._playlist(p) for p, pl in self.playlists.items()
                         if q in pl["name"].lower()],
            "station": [self._station(s) for s, t in self.stations.items() if q in t.lower()],
        }
        out = {}
        for kind in kinds:
            items = pools.get(kind, [])
            start = int(cursor or 0)
            out[kind] = Page(items[start:start + limit],
                             str(start + limit) if start + limit < len(items) else None)
        return out

    async def library(self, kind, cursor=None) -> Page:
        await self._hit("library")
        items = {
            "track": [self._track(t) for t in self.tracks],
            "album": [self._album(a) for a in self.albums],
            "playlist": [self._playlist(p) for p in self.playlists],
        }.get(kind, [])
        return self._page(items, cursor)

    async def item(self, ref) -> Item:
        await self._hit("item")
        kind, id_ = self._own(ref)
        try:
            return {"track": self._track, "album": self._album, "playlist": self._playlist,
                    "station": self._station, "artist": self._artist}[kind](id_)
        except KeyError as exc:
            raise NotFound(ref) from exc

    async def children(self, ref, cursor=None) -> Page:
        await self._hit("children")
        kind, id_ = self._own(ref)
        if kind == "playlist" and id_ in self.playlists:
            items = [self._track(t, e) for e, t in self.playlists[id_]["entries"]]
        elif kind == "album" and id_ in self.albums:
            items = [self._track(t) for t in self.albums[id_][1]]
        else:
            raise NotFound(ref)
        return self._page(items, cursor)

    async def home(self) -> list[Shelf]:
        await self._hit("home")
        return [Shelf("Fake picks", self.id, [self._album("a1"), self._playlist("p1")])]

    async def links(self, ref) -> dict[str, Item | None]:
        await self._hit("links")
        kind, id_ = self._own(ref)
        if kind != "track" or id_ not in self.tracks:
            raise NotFound(ref)
        return {"album": self._album("a1"), "artist": self._artist("ar1")}

    async def artist(self, ref) -> tuple[Item, list[Item], list[Item]]:
        await self._hit("artist")
        kind, id_ = self._own(ref)
        if kind != "artist" or id_ not in self.artists:
            raise NotFound(ref)
        return (self._artist(id_), [self._track(t) for t in self.tracks],
                [self._album(a) for a in self.albums])

    async def radio(self, ref) -> list[Item]:
        await self._hit("radio")
        kind, id_ = self._own(ref)
        if kind != "track":
            raise NotSupported(f"{self.name} {kind} has no radio")
        return [self._track(id_), *(self._track(t) for t in self.tracks if t != id_)]

    async def sonos_target(self, ref) -> PlayTarget:
        await self._hit("sonos_target")
        _, id_ = self._own(ref)
        how = "set_uri" if parse_ref(ref)[1] == "station" else "enqueue"
        return PlayTarget(f"x-{self.id}:{id_}", "<DIDL/>", how)

    async def create_playlist(self, name) -> Item:
        await self._hit("create_playlist")
        pid = f"p{len(self.playlists) + 1}"
        self.playlists[pid] = {"name": name, "editable": True, "entries": []}
        return self._playlist(pid)

    async def rename_playlist(self, ref, name) -> None:
        await self._hit("rename_playlist")
        self._editable(ref)["name"] = name

    async def delete_playlist(self, ref) -> None:
        await self._hit("delete_playlist")
        self._editable(ref)
        del self.playlists[self._own(ref)[1]]

    async def add_to_playlist(self, ref, refs, position=None) -> list[str] | None:
        await self._hit("add_to_playlist")
        pl = self._editable(ref)
        new = [(self._new_entry(), self._own(r)[1]) for r in refs]
        at = len(pl["entries"]) if position is None else position
        pl["entries"][at:at] = new
        return [e for e, _ in new]

    async def remove_from_playlist(self, ref, entries) -> None:
        await self._hit("remove_from_playlist")
        pl = self._editable(ref)
        gone = set(entries)
        pl["entries"] = [(e, t) for e, t in pl["entries"] if e not in gone]

    async def reorder_playlist(self, ref, entries) -> None:
        await self._hit("reorder_playlist")
        pl = self._editable(ref)
        by_id = dict(pl["entries"])
        pl["entries"] = [(e, by_id[e]) for e in entries]

    async def save(self, ref) -> None:
        await self._hit("save")
        self.saved.add(ref)

    async def unsave(self, ref) -> None:
        await self._hit("unsave")
        self.saved.discard(ref)

    async def connect(self, body) -> dict[str, Any]:
        await self._hit("connect")
        self._status = "connected"
        return {"step": "done"}

    async def complete(self, body) -> dict[str, Any]:
        await self._hit("complete")
        return {"step": "done"}

    async def disconnect(self, which=None) -> None:
        await self._hit("disconnect")
        self._status = "not_connected"
