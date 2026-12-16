"""Spotify through the user's own developer app (spec §7.8).

Refs equal the Sonos-link provider's, so items found here play through the Sonos-linked
account. When the sign-in is revoked, ``on_expired`` lets the caller swap the Sonos-link
provider into this slot.
"""
from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import aiohttp

from ....errors import InvalidRequest, NotSupported, PlaylistChanged, ProviderAuthExpired
from ...accounts import AccountStore
from ...model import Capability, Item, Page, PlayTarget, ProviderStatus, Shelf, parse_ref
from ..base import ProviderBase
from ..smapi_provider import MAX_RELEASES
from ..spotify_sonos import SPOTIFY_SID, spotify_ref_for_uri, spotify_targets
from . import pkce
from .client import ACCOUNT, SpotifyClient, SpotifyHTTPError
from .mapping import spotify_id, to_item

PAGE = 50
SEARCH_MAX = 10  # Spotify answers 400 above this for developer apps (February 2026)
_SEARCHABLE = ("track", "album", "artist", "playlist")
_LIBRARY = {"playlists": ("/v1/me/playlists", None, "playlist"),
            "albums": ("/v1/me/albums", "album", "album"),
            "tracks": ("/v1/me/tracks", "track", "track")}


PENDING_TTL = 600  # seconds a started sign-in stays open


@dataclass
class Pending:
    """One sign-in attempt, kept in memory until it finishes or expires."""
    client_id: str
    verifier: str
    state: str
    redirect_uri: str
    expires_at: float


class SpotifyWebProvider(ProviderBase):
    id = "spotify"
    name = "Spotify"
    positional_entries = True  # "{pos}@{snapshot_id}"
    library_kinds = list(_LIBRARY)

    def __init__(self, accounts: AccountStore, sonos_accounts: Any,
                 base_url: str = "https://api.spotify.com", token_url: str = pkce.TOKEN_URL,
                 on_expired: Callable[[], None] | None = None,
                 now: Callable[[], float] = time.time) -> None:
        self._accounts = accounts
        self._sonos = sonos_accounts
        self._base = base_url
        self._token_url = token_url
        self._on_expired = on_expired
        self._now = now
        self._expired = False
        self._me: str | None = None
        self._pending: Pending | None = None
        self._finishing = asyncio.Lock()  # one exchange at a time: an attempt is single-use
        self.capabilities = {Capability.SEARCH, Capability.LIBRARY, Capability.PLAYLIST_EDIT,
                             Capability.SAVE, Capability.RECENT}

    # -- account ---------------------------------------------------------------------------
    def status(self) -> ProviderStatus:
        if not self._accounts.get(ACCOUNT).get("refresh_token"):
            return "not_connected"
        return "needs_reconnect" if self._expired else "connected"

    def _client(self) -> SpotifyClient:
        return SpotifyClient(self._accounts, self._accounts.get(ACCOUNT).get("client_id", ""),
                             base_url=self._base, token_url=self._token_url)

    async def _do(self, method: str, path: str, **kw) -> dict:
        try:
            return await getattr(self._client(), method)(path, **kw)
        except ProviderAuthExpired:
            self._expired = True
            if self._on_expired:
                self._on_expired()
            raise

    async def connect(self, body: dict[str, Any]) -> dict[str, Any]:
        client_id = (body or {}).get("client_id")
        if not isinstance(client_id, str) or not client_id.strip():
            raise InvalidRequest("client_id is required")
        mode = (body or {}).get("mode") or "paste"
        if mode == "relay":
            origin = (body or {}).get("origin")
            if not isinstance(origin, str) or not origin.startswith(("http://", "https://")):
                raise InvalidRequest("origin must be an http(s) address")
            redirect_uri = pkce.RELAY_URI
        elif mode == "paste":
            origin, redirect_uri = None, pkce.REDIRECT_URI
        else:
            raise InvalidRequest("mode must be relay or paste")
        url, verifier, state = pkce.begin(client_id.strip(), redirect_uri, origin)
        self._pending = Pending(client_id.strip(), verifier, state, redirect_uri,
                                self._now() + PENDING_TTL)
        return {"step": "paste_url", "url": url}

    async def complete(self, body: dict[str, Any]) -> dict[str, Any]:
        if self._pending is None:
            raise InvalidRequest("Start the Spotify sign-in first")
        return await self._finish(self._pending, str((body or {}).get("redirect_url") or ""))

    async def finish(self, redirect_url: str) -> dict[str, Any]:
        """The public path: only a live attempt whose state matches may finish."""
        p = self._pending
        if p is None or self._now() > p.expires_at:
            self._pending = None
            raise InvalidRequest("Start the Spotify sign-in first")
        return await self._finish(p, redirect_url)

    async def _finish(self, p: Pending, redirect_url: str) -> dict[str, Any]:
        async with self._finishing:
            if self._pending is not p:  # another finish won while this one waited
                raise InvalidRequest("Start the Spotify sign-in first")
            code = pkce.parse_redirect(redirect_url, p.state)  # a wrong state keeps the attempt
            async with aiohttp.ClientSession() as session:
                tokens = await pkce.exchange(session, p.client_id, code, p.verifier,
                                             self._token_url, p.redirect_uri)
            self._accounts.set(ACCOUNT, {"client_id": p.client_id,
                                         "refresh_token": tokens["refresh_token"],
                                         "access_token": tokens.get("access_token")})
            self._pending, self._expired, self._me = None, False, None
            return {"step": "done"}

    async def disconnect(self, which: str | None = None) -> None:
        self._accounts.delete(ACCOUNT)
        self._expired, self._me = False, None

    async def sonos_linked(self) -> bool:
        return await self._sonos.get(SPOTIFY_SID) is not None

    # -- browsing --------------------------------------------------------------------------
    def ref_for_uri(self, uri: str) -> str | None:
        return spotify_ref_for_uri(uri)

    async def search(self, q, kinds, limit, cursor=None) -> dict[str, Page]:
        wanted = [k for k in kinds if k in _SEARCHABLE]
        if not wanted:
            return {}
        offset = int(cursor or 0)
        limit = min(limit, SEARCH_MAX)
        data = await self._do("get", "/v1/search", params={
            "q": q, "type": ",".join(wanted), "limit": limit, "offset": offset})
        out = {}
        for kind in wanted:
            block = data.get(kind + "s") or {}
            items = [to_item(kind, o) for o in block.get("items") or [] if o]
            out[kind] = Page(items, str(offset + limit) if block.get("next") else None)
        return out

    async def library(self, kind: str, cursor: str | None = None) -> Page:
        if kind not in _LIBRARY:
            return await super().library(kind, cursor)
        path, wrapper, item_kind = _LIBRARY[kind]
        data, offset = await self._page(path, cursor)
        me = await self._me_id() if kind == "playlists" else None
        items = []
        for row in data.get("items") or []:
            obj = row.get(wrapper) if wrapper else row
            if obj:
                items.append(to_item(item_kind, obj, editable=bool(me) and _editable(obj, me)))
        return Page(items, _next(data, offset))

    async def item(self, ref: str) -> Item:
        _, kind, id_ = parse_ref(ref)
        obj = await self._do("get", f"/v1/{kind}s/{spotify_id(id_)}")
        if kind == "playlist":
            return to_item(kind, obj, editable=_editable(obj, await self._me_id()))
        return to_item(kind, obj)

    async def children(self, ref: str, cursor: str | None = None) -> Page:
        _, kind, id_ = parse_ref(ref)
        sid = spotify_id(id_)
        if kind == "playlist":
            snap = (await self._do("get", f"/v1/playlists/{sid}",
                                   params={"fields": "snapshot_id"})).get("snapshot_id")
            data, offset = await self._page(f"/v1/playlists/{sid}/items", cursor)
            items = [to_item("track", _row(row), entry_id=f"{offset + n}@{snap}")
                     for n, row in enumerate(data.get("items") or [])
                     if _row(row).get("uri")]
            return Page(items, _next(data, offset))
        if kind == "album":
            data, offset = await self._page(f"/v1/albums/{sid}/tracks", cursor)
            return Page([to_item("track", o) for o in data.get("items") or [] if o],
                        _next(data, offset))
        if kind == "artist":
            data, offset = await self._page(f"/v1/artists/{sid}/albums", cursor)
            return Page([to_item("album", o) for o in data.get("items") or [] if o],
                        _next(data, offset))
        raise NotSupported(f"Spotify {kind} has no children")

    async def releases(self, ref: str) -> tuple[list[Item], list[Item]]:
        """An artist's (singles, albums); the Sonos link can't tell them apart."""
        sid = spotify_id(parse_ref(ref)[2])
        return await self._group(sid, "single"), await self._group(sid, "album")

    async def _group(self, sid: str, group: str) -> list[Item]:
        out: list[Item] = []
        offset = 0
        while len(out) < MAX_RELEASES:
            data = await self._do("get", f"/v1/artists/{sid}/albums", params={
                "include_groups": group, "limit": PAGE, "offset": offset})
            rows = data.get("items") or []
            out += [to_item("album", o) for o in rows if o]
            offset += len(rows)  # not PAGE: Spotify may send fewer than asked for
            if not rows or not data.get("next"):
                break
        return out[:MAX_RELEASES]

    async def home(self) -> list[Shelf]:
        data = await self._do("get", "/v1/me/player/recently-played", params={"limit": 20})
        items = [to_item("track", row["track"]) for row in data.get("items") or []
                 if row.get("track")]
        title = f"Recently played on {self.name}"
        return [Shelf(title, self.id, items, section="recent")] if items else []

    async def sonos_target(self, ref: str) -> PlayTarget:
        return (await self.sonos_targets([ref]))[0]

    async def sonos_targets(self, refs: list[str]) -> list[PlayTarget]:
        return await spotify_targets(refs, self._sonos)

    # -- playlists and saves ---------------------------------------------------------------
    async def create_playlist(self, name: str) -> Item:
        obj = await self._do("post", "/v1/me/playlists", body={"name": name, "public": False})
        return to_item("playlist", obj, editable=True)

    async def rename_playlist(self, ref: str, name: str) -> None:
        await self._do("put", f"/v1/playlists/{_pid(ref)}", body={"name": name})

    async def delete_playlist(self, ref: str) -> None:
        # Spotify has no playlist delete: unfollowing the user's own playlist removes it
        await self._do("delete", "/v1/me/library",
                       params={"uris": "spotify:playlist:" + _pid(ref)})

    async def add_to_playlist(self, ref: str, refs: list[str],
                              position: int | None = None) -> list[str] | None:
        body: dict[str, Any] = {"uris": [parse_ref(r)[2] for r in refs]}
        if position is not None:
            body["position"] = position
        await self._do("post", f"/v1/playlists/{_pid(ref)}/items", body=body)
        return None

    async def remove_from_playlist(self, ref: str, entries: list[str]) -> None:
        pid = _pid(ref)
        positions, _ = _parse_entries(entries)
        uris = await self._track_uris(pid)
        if any(pos >= len(uris) for pos in positions):
            raise PlaylistChanged("That playlist changed; reload it")
        gone = {uris[pos] for pos in positions}
        # Spotify removes every copy of a uri, so only whole sets of repeats can go
        if sum(u in gone for u in uris) != len(set(positions)):
            raise PlaylistChanged("Spotify can only remove every copy of a repeated song")
        # No snapshot_id: with one, Spotify answers 200 and silently removes nothing. The check
        # against the current uris above stands in for it.
        body = {"items": [{"uri": u} for u in sorted(gone)]}
        await self._edit("delete", f"/v1/playlists/{pid}/items", body)

    async def reorder_playlist(self, ref: str, entries: list[str]) -> None:
        pid = _pid(ref)
        wanted, snap = _parse_entries(entries)
        slots = set(wanted)
        if len(slots) != len(wanted) or min(wanted, default=0) < 0:
            raise InvalidRequest("reorder needs every entry of the playlist exactly once")
        # Rows children() hides (local or unavailable tracks) leave gaps: they keep their place.
        moving = iter(wanted)
        target = [next(moving) if s in slots else s for s in range(max(wanted, default=-1) + 1)]
        current = list(range(len(target)))
        for i, want in enumerate(target):
            j = current.index(want)
            if j == i:
                continue
            out = await self._edit("put", f"/v1/playlists/{pid}/items",
                                   {"range_start": j, "insert_before": i, "snapshot_id": snap})
            snap = out.get("snapshot_id") or snap
            current.insert(i, current.pop(j))

    async def save(self, ref: str) -> None:
        await self._do("put", "/v1/me/library", params={"uris": _saved(ref)})

    async def unsave(self, ref: str) -> None:
        await self._do("delete", "/v1/me/library", params={"uris": _saved(ref)})

    # -- helpers ---------------------------------------------------------------------------
    async def _edit(self, method: str, path: str, body: dict) -> dict:
        try:
            return await self._do(method, path, body=body)
        except SpotifyHTTPError as e:
            if e.status in (400, 412):
                raise PlaylistChanged("That playlist changed; reload it") from None
            raise

    async def _page(self, path: str, cursor: str | None) -> tuple[dict, int]:
        offset = int(cursor or 0)
        return await self._do("get", path, params={"limit": PAGE, "offset": offset}), offset

    async def _track_uris(self, pid: str) -> list[str]:
        uris: list[str] = []
        cursor: str | None = None
        while True:
            data, offset = await self._page(f"/v1/playlists/{pid}/items", cursor)
            uris += [_row(row).get("uri") or "" for row in data.get("items") or []]
            cursor = _next(data, offset)
            if cursor is None:
                return uris

    async def _me_id(self) -> str:
        if self._me is None:
            self._me = (await self._do("get", "/v1/me")).get("id") or ""
        return self._me


def _pid(ref: str) -> str:
    _, kind, id_ = parse_ref(ref)
    if kind != "playlist":
        raise InvalidRequest(f"{ref!r} is not a playlist")
    return spotify_id(id_)


def _row(row: dict) -> dict:
    """A playlist row's track: "item" since Spotify's Feb 2026 API, "track" before."""
    return row.get("item") or row.get("track") or {}


def _saved(ref: str) -> str:
    _, kind, id_ = parse_ref(ref)
    if kind not in ("track", "album"):
        raise NotSupported(f"Spotify can't save a {kind} here")
    return f"spotify:{kind}:{spotify_id(id_)}"


def _parse_entries(entries: list[str]) -> tuple[list[int], str]:
    try:
        pairs = [e.split("@", 1) for e in entries]
        positions = [int(p) for p, _ in pairs]
    except ValueError:
        raise InvalidRequest("bad playlist entry id") from None
    snaps = {s for _, s in pairs}
    if len(snaps) != 1:
        raise PlaylistChanged("That playlist changed; reload it")
    return positions, snaps.pop()


def _editable(obj: dict, me: str) -> bool:
    return bool(obj.get("collaborative")) or (obj.get("owner") or {}).get("id") == me


def _next(data: dict, offset: int) -> str | None:
    return str(offset + PAGE) if data.get("next") else None
