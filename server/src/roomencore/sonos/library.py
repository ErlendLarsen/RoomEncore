"""Sonos favourites and playlists, as blocking calls on one speaker.

Library data is household-wide, so any reachable speaker answers. Run these in a thread.
"""

from __future__ import annotations

import logging
from typing import Any
from xml.sax.saxutils import escape

from soco.data_structures import to_didl_string
from soco.plugins.sharelink import ShareLinkPlugin

from roomencore.errors import InvalidRequest, NotFound, PlaylistChanged
from roomencore.model import MediaItem
from roomencore.music.streams import is_stream

log = logging.getLogger(__name__)

APPEND = 4294967295  # 2**32 - 1: "at the end", as SoCo's add_item_to_sonos_playlist sends

# Verbatim from SoCo 0.32 ShareLinkPlugin.add_share_link_to_queue.
_SHARE_DIDL = (
    '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" '
    'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
    'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" '
    'xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
    '<item id="{item_id}" parentID="-1" restricted="true"><dc:title>{title}</dc:title>'
    '<upnp:class>{item_class}</upnp:class>'
    '<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">'
    "SA_RINCON{sn}_X_#Svc{sn}-0-Token</desc></item></DIDL-Lite>"
)


def _art(spk: Any, art: str | None) -> str | None:
    if art and not art.startswith(("http://", "https://")):
        return f"http://{spk.ip_address}:1400{art}"
    return art or None


def favorites(spk: Any) -> list[MediaItem]:
    items = []
    for fav in spk.music_library.get_sonos_favorites(complete_result=True):
        try:
            items.append(_favorite(spk, fav))
        except Exception as exc:  # noqa: BLE001 - one odd favourite must not hide the rest
            log.debug("Skipping favourite %r: %s", getattr(fav, "title", "?"), exc)
    return items


def _favorite(spk: Any, fav: Any) -> MediaItem:
    uri = fav.reference.get_uri()  # raises without resMD/resource, or on bad XML
    station = is_stream(uri)
    return MediaItem(
        id=fav.item_id, title=fav.title, subtitle=getattr(fav, "description", None) or None,
        art_url=_art(spk, getattr(fav, "album_art_uri", None)),
        kind="station" if station else "favorite",
        service="Sonos", uri=uri, metadata=fav.resource_meta_data, queueable=not station)


def playlists(spk: Any) -> list[MediaItem]:
    return [MediaItem(id=p.item_id, title=p.title, subtitle=None,
                      art_url=_art(spk, getattr(p, "album_art_uri", None)), kind="playlist",
                      service="Sonos", uri=p.get_uri(), metadata=to_didl_string(p))
            for p in spk.get_sonos_playlists(complete_result=True)]


def playlist_items(spk: Any, playlist_id: str, offset: int,
                   limit: int) -> tuple[list[MediaItem], int]:
    _require(spk, playlist_id)
    result = spk.music_library.browse_by_idstring("sonos_playlists", playlist_id,
                                                  start=offset, max_items=limit)
    items = []
    for item in result:
        uri = item.get_uri()
        items.append(MediaItem(
            id=item.item_id, title=item.title, subtitle=getattr(item, "creator", None) or None,
            art_url=_art(spk, getattr(item, "album_art_uri", None)), kind="track",
            service="Sonos", uri=uri, metadata=to_didl_string(item),
            queueable=not is_stream(uri)))
    return items, int(result.total_matches)


def create_playlist(spk: Any, title: str) -> str:
    return spk.create_sonos_playlist(title).item_id


def add_to_playlist(spk: Any, playlist_id: str, uri: str, metadata: str | None) -> None:
    """Append, as SoCo's add_item_to_sonos_playlist does, but from a uri + DIDL."""
    _require(spk, playlist_id)
    if ShareLinkPlugin(spk).is_share_link(uri):
        uri, metadata = share_link_didl(spk, uri)
    spk.avTransport.AddURIToSavedQueue([
        ("InstanceID", 0), ("UpdateID", _update_id(spk, playlist_id)), ("ObjectID", playlist_id),
        ("EnqueuedURI", uri), ("EnqueuedURIMetaData", metadata or ""),
        ("AddAtIndex", APPEND)])


def update_id(spk: Any, playlist_id: str) -> int:
    _require(spk, playlist_id)
    return _update_id(spk, playlist_id)


def _update_id(spk: Any, playlist_id: str) -> int:
    response, _ = spk.music_library._music_lib_search(playlist_id, 0, 1)
    return int(response["UpdateID"])


def _checked(spk: Any, playlist_id: str, expected: int) -> Any:
    playlist = _find(spk, playlist_id)
    if _update_id(spk, playlist_id) != expected:
        raise PlaylistChanged("playlist changed; reload and retry")
    return playlist


def remove_from_playlist(spk: Any, playlist_id: str, positions: list[int],
                         expected: int) -> None:
    playlist = _checked(spk, playlist_id, expected)
    gone = sorted(set(positions), reverse=True)  # highest first, so earlier ones don't shift
    spk.reorder_sonos_playlist(playlist, gone, [None] * len(gone), update_id=expected)


def reorder_playlist(spk: Any, playlist_id: str, from_positions: list[int],
                     to_positions: list[int], expected: int) -> None:
    playlist = _checked(spk, playlist_id, expected)
    spk.reorder_sonos_playlist(playlist, from_positions, to_positions, update_id=expected)


def rename_playlist(spk: Any, playlist_id: str, title: str) -> None:
    playlist = _find(spk, playlist_id)
    spk.contentDirectory.UpdateObject([
        ("ObjectID", playlist_id),
        ("CurrentTagValue", f"<dc:title>{escape(playlist.title)}</dc:title>"),
        ("NewTagValue", f"<dc:title>{escape(title)}</dc:title>")])


def delete_playlist(spk: Any, playlist_id: str) -> None:
    spk.remove_sonos_playlist(_find(spk, playlist_id))


def share_link_didl(spk: Any, url: str) -> tuple[str, str]:
    """The uri + DIDL that ShareLinkPlugin.add_share_link_to_queue would enqueue."""
    for service in ShareLinkPlugin(spk).services:
        if service.canonical_uri(url):
            share_type, encoded = service.extract(url)
            magic = service.magic()[share_type]
            return magic["prefix"] + encoded, _SHARE_DIDL.format(
                item_id=magic["key"] + encoded, title="", item_class=magic["class"],
                sn=service.service_number())
    raise InvalidRequest(f"unsupported share link: {url}")


def _require(spk: Any, playlist_id: str) -> None:
    # Browsing an unknown SQ:n returns an empty result rather than an error.
    _find(spk, playlist_id)


def _find(spk: Any, playlist_id: str) -> Any:
    for p in spk.get_sonos_playlists(complete_result=True):
        if p.item_id == playlist_id:
            return p
    raise NotFound(f"playlist {playlist_id} not found")

