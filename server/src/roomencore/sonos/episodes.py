"""The episodes playing as sources. A speaker reports them as plain tracks (no podcast class),
under a uri with other flags and account number, so they are matched on scheme, item id and
service id."""
from __future__ import annotations

from collections import OrderedDict
from dataclasses import replace

from roomencore.model import Track
from roomencore.music.model import Item

_KEEP = 200


def episode_key(uri: str) -> str:
    head, _, query = uri.partition("?")
    sid = next((p for p in query.split("&") if p.startswith("sid=")), "")
    return f"{head}?{sid}"


class Episodes:
    def __init__(self) -> None:
        self._known: OrderedDict[str, tuple[str, Item]] = OrderedDict()  # key -> uri, item

    def remember(self, uri: str, item: Item) -> None:
        self._known[episode_key(uri)] = (uri, item)
        self._known.move_to_end(episode_key(uri))
        while len(self._known) > _KEEP:
            self._known.popitem(last=False)

    def apply(self, track: Track, source_uri: str = "") -> Track | None:
        """`track` as the known episode it is, under the uri we know it by; else None."""
        known = (self._known.get(episode_key(track.uri or ""))
                 or self._known.get(episode_key(source_uri)))
        if known is None:
            return None
        uri, item = known
        junk = not track.title or "://" in track.title or "?" in track.title
        return replace(
            track, uri=uri, kind="podcast",
            title=item.title if junk else track.title,
            artist=track.artist or item.subtitle,
            source=item.show or item.subtitle or track.source or track.album or track.artist,
            art_url=track.art_url or item.art_url,
            duration_s=track.duration_s or item.duration_s,
            published=item.published or track.published)
