"""Provider-neutral music model: refs, items, pages and play targets."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from enum import StrEnum
from typing import Any, Literal, get_args

from roomencore.errors import InvalidRequest

Kind = Literal["track", "album", "artist", "playlist", "station", "shelf"]
KINDS: frozenset[str] = frozenset(get_args(Kind))
ProviderStatus = Literal["connected", "needs_reconnect", "not_connected"]


class Capability(StrEnum):
    SEARCH = "search"
    LIBRARY = "library"
    PLAYLIST_EDIT = "playlist_edit"
    SAVE = "save"
    STATIONS = "stations"
    RECOMMENDATIONS = "recommendations"
    RECENT = "recent"
    LINKS = "links"


@dataclass(frozen=True)
class Item:
    ref: str
    kind: Kind
    title: str
    subtitle: str | None = None
    art_url: str | None = None
    duration_s: int | None = None
    playable: bool = True
    browsable: bool = False
    editable: bool = False
    provider: str = ""
    entry_id: str | None = None
    track_ref: str | None = None  # the Spotify song behind a Sonos favourite or entry
    album_ref: str | None = None  # the Spotify album behind a Sonos favourite
    description: str | None = None  # a podcast episode's summary
    published: str | None = None  # a podcast episode's release date, ISO
    episode: bool = False  # a podcast episode; not sent to clients
    show: str | None = None  # the episode's show, for the player; not sent to clients

    def to_json(self) -> dict[str, Any]:
        data = asdict(self)
        del data["episode"], data["show"]
        for key in ("entry_id", "track_ref", "album_ref", "description"):
            if data[key] is None:
                del data[key]
        return data


@dataclass(frozen=True)
class Page:
    items: list[Item]
    next: str | None = None


@dataclass(frozen=True)
class Shelf:
    title: str
    provider: str
    items: list[Item] = field(default_factory=list)
    section: str = "suggestions"  # the Home section kind it belongs to


@dataclass(frozen=True)
class PlayTarget:
    uri: str
    metadata: str
    how: Literal["enqueue", "set_uri"] = "enqueue"


@dataclass(frozen=True)
class DirectPlay:
    """An item as the service's own stream address: short-lived and personal (never log it)."""
    uri: str
    metadata: str
    item: Item


def make_ref(provider: str, kind: Kind, id_: str) -> str:
    return f"{provider}:{kind}:{id_}"


def parse_ref(ref: str) -> tuple[str, str, str]:
    """Split ``provider:kind:id``; the id may itself contain colons."""
    parts = ref.split(":", 2)
    if len(parts) != 3 or not parts[0] or parts[1] not in KINDS or not parts[2]:
        raise InvalidRequest(f"bad ref: {ref!r}")
    return parts[0], parts[1], parts[2]
