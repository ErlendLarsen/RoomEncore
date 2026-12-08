"""Apple Music items as Sonos play targets.

URI table: docs/spikes/2026-11-19-m3-apple-music-library.md.

With a Sonos-linked Apple account we build the exact uri + DIDL the Sonos app sends. Without
one we fall back to a music.apple.com share link, which the play layer resolves through
SoCo's ShareLinkPlugin (Sonos' default account) when it enqueues.
"""
from __future__ import annotations

import re
from xml.sax.saxutils import escape

from ....errors import NotSupported
from ...model import PlayTarget, make_ref
from ...sonos_accounts import ServiceAccount

APPLE_SID = 204
_TRACK_Q = "?sid=204&flags=8232&sn={sn}"
_CONT_Q = "?sid=204&flags=8300&sn={sn}"
_TRACK = "object.item.audioItem.musicTrack"
_ALBUM = "object.container.album.musicAlbum"
_PLAYLIST = "object.container.playlistContainer"
_STATION = "object.item.audioItem.audioBroadcast"

_DIDL = (
    '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" '
    'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
    'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" '
    'xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
    '<item id="{item_id}" parentID="-1" restricted="true"><dc:title>{title}</dc:title>'
    "<upnp:class>{cls}</upnp:class>"
    '<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">'
    "{desc}</desc></item></DIDL-Lite>"
)

_SHARE_KIND = {"track": "song", "album": "album", "playlist": "playlist"}


def _shape(kind: str, id_: str) -> tuple[str, str, str, str]:
    """(uri without query, item id, upnp class, query template) for one Apple item."""
    if kind == "track":
        body = f"librarytrack%3A{id_}" if id_.startswith("i.") else f"song%3A{id_}"
        return f"x-sonos-http:{body}.mp4", f"10032020{body}", _TRACK, _TRACK_Q
    if kind == "album":
        key = f"1004206c{'libraryalbum' if id_.startswith('l.') else 'album'}%3A{id_}"
        return f"x-rincon-cpcontainer:{key}", key, _ALBUM, _CONT_Q
    if kind == "playlist":
        key = f"1006206c{'libraryplaylist' if id_.startswith('p.') else 'playlist'}%3A{id_}"
        return f"x-rincon-cpcontainer:{key}", key, _PLAYLIST, _CONT_Q
    if kind == "station":
        return (f"x-sonosapi-radio:radio%3A{id_}", f"100c706cradio%3A{id_}", _STATION,
                _CONT_Q)
    raise NotSupported(f"Apple Music {kind} cannot be played")


def apple_target(kind: str, id_: str, title: str, account: ServiceAccount | None,
                 storefront: str) -> PlayTarget:
    if account is None:
        return _share_target(kind, id_, storefront)
    uri, item_id, cls, query = _shape(kind, id_)
    didl = _DIDL.format(item_id=item_id, title=escape(title), cls=cls,
                        desc=escape(account.desc))
    how = "set_uri" if kind == "station" else "enqueue"
    return PlayTarget(uri=uri + query.format(sn=account.sn), metadata=didl, how=how)


def _share_target(kind: str, id_: str, storefront: str) -> PlayTarget:
    share = _SHARE_KIND.get(kind)
    # Share links only exist for catalogue songs, albums and playlists.
    if share is None or id_[:2] in ("i.", "l.", "p."):
        raise NotSupported("link Apple Music in the Sonos app to play this")
    return PlayTarget(uri=f"https://music.apple.com/{storefront}/{share}/_/{id_}",
                      metadata=None)


_URI = re.compile(
    r"^(?:x-sonos(?:prog)?-http:(?:song|librarytrack)%3A(?P<sid>[^?]+?)\.mp4"
    r"|x-sonosapi-hls-static:(?:song|librarytrack)%3A(?P<hid>[^?]+)"
    r"|x-rincon-cpcontainer:100[46]206c(?P<cont>album|libraryalbum|playlist|libraryplaylist)"
    r"%3A(?P<cid>[^?]+)"
    r"|x-sonosapi-radio:radio%3A(?P<rid>[^?]+))\?(?P<q>.*)$", re.IGNORECASE)


def apple_ref_for_uri(uri: str) -> str | None:
    """The apple: ref a Sonos queue/favourite uri points at, or None if it isn't Apple's."""
    m = _URI.match(uri)
    if not m or f"sid={APPLE_SID}" not in m["q"].split("&"):
        return None
    if m["sid"] or m["hid"]:
        return make_ref("apple", "track", m["sid"] or m["hid"])
    if m["cid"]:
        kind = "album" if "album" in m["cont"].lower() else "playlist"
        return make_ref("apple", kind, m["cid"])
    return make_ref("apple", "station", m["rid"])
