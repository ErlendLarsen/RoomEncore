"""Spotify Web API objects as RoomEncore items. Ref ids are Spotify URIs, like SMAPI's."""
from __future__ import annotations

from ...model import Item, make_ref

PROVIDER = "spotify"


def _art(images: list | None) -> str | None:
    return images[0].get("url") if images else None


def _names(people: list | None) -> str | None:
    return ", ".join(p["name"] for p in people or [] if p.get("name")) or None


def to_item(kind: str, obj: dict, editable: bool = False,
            entry_id: str | None = None) -> Item:
    if kind == "track":
        art = _art((obj.get("album") or {}).get("images"))
        subtitle = _names(obj.get("artists"))
    elif kind == "playlist":
        art = _art(obj.get("images"))
        subtitle = (obj.get("owner") or {}).get("display_name")
    else:
        art = _art(obj.get("images"))
        subtitle = _names(obj.get("artists"))
    ms = obj.get("duration_ms")
    return Item(
        ref=make_ref(PROVIDER, kind, obj["uri"]), kind=kind, title=obj.get("name") or "",
        subtitle=subtitle, art_url=art, duration_s=round(ms / 1000) if ms else None,
        playable=kind != "artist", browsable=kind != "track", editable=editable,
        provider=PROVIDER, entry_id=entry_id)


def spotify_id(ref_id: str) -> str:
    """``spotify:playlist:p1`` → ``p1``."""
    return ref_id.rsplit(":", 1)[-1]
