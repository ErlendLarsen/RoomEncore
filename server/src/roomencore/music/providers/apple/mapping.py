"""Apple Music API resources as music Items."""
from __future__ import annotations

from ...model import Item, make_ref

# API resource type -> our kind
KIND = {
    "songs": "track", "library-songs": "track",
    "albums": "album", "library-albums": "album",
    "artists": "artist", "library-artists": "artist",
    "playlists": "playlist", "library-playlists": "playlist",
    "stations": "station",
}
# our kind -> (catalogue type, library type)
TYPES = {
    "track": ("songs", "library-songs"),
    "album": ("albums", "library-albums"),
    "artist": ("artists", "library-artists"),
    "playlist": ("playlists", "library-playlists"),
    "station": ("stations", None),
}
LIBRARY_PREFIX = ("i.", "l.", "p.", "r.")
ART = 300


def is_library(id_: str) -> bool:
    return id_.startswith(LIBRARY_PREFIX)


def art(attrs: dict) -> str | None:
    url = (attrs.get("artwork") or {}).get("url")
    return url.replace("{w}", str(ART)).replace("{h}", str(ART)) if url else None


def to_item(res: dict) -> Item | None:
    kind = KIND.get(res.get("type", ""))
    if kind is None:
        return None
    a = res.get("attributes") or {}
    id_ = res["id"]
    entry = None
    if res["type"] == "library-songs":
        entry = id_
        id_ = (a.get("playParams") or {}).get("catalogId") or id_
    ms = a.get("durationInMillis")
    return Item(
        ref=make_ref("apple", kind, id_), kind=kind, title=a.get("name", ""),
        subtitle=a.get("artistName") or a.get("curatorName"), art_url=art(a),
        duration_s=ms // 1000 if ms else None, playable=kind != "artist",
        browsable=kind in ("album", "artist", "playlist"),
        editable=bool(a.get("canEdit")) if res["type"] == "library-playlists" else False,
        provider="apple", entry_id=entry)


def to_items(resources: list[dict]) -> list[Item]:
    return [i for i in (to_item(r) for r in resources) if i is not None]
