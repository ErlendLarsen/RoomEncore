"""Scene types."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from roomencore.model import MediaItem, Repeat


@dataclass(frozen=True)
class SceneSpeaker:
    speaker_id: str
    volume: int
    bass: int | None = None
    treble: int | None = None
    loudness: bool | None = None


@dataclass(frozen=True)
class SceneDraft:
    """A scene without an id; what clients send."""

    name: str
    speakers: tuple[SceneSpeaker, ...]
    coordinator_speaker_id: str
    source: MediaItem | None = None
    shuffle: bool = False
    repeat: Repeat = "off"
    crossfade: bool | None = None
    sleep_timer_min: int | None = None

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> SceneDraft:
        src = data.get("source")
        return cls(
            name=data["name"],
            speakers=tuple(SceneSpeaker(
                    r["speaker_id"], r["volume"], r.get("bass"), r.get("treble"), r.get("loudness")
                )
                for r in data["speakers"]
            ),
            coordinator_speaker_id=data["coordinator_speaker_id"],
            source=MediaItem(**src) if src else None,
            shuffle=data.get("shuffle", False),
            repeat=data.get("repeat", "off"),
            crossfade=data.get("crossfade"),
            sleep_timer_min=data.get("sleep_timer_min"),
        )


@dataclass(frozen=True)
class Scene:
    id: str
    name: str
    speakers: tuple[SceneSpeaker, ...]
    coordinator_speaker_id: str
    source: MediaItem | None
    shuffle: bool
    repeat: Repeat
    crossfade: bool | None = None
    sleep_timer_min: int | None = None
