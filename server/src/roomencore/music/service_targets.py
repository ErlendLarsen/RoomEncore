"""Play targets for any Sonos music service, and back from a Sonos uri (pure).

Formats: docs/spikes/2026-12-16-music-service-playback.md.
"""
from __future__ import annotations

import re
from urllib.parse import parse_qs, quote, unquote
from xml.sax.saxutils import escape

from ..errors import NotSupported
from .model import PlayTarget, make_ref
from .providers.spotify_sonos import DIDL
from .service_items import ServiceInfo
from .sonos_accounts import ServiceAccount

_EXTENSIONS = {"audio/mpeg": ".mp3", "audio/mp4": ".mp4", "audio/aac": ".mp4"}
_HLS = "application/vnd.apple.mpegurl"
# kind -> (DIDL item id prefix, upnp class)
_DIDL_KIND = {
    "station": ("10092020", "object.item.audioItem.audioBroadcast"),
    "track": ("10032020", "object.item.audioItem.musicTrack"),
    "album": ("1004206c", "object.container.album.musicAlbum"),
    "playlist": ("1006206c", "object.container.playlistContainer"),
}
_SCHEME_KIND = {"x-sonosapi-stream": "station", "x-sonosapi-hls": "station",
                "x-sonosapi-hls-static": "track", "x-sonosapi-rtrecent": "track",
                "x-sonos-http": "track"}


def _encode(item_id: str) -> str:
    return re.sub(r"%[0-9A-F]{2}", lambda m: m.group(0).lower(), quote(item_id, safe=""))


def target(info: ServiceInfo, kind: str, item_id: str, title: str, mime: str | None,
           account: ServiceAccount | None) -> PlayTarget:
    if kind not in _DIDL_KIND:
        raise NotSupported(f"{info.name} {kind} cannot be played")
    prefix, cls = _DIDL_KIND[kind]
    encoded = _encode(item_id)
    if kind == "station":
        base, flags = f"x-sonosapi-stream:{encoded}", 8224
    elif kind == "track" and mime == _HLS:
        base, flags = f"x-sonosapi-hls-static:{encoded}", 8232
    elif kind == "track":
        base, flags = f"x-sonos-http:{encoded}{_EXTENSIONS.get(mime or '', '')}", 8224
    else:
        base, flags = f"x-rincon-cpcontainer:{prefix}{encoded}", 8300
    sn = account.sn if account else 0
    didl = DIDL.format(item_id=prefix + encoded, title=escape(title), cls=cls,
                       desc=escape(account.desc if account else info.desc))
    return PlayTarget(uri=f"{base}?sid={info.id}&flags={flags}&sn={sn}", metadata=didl,
                      how="set_uri" if kind == "station" else "enqueue")


def ref_for_uri(info: ServiceInfo, uri: str) -> str | None:
    """The ref a Sonos queue/favourite uri points at, or None if it isn't this service's."""
    scheme, _, rest = uri.partition(":")
    body, _, query = rest.partition("?")
    if parse_qs(query).get("sid") != [str(info.id)]:
        return None
    kind = _SCHEME_KIND.get(scheme)
    if scheme == "x-rincon-cpcontainer":
        kind = next((k for k in ("album", "playlist") if body.startswith(_DIDL_KIND[k][0])), None)
        body = body[8:]
    elif scheme == "x-sonos-http":
        body = re.sub(r"\.mp[34]$", "", body)
    if kind is None or not body:
        return None
    return make_ref(f"s{info.id}", kind, unquote(body))
