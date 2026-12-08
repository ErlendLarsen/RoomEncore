"""Spotify items as Sonos play targets.

URI table: docs/spikes/2026-11-19-m3-apple-music-library.md (Spotify rows; sid 9 on this
household). With a Sonos-linked Spotify account we build the uri + DIDL the Sonos app sends;
without one we hand back an open.spotify.com share link for SoCo's ShareLinkPlugin.
Ref ids are Spotify URIs (``spotify:track:<id>``).
"""
from __future__ import annotations

import re
from urllib.parse import quote, unquote
from xml.sax.saxutils import escape

from ...errors import NotSupported
from ..model import PlayTarget, make_ref, parse_ref
from ..sonos_accounts import ServiceAccount, SonosAccounts

SPOTIFY_SID = 9
_CLASS = {"track": "object.item.audioItem.musicTrack",
          "album": "object.container.album.musicAlbum",
          "playlist": "object.container.playlistContainer"}
_PREFIX = {"album": "1004206c", "playlist": "1006206c"}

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


def _kind(spotify_uri: str) -> str:
    parts = spotify_uri.split(":")
    if len(parts) != 3 or parts[0] != "spotify" or parts[1] not in _CLASS:
        raise NotSupported(f"Spotify item {spotify_uri!r} cannot be played")
    return parts[1]


def spotify_target(spotify_uri: str, title: str, account: ServiceAccount | None) -> PlayTarget:
    kind = _kind(spotify_uri)
    if account is None:
        _, _, id_ = spotify_uri.split(":")
        return PlayTarget(uri=f"https://open.spotify.com/{kind}/{id_}", metadata=None)
    enc = quote(spotify_uri, safe="")
    if kind == "track":
        uri = f"x-sonos-spotify:{enc}?sid={account.sid}&flags=8232&sn={account.sn}"
        item_id = f"00032020{enc}"
    else:
        item_id = f"{_PREFIX[kind]}{enc}"
        uri = f"x-rincon-cpcontainer:{item_id}?sid={account.sid}&flags=8300&sn={account.sn}"
    didl = _DIDL.format(item_id=item_id, title=escape(title), cls=_CLASS[kind],
                        desc=escape(account.desc))
    return PlayTarget(uri=uri, metadata=didl)


async def spotify_targets(refs: list[str], accounts: SonosAccounts,
                          sid: int = SPOTIFY_SID) -> list[PlayTarget]:
    """Targets for many refs with one account lookup: a miss is not cached and rescans."""
    account = await accounts.get(sid)
    return [spotify_target(parse_ref(ref)[2], "", account) for ref in refs]


_URI = re.compile(
    r"^(?:x-sonos-spotify:|x-sonosprog-spotify:|x-rincon-cpcontainer:100[46]206c)"
    r"(?P<body>spotify%3A(?:track|album|playlist)%3A[^?]+)\?(?P<q>.*)$", re.IGNORECASE)


def spotify_ref_for_uri(uri: str, sid: int = SPOTIFY_SID) -> str | None:
    """The spotify: ref a Sonos queue/favourite uri points at, or None if it isn't Spotify's."""
    m = _URI.match(uri)
    if not m or f"sid={sid}" not in m["q"].split("&"):
        return None
    spotify_uri = unquote(m["body"])
    return make_ref("spotify", spotify_uri.split(":")[1], spotify_uri)


def spotify_uri_in(text: str) -> str | None:
    """A ``spotify:<kind>:<id>`` uri found (possibly %-encoded) inside an SMAPI id or uri.

    User-scoped playlist ids (``spotify:user:<u>:playlist:<id>``) become ``spotify:playlist:<id>``.
    """
    m = re.search(r"spotify:(?:user:[^:]+:)?(track|album|playlist):([A-Za-z0-9]+)",
                  unquote(text or ""))
    return f"spotify:{m[1]}:{m[2]}" if m else None
