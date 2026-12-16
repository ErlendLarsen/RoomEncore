"""Radio streams and podcast episodes: the station or show behind the current track."""

from __future__ import annotations

import logging
from dataclasses import replace
from typing import Any
from urllib.parse import unquote
from xml.etree import ElementTree

from roomencore.model import Track
from roomencore.music.service_items import https_art, iso_date
from roomencore.music.streams import is_stream
from roomencore.sonos.mapping import art_url

log = logging.getLogger(__name__)

_DC = "{http://purl.org/dc/elements/1.1/}"
_UPNP = "{urn:schemas-upnp-org:metadata-1-0/upnp/}"
_SONOS = "{urn:schemas-rinconnetworks-com:metadata-1-0/}"


def _didl(text: str | None) -> tuple[str, ElementTree.Element | None]:
    """(upnp class, root) of a DIDL document; ("", None) when there is none."""
    try:
        root = ElementTree.fromstring(text or "")
    except ElementTree.ParseError:
        return "", None
    return root.findtext(f".//{_UPNP}class") or "", root


def _file_names(uri: str) -> set[str]:
    """The address's last part, as speakers use it for a title: with and without its query."""
    name = unquote(uri).rstrip("/").rpartition("/")[2]
    return {name, name.partition("?")[0]}


def _song(title: str, uri: str, station: str | None) -> str:
    """The stream's song title, or "" for the filler speakers put there instead."""
    junk = (title.casefold() == "stream" or "://" in title or title.startswith("ZPSTR_")
            or title in _file_names(uri) or title == station)
    return "" if junk else title


def describe(track: Track | None, info: dict, coord: Any) -> tuple[Track | None, str | None]:
    """The track with its kind and station or show name, and for a station without a logo
    the media uri to look one up by."""
    if track is None:
        return None, None
    cls, root = _didl(info.get("metadata"))
    if cls.startswith("object.item.audioItem.podcast"):
        show = root.findtext(f".//{_SONOS}podcast")
        published = iso_date(root.findtext(f".//{_SONOS}releaseDate"))
        return replace(track, kind="podcast", source=show or None, published=published), None
    if info.get("duration") not in ("", "0:00:00", None):
        return track, None
    try:
        media = coord.avTransport.GetMediaInfo([("InstanceID", 0)])
    except Exception:  # noqa: BLE001 - the track is still worth showing
        log.debug("Media info read failed", exc_info=True)
        return track, None
    uri = media.get("CurrentURI") or ""
    cls, root = _didl(media.get("CurrentURIMetaData"))
    if "audioBroadcast" not in cls and not is_stream(uri):
        return track, None
    station = logo = None
    if root is not None:
        station = root.findtext(f".//{_DC}title") or None
        logo = root.findtext(f".//{_UPNP}albumArtURI")
    if logo:
        logo = https_art(logo) if logo.startswith("http") else art_url(logo, coord.ip_address)
    art = logo or track.art_url
    title = _song(track.title, track.uri or "", station)
    return (replace(track, kind="radio", source=station, title=title, art_url=art),
            None if art else uri)
