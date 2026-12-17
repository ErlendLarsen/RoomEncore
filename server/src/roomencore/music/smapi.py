"""Sonos-linked music services (e.g. Spotify) through SoCo's MusicService."""

from __future__ import annotations

import asyncio
import re
import threading
from collections.abc import Callable
from typing import Any
from urllib.parse import quote
from xml.sax.saxutils import escape

import soco.music_services
from requests.exceptions import RequestException
from soco.data_structures import to_didl_string
from soco.exceptions import MusicServiceAuthException, MusicServiceException

from ..errors import InvalidRequest, NeedsLink, SpeakerError
from ..model import MediaItem, MediaKind
from .tokens import TokenFile

KIND_CATEGORY = {"track": "tracks", "album": "albums", "playlist": "playlists",
                 "artist": "artists"}
_BROWSE_KINDS = ("track", "album", "playlist")  # artists are only searched for
# track_info key -> SOAP key
_TRACK_INFO = {"artist_id": "artistId", "artist": "artist", "album_id": "albumId",
               "album": "album", "album_art_uri": "albumArtURI"}

# A service playlist is queued the way Sonos share links queue one (SoCo ShareLinkPlugin):
# SoCo's generic "0fffffff" container id makes the speaker answer UPnP 804.
PLAYLIST_KEY = "1006206c"
_PLAYLIST_DIDL = (
    '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" '
    'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
    'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" '
    'xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
    '<item id="{item_id}" parentID="-1" restricted="true"><dc:title>{title}</dc:title>'
    "<upnp:class>object.container.playlistContainer</upnp:class>"
    '<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">'
    "{desc}</desc></item></DIDL-Lite>"
)


def _playlist_ref(service_id: str, title: str, desc: str) -> tuple[str, str]:
    """(uri, DIDL) for a service playlist; escapes lower-cased as share links send them."""
    encoded = re.sub(r"%[0-9A-F]{2}", lambda m: m.group(0).lower(), quote(service_id, safe=""))
    item_id = PLAYLIST_KEY + encoded
    didl = _PLAYLIST_DIDL.format(item_id=item_id, title=escape(title), desc=escape(desc))
    return "x-rincon-cpcontainer:" + item_id, didl


def _is_auth_fault(exc: Exception) -> bool:
    if isinstance(exc, MusicServiceAuthException):
        return True
    text = str(exc)
    return isinstance(exc, MusicServiceException) and (
        "Auth" in text or "TokenRefreshRequired" in text)


class SmapiService:
    def __init__(self, name: str, device: Callable[[], Any], tokens: TokenFile,
                 factory: Callable[..., Any] = soco.music_services.MusicService,
                 anonymous: bool = False) -> None:
        self.name = name
        self.anonymous = anonymous  # needs no sign-in, so no token either
        self._device = device
        self._tokens = tokens
        self._factory = factory
        self._svc: Any = None  # one instance, so SoCo's cached link code survives
        self._lock = threading.Lock()

    def _service(self) -> Any:
        with self._lock:
            if self._svc is None:
                dev = self._device()
                if dev is None:
                    raise SpeakerError("no speaker available")
                self._svc = self._factory(self.name, token_store=self._tokens, device=dev)
            return self._svc

    def has_token(self, service_id: int) -> bool:
        """Like linked(), from the token file alone: never builds the service."""
        return self.anonymous or self._tokens.has_service(str(service_id))

    def linked(self) -> bool:
        if self.anonymous:
            return True
        try:
            return self._tokens.has_service(self._service().service_id)
        except (SpeakerError, MusicServiceException, RequestException, OSError):
            return False

    async def begin_link(self) -> str:
        return await asyncio.to_thread(lambda: self._service().begin_authentication())

    async def complete_link(self) -> None:
        def run() -> None:
            try:
                self._service().complete_authentication()
            except MusicServiceException as exc:
                raise InvalidRequest("link not pending or not finished yet") from exc
        await asyncio.to_thread(run)

    async def unlink(self) -> None:
        """Forget this service's saved login; the Sonos app's own link is untouched."""
        await asyncio.to_thread(lambda: self._tokens.drop_service(self._service().service_id))

    async def call(self, fn: Callable[[Any], Any]) -> Any:
        """Run fn(MusicService) off the loop; a rejected sign-in becomes NeedsLink."""
        def run() -> Any:
            svc = self._service()
            if not self.anonymous and not self._tokens.has_service(svc.service_id):
                raise NeedsLink(self.name)
            try:
                return fn(svc)
            except Exception as exc:
                if not self.anonymous and _is_auth_fault(exc):
                    with self._lock:  # parallel calls fail together
                        self._tokens.drop_service(svc.service_id)  # shows as unlinked, can relink
                    raise NeedsLink(self.name) from exc
                raise
        return await asyncio.to_thread(run)

    def _item(self, raw: Any, kind: MediaKind) -> MediaItem:
        meta = raw.metadata
        # Tracks nest artist/album/art under track_metadata; collections keep them flat.
        info = getattr(meta.get("track_metadata"), "metadata", None) or meta
        album = info.get("album") if kind == "track" else None
        subtitle = " - ".join(p for p in (info.get("artist"), album) if p) or None
        sid, title = meta.get("id") or raw.item_id, meta.get("title") or ""
        uri, didl = raw.uri, None
        if kind == "playlist" and meta.get("id"):
            uri, didl = _playlist_ref(sid, title, raw.desc)
        return MediaItem(
            # the service's own id (what get_metadata wants), not the DIDL item_id
            id=sid, title=title, subtitle=subtitle, art_url=info.get("album_art_uri"),
            kind=kind, service=self.name, uri=uri, metadata=didl or to_didl_string(raw))

    async def search(self, query: str, kinds: list[MediaKind], limit: int,
                     index: int = 0) -> list[MediaItem]:
        # All kinds at once: each is a round trip to the service, and "All" asks for three.
        wanted = [(kind, KIND_CATEGORY[kind]) for kind in kinds if kind in KIND_CATEGORY]
        found = await asyncio.gather(*(self._category(c, query, limit, index) for _, c in wanted))
        return [self._item(r, kind) for (kind, _), res in zip(wanted, found, strict=True)
                for r in res]

    async def _category(self, category: str, query: str, limit: int,
                        index: int = 0) -> list[Any]:
        try:
            return await self.call(lambda s: s.search(category, query, index, limit))
        except MusicServiceException:
            return []  # one broken category must not sink the rest (auth became NeedsLink)

    async def album(self, album_id: str) -> tuple[MediaItem, list[MediaItem]]:
        res = await self.call(lambda s: s.get_metadata(item=album_id))
        tracks = [self._item(r, "track") for r in res]
        first = tracks[0] if tracks else None
        info = (getattr(res[0].metadata.get("track_metadata"), "metadata", None) or {}
                if res else {})
        title = info.get("album") or (first.title if first else album_id)
        header = MediaItem(
            id=album_id, title=title, subtitle=info.get("artist"),
            art_url=first.art_url if first else None, kind="album", service=self.name,
            uri="", metadata=None, queueable=False)
        return header, tracks

    async def track_info(self, item_id: str) -> dict:
        """A track's artist and album, with their ids; missing values are None."""
        res = await self.call(lambda s: s.get_extended_metadata(item_id))
        meta = ((res or {}).get("mediaMetadata") or {}).get("trackMetadata") or {}
        return {key: meta.get(soap) for key, soap in _TRACK_INFO.items()}

    async def browse(self, item_id: str, index: int, count: int) -> tuple[list[MediaItem], int]:
        """One getMetadata page: tracks, albums and playlists, plus how many SoCo returned."""
        res = list(await self.call(
            lambda s: s.get_metadata(item=item_id, index=index, count=count)))
        return [self._item(r, r.metadata["item_type"]) for r in res
                if r.metadata.get("item_type") in _BROWSE_KINDS], len(res)

    async def containers(self, item_id: str) -> list[tuple[str, str]]:
        """(id, title) of the folders under a container, for finding the library."""
        res = await self.call(lambda s: s.get_metadata(item=item_id, index=0, count=100))
        return [(r.metadata.get("id") or r.item_id, r.metadata.get("title") or "") for r in res
                if r.metadata.get("item_type") not in _BROWSE_KINDS]
