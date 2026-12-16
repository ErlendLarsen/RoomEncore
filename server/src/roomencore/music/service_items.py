"""Items from any Sonos music service, as SoCo returns them (pure)."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from .model import Item, Kind, make_ref


@dataclass(frozen=True)
class ServiceInfo:
    id: int
    name: str
    auth: str

    @property
    def service_type(self) -> int:
        return self.id * 256 + 7

    @property
    def anonymous(self) -> bool:
        return self.auth == "Anonymous"

    @property
    def desc(self) -> str:
        """The DIDL account token when no favourite has shown us a real one."""
        suffix = "" if self.anonymous else f"X_#Svc{self.service_type}-0-Token"
        return f"SA_RINCON{self.service_type}_{suffix}"


def https_art(art: str | None) -> str | None:
    """The art proxy only fetches speaker URLs over http."""
    if art and art.startswith("http://"):
        return "https://" + art.removeprefix("http://")
    return art or None


def rank(items: list[Item], query: str) -> list[Item]:
    """Exact title first, then titles starting with the query, then containing it (stable)."""
    q = query.casefold()

    def score(item: Item) -> int:
        title = item.title.casefold()
        return 0 if title == q else 1 if title.startswith(q) else 2 if q in title else 3

    return sorted(items, key=score)


def seconds(value: Any) -> int | None:
    text = str(value or "")
    return int(text) or None if text.isdigit() else None


def iso_date(value: Any) -> str | None:
    """A date or date-time string as ISO 8601, or None. Services send year 1 for "no date"."""
    try:
        text = str(value or "").strip()
        year = datetime.fromisoformat(text).year
    except ValueError:
        return None
    return text if year >= 1900 else None


def is_episode(semantic_type: Any) -> bool:
    return str(semantic_type or "").startswith("episode")


def _kind(meta: Any) -> tuple[Kind, bool, bool]:
    """(kind, playable, browsable)."""
    item_type = meta.get("item_type")
    if item_type == "stream":
        return "station", True, False
    if item_type == "track":
        return "track", True, False
    if item_type in ("album", "playlist") and str(meta.get("can_play")).lower() == "true":
        return item_type, True, True
    return "shelf", False, True


def to_item(raw: Any, provider_id: str) -> Item | None:
    meta = raw.metadata
    id_, title = meta.get("id"), meta.get("title")
    if not id_ or not title:
        return None
    nested = meta.get("stream_metadata") or meta.get("track_metadata")
    info = getattr(nested, "metadata", None) or meta
    art = info.get("album_art_uri") or info.get("logo")
    art = https_art(art)
    kind, playable, browsable = _kind(meta)
    subtitle = info.get("artist") or None
    summary = meta.get("summary") or info.get("summary")
    return Item(ref=make_ref(provider_id, kind, id_), kind=kind, title=title,
                subtitle=None if subtitle == title else subtitle, art_url=art,
                playable=playable, browsable=browsable, provider=provider_id,
                duration_s=seconds(info.get("duration")), description=summary or None,
                show=info.get("podcast") or None,
                published=iso_date(meta.get("release_date") or info.get("release_date"))
                if kind == "track" else None,
                episode=kind == "track" and is_episode(meta.get("semantic_type")))
