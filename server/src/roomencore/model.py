"""Household model: speakers, groups, tracks and queue items. Immutable snapshots."""

from __future__ import annotations

from dataclasses import asdict, dataclass, is_dataclass
from typing import Any, Literal

from .audio_format import AudioFormat

Playback = Literal["playing", "paused", "stopped", "transitioning"]
Repeat = Literal["off", "all", "one"]
MediaKind = Literal["track", "album", "playlist", "favorite", "station"]


@dataclass(frozen=True)
class Track:
    title: str
    artist: str | None
    album: str | None
    art_url: str | None
    duration_s: int | None
    uri: str | None
    service: str | None
    kind: Literal["radio", "podcast"] | None = None  # None: music
    source: str | None = None  # the station or show name
    published: str | None = None  # a podcast episode's release date, ISO


@dataclass(frozen=True)
class MediaItem:
    """Something a music provider can show and queue."""

    id: str
    title: str
    subtitle: str | None
    art_url: str | None
    kind: MediaKind
    service: str
    uri: str
    metadata: str | None
    queueable: bool = True


@dataclass(frozen=True)
class Speaker:
    id: str  # Sonos player uid (RINCON_...)
    name: str
    model: str
    ip: str
    available: bool
    volume: int
    muted: bool
    group_id: str
    bass: int = 0
    treble: int = 0
    loudness: bool = True
    eq_supported: bool = True
    # Home theatre levels, -15..15; None when the speaker has no sub / no surround speakers.
    sub_gain: int | None = None
    surround_tv: int | None = None
    surround_music: int | None = None


@dataclass(frozen=True)
class Group:
    id: str  # == coordinator_id
    coordinator_id: str
    member_ids: tuple[str, ...]
    name: str
    playback: Playback
    volume: int
    muted: bool
    track: Track | None
    position_s: int | None
    position_at: float | None
    queue_position: int | None
    queue_version: int
    shuffle: bool
    repeat: Repeat
    crossfade: bool = False
    sleep_timer_s: int | None = None
    sleep_timer_at: float | None = None  # epoch seconds, like position_at
    audio_format: AudioFormat | None = None  # format badges; None when nothing is known
    # Where Resume goes while a station or episode plays outside the queue.
    resume_position: int | None = None


@dataclass(frozen=True)
class HouseholdState:
    version: int
    speakers: dict[str, Speaker]
    groups: dict[str, Group]


@dataclass(frozen=True)
class QueueItem:
    position: int
    track: Track


def group_name(coordinator_name: str, member_count: int) -> str:
    others = member_count - 1
    return coordinator_name if others <= 0 else f"{coordinator_name} + {others}"


def to_jsonable(obj: Any) -> Any:
    if is_dataclass(obj) and not isinstance(obj, type):
        return to_jsonable(asdict(obj))
    if isinstance(obj, dict):
        return {k: to_jsonable(v) for k, v in obj.items()}
    if isinstance(obj, list | tuple):
        return [to_jsonable(v) for v in obj]
    return obj
