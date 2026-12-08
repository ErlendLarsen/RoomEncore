"""Sonos favourites and Sonos playlists as a music provider (spec §7.4, §7.8).

Favourites play from the URI and metadata Sonos stored. Playlist entries are identified by
`<position>@<update id>`, so an edit made against an older copy of the list is refused.
"""
from __future__ import annotations

from collections.abc import Awaitable, Callable

from ...errors import NotFound, PlaylistChanged
from ...model import MediaItem
from ...sonos.backend import SonosBackend
from ..model import Capability, Item, Kind, Page, PlayTarget, make_ref, parse_ref
from ..streams import is_stream
from .base import ProviderBase
from .spotify_sonos import spotify_ref_for_uri

Resolve = Callable[[str], Awaitable[PlayTarget]]
PAGE = 100


class SonosLocalProvider(ProviderBase):
    id = "sonos"
    name = "Sonos"
    positional_entries = True  # "{pos}@{update_id}"

    def __init__(self, backend: SonosBackend, resolve: Resolve,
                 lists_albums: Callable[[], bool] = lambda: False) -> None:
        self._backend = backend
        self._lists_albums = lists_albums  # can the Spotify provider show an album's songs?
        self._resolve = resolve
        self.capabilities = {Capability.LIBRARY, Capability.PLAYLIST_EDIT}
        self.library_kinds = ["favourites", "playlists"]

    async def library(self, kind: str, cursor: str | None = None) -> Page:
        if kind == "favourites":
            return Page([self._fav_item(m) for m in await self._backend.get_favorites()], None)
        if kind == "playlists":
            return Page([self._pl_item(m) for m in await self._backend.get_playlists()], None)
        return await super().library(kind, cursor)

    async def item(self, ref: str) -> Item:
        _, kind, id_ = parse_ref(ref)
        if id_.startswith("fav:"):
            return self._fav_item(await self._favourite(id_[4:]))
        if kind == "playlist":
            return self._pl_item(await self._playlist(id_))
        raise NotFound(f"{ref} not found")

    async def children(self, ref: str, cursor: str | None = None) -> Page:
        pid = parse_ref(ref)[2]
        offset = int(cursor or 0)
        uid = await self._backend.get_playlist_update_id(pid)
        items, total = await self._backend.get_playlist_items(pid, offset, PAGE)
        out = [self._entry(pid, offset + n, uid, m) for n, m in enumerate(items)]
        end = offset + len(items)
        return Page(out, str(end) if items and end < total else None)

    async def sonos_target(self, ref: str) -> PlayTarget:
        _, kind, id_ = parse_ref(ref)
        if id_.startswith("fav:"):
            m = await self._favourite(id_[4:])
        elif kind == "playlist":
            m = await self._playlist(id_)
        elif id_.startswith("pl:") and "#" in id_:
            pid, pos = id_[3:].rsplit("#", 1)
            items, _ = await self._backend.get_playlist_items(pid, int(pos), 1)
            if not items:
                raise NotFound(f"{ref} not found")
            m = items[0]
        else:
            raise NotFound(f"{ref} not found")
        how = "set_uri" if is_stream(m.uri or "") else "enqueue"
        return PlayTarget(uri=m.uri or "", metadata=m.metadata, how=how)

    async def create_playlist(self, name: str) -> Item:
        return self._pl_item(await self._playlist(await self._backend.create_playlist(name)))

    async def rename_playlist(self, ref: str, name: str) -> None:
        await self._backend.rename_playlist(parse_ref(ref)[2], name)

    async def delete_playlist(self, ref: str) -> None:
        await self._backend.delete_playlist(parse_ref(ref)[2])

    async def add_to_playlist(self, ref: str, refs: list[str],
                              position: int | None = None) -> list[str] | None:
        pid = parse_ref(ref)[2]
        for r in refs:
            t = await self._resolve(r)
            await self._backend.add_to_playlist(pid, t.uri, t.metadata)
        return None  # positions shift and the update id changes; the editor re-reads

    async def remove_from_playlist(self, ref: str, entries: list[str]) -> None:
        pid = parse_ref(ref)[2]
        uid = await self._backend.get_playlist_update_id(pid)
        positions = self._positions(entries, uid)
        await self._backend.remove_from_playlist(pid, positions, uid)

    async def reorder_playlist(self, ref: str, entries: list[str]) -> None:
        pid = parse_ref(ref)[2]
        uid = await self._backend.get_playlist_update_id(pid)
        wanted = self._positions(entries, uid)
        order = sorted(wanted)
        froms: list[int] = []
        tos: list[int] = []
        for i, pos in enumerate(wanted):  # sequential moves, as Sonos applies them
            j = order.index(pos)
            if j != i:
                froms.append(j)
                tos.append(i)
                order.insert(i, order.pop(j))
        if froms:
            await self._backend.reorder_playlist(pid, froms, tos, uid)

    @staticmethod
    def _positions(entries: list[str], uid: int) -> list[int]:
        out = []
        for e in entries:
            pos, _, at = e.partition("@")
            if not pos.isdigit() or at != str(uid):
                raise PlaylistChanged("playlist changed; reload and retry")
            out.append(int(pos))
        return out

    def album_ref(self, uri: str | None) -> str | None:
        """The Spotify album a favourite points at, only when its page can be listed."""
        ref = spotify_ref_for_uri(uri or "")
        return ref if ref and ref.startswith("spotify:album:") and self._lists_albums() else None

    async def favourite_ref(self, fid: str) -> str | None:
        """The ref the favourites listing gives for a Sonos favourite id, else None."""
        try:
            return self._fav_item(await self._favourite(fid)).ref
        except Exception:  # unknown id or the favourites lookup failed
            return None

    async def _favourite(self, fid: str) -> MediaItem:
        for m in await self._backend.get_favorites():
            if m.id == fid:
                return m
        raise NotFound(f"favourite {fid} not found")

    async def _playlist(self, pid: str) -> MediaItem:
        for m in await self._backend.get_playlists():
            if m.id == pid:
                return m
        raise NotFound(f"playlist {pid} not found")

    def _fav_item(self, m: MediaItem) -> Item:
        kind = "station" if is_stream(m.uri or "") else _fav_kind(m.metadata or "")
        return Item(ref=make_ref(self.id, kind, f"fav:{m.id}"), kind=kind, title=m.title,
                    subtitle=m.subtitle, art_url=m.art_url, duration_s=None,
                    provider=self.id, track_ref=_spotify_track(m.uri),
                    album_ref=self.album_ref(m.uri))

    def _pl_item(self, m: MediaItem) -> Item:
        return Item(ref=make_ref(self.id, "playlist", m.id), kind="playlist", title=m.title,
                    subtitle=None, art_url=m.art_url, duration_s=None, browsable=True,
                    editable=True, provider=self.id)

    def _entry(self, pid: str, pos: int, uid: int, m: MediaItem) -> Item:
        return Item(ref=make_ref(self.id, "track", f"pl:{pid}#{pos}"), kind="track",
                    title=m.title, subtitle=m.subtitle, art_url=m.art_url, duration_s=None,
                    provider=self.id, entry_id=f"{pos}@{uid}",
                    track_ref=_spotify_track(m.uri))


def _spotify_track(uri: str | None) -> str | None:
    ref = spotify_ref_for_uri(uri or "")
    return ref if ref and ref.startswith("spotify:track:") else None


def _fav_kind(didl: str) -> Kind:
    """A favourite may be a whole album or playlist; its DIDL class says which."""
    if "object.container.album" in didl:
        return "album"
    if "object.container" in didl:
        return "playlist"
    return "track"
