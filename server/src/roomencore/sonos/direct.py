"""Speakers refuse some services' Sonos uris but play the service's own stream address. The
address is short-lived and can name the listener: it is never logged, stored on disk or
shown; this memory says which item it belongs to."""
from __future__ import annotations

from collections import OrderedDict
from collections.abc import Awaitable, Callable
from dataclasses import replace

from soco.exceptions import SoCoUPnPException

from roomencore.errors import NotSupported, SpeakerError
from roomencore.model import Track
from roomencore.music.model import DirectPlay, Item

REJECTED = {"402", "714", "800"}
_KEEP = 50


def _code(error: Exception) -> str | None:
    cause = error.__cause__
    return str(cause.error_code) if isinstance(cause, SoCoUPnPException) else None


def without_query(track: Track) -> Track:
    """Drop what may identify the listener from a web stream address (a speaker adds it even
    to stations played normally, and keeps it after a restart), and from a speaker picture
    address built on it. Speaker ids and service uris have no "://"."""
    uri = track.uri or ""
    if "?" not in uri or "://" not in uri:
        return track
    art = track.art_url
    if art and "/getaa?" in art:
        art = None
    return replace(track, uri=uri.partition("?")[0], art_url=art)


class DirectSources:
    def __init__(self) -> None:
        self.lookup: Callable[[str], Awaitable[DirectPlay | None]] | None = None
        self._playing: OrderedDict[str, tuple[str, Item]] = OrderedDict()  # address -> uri, item

    def __bool__(self) -> bool:
        return bool(self._playing)

    async def instead_of(self, uri: str, error: SpeakerError, mode: str,
                         play: Callable[[str, str], Awaitable[None]]) -> None:
        """Play `uri`'s stream address through `play`; raises when that is no way out."""
        found = None
        if _code(error) in REJECTED and self.lookup:
            found = await self.lookup(uri)
        if found is None:
            raise error
        if mode != "play_now":
            raise NotSupported("this service's items can only be played now, not queued") from None
        self._playing[found.uri] = (uri, found.item)
        self._playing.move_to_end(found.uri)
        while len(self._playing) > _KEEP:
            self._playing.popitem(last=False)
        try:
            await play(found.uri, found.metadata)
        except SpeakerError as again:  # its text must not carry the address
            code = _code(again)
            raise SpeakerError("the speaker rejected this item"
                               + (f" (UPnP {code})" if code else "")) from None

    def mask(self, track: Track | None, source_uri: str) -> Track | None:
        """The item behind a direct address, under its own uri; None when it isn't one."""
        known = self._playing.get(source_uri)
        if known is None or track is None:
            return None
        uri, item = known
        if item.kind == "station":
            song = "" if "://" in track.title or "?" in track.title else track.title
            return replace(track, uri=uri, kind="radio", source=item.title, title=song,
                           art_url=item.art_url)
        return replace(track, uri=uri, title=item.title, artist=item.subtitle, album=None,
                       art_url=item.art_url, duration_s=track.duration_s or item.duration_s,
                       kind="podcast" if item.episode else None, published=item.published)
