"""Pure conversions between SoCo values and the RoomEncore model."""

from __future__ import annotations

from roomencore.model import Playback, Repeat, Track

_PLAYBACK: dict[str, Playback] = {"PLAYING": "playing", "PAUSED_PLAYBACK": "paused",
                                  "STOPPED": "stopped", "TRANSITIONING": "transitioning"}
_PLAY_MODES: dict[str, tuple[bool, Repeat]] = {
    "NORMAL": (False, "off"), "REPEAT_ALL": (False, "all"), "SHUFFLE": (True, "all"),
    "SHUFFLE_NOREPEAT": (True, "off"), "REPEAT_ONE": (False, "one"),
    "SHUFFLE_REPEAT_ONE": (True, "one"),
}
_MODE_FOR = {v: k for k, v in _PLAY_MODES.items()}


def map_playback(transport_state: str) -> Playback:
    return _PLAYBACK.get(transport_state, "stopped")


def map_play_mode(mode: str) -> tuple[bool, Repeat]:
    return _PLAY_MODES.get(mode, (False, "off"))


def play_mode_for(shuffle: bool, repeat: Repeat) -> str:
    return _MODE_FOR[(shuffle, repeat)]


def parse_hms(value: str | None) -> int | None:
    parts = (value or "").split(":")
    if len(parts) != 3 or not all(p.isdigit() for p in parts):
        return None
    h, m, s = (int(p) for p in parts)
    return h * 3600 + m * 60 + s


def art_url(path: str | None, speaker_ip: str) -> str | None:
    if not path:
        return None
    return path if path.startswith("http") else f"http://{speaker_ip}:1400{path}"


def map_track(info: dict, speaker_ip: str) -> Track | None:
    if not info.get("title") and not info.get("uri"):
        return None
    return Track(title=info.get("title") or "", artist=info.get("artist") or None,
                 album=info.get("album") or None,
                 art_url=art_url(info.get("album_art"), speaker_ip),
                 duration_s=parse_hms(info.get("duration")), uri=info.get("uri") or None,
                 service=None)


def reorder_insert_before(from_position: int, to_position: int) -> int:
    """SoCo reorder_queue's insert_before (evaluated before the move) for a final position."""
    return to_position + 1 if to_position > from_position else to_position
