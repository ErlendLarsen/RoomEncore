"""Find a Sonos-linked service's library containers by title or id (SMAPI browse).

The container ids and titles under ``root`` are the service's own and may be localised, so
they are matched, not hard-coded: titles first, then ids. Kind names match ``spotify_web``.
"""
from __future__ import annotations

LIBRARY_KINDS = ["playlists", "albums", "tracks"]

_LIBRARY_TITLES = ("your library", "library", "my music")
_LIBRARY_IDS = ("library", "mymusic")
_TITLES = {"playlists": ("playlist",), "albums": ("album",),
           "tracks": ("liked songs", "songs", "tracks", "saved")}
_IDS = {"playlists": ("playlist",), "albums": ("album",),
        "tracks": ("collection", "tracks", "songs")}

Container = tuple[str, str]  # (id, title)


def library_root(root: list[Container]) -> str | None:
    """The id of the container under root that holds the user's library, if any."""
    for cid, title in root:
        if title.strip().lower() in _LIBRARY_TITLES or any(k in cid.lower() for k in _LIBRARY_IDS):
            return cid
    return None


def _kind(cid: str, title: str) -> str | None:
    t, i = title.lower(), cid.lower()
    for table, text in ((_TITLES, t), (_IDS, i)):
        for kind in LIBRARY_KINDS:
            if any(word in text for word in table[kind]):
                return kind
    return None


def match_library(root: list[Container], library: list[Container]) -> dict[str, str]:
    """{kind: container id}; library children win over root children, first match wins."""
    found: dict[str, str] = {}
    for cid, title in [*library, *root]:
        kind = _kind(cid, title)
        if kind and kind not in found:
            found[kind] = cid
    return found
