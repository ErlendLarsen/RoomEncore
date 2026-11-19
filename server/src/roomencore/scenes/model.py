"""Scene types."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from roomencore.model import MediaItem, Repeat


@dataclass(frozen=True)
class SceneRoom:
    room_id: str
    volume: int


@dataclass(frozen=True)
class SceneDraft:
    """A scene without an id; what clients send."""

    name: str
    rooms: tuple[SceneRoom, ...]
    coordinator_room_id: str
    source: MediaItem | None = None
    shuffle: bool = False
    repeat: Repeat = "off"

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> SceneDraft:
        src = data.get("source")
        return cls(
            name=data["name"],
            rooms=tuple(SceneRoom(r["room_id"], r["volume"]) for r in data["rooms"]),
            coordinator_room_id=data["coordinator_room_id"],
            source=MediaItem(**src) if src else None,
            shuffle=data.get("shuffle", False),
            repeat=data.get("repeat", "off"),
        )


@dataclass(frozen=True)
class Scene:
    id: str
    name: str
    rooms: tuple[SceneRoom, ...]
    coordinator_room_id: str
    source: MediaItem | None
    shuffle: bool
    repeat: Repeat
