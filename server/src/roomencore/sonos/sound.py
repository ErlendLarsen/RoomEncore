"""Validation shared by every backend for sleep timer and EQ values."""

from __future__ import annotations

from roomencore.errors import InvalidRequest

EQ_MIN, EQ_MAX = -10, 10
SLEEP_MAX_S = 86340  # 23:59:00, the longest Sonos accepts


def check_eq(bass: int | None, treble: int | None) -> None:
    for name, value in (("bass", bass), ("treble", treble)):
        if value is not None and not EQ_MIN <= value <= EQ_MAX:
            raise InvalidRequest(f"{name} must be between {EQ_MIN} and {EQ_MAX}")


def check_sleep(seconds: int | None) -> int | None:
    """Return the seconds to set, or None to clear (None and 0 both clear)."""
    if seconds is None or seconds == 0:
        return None
    if not 0 < seconds <= SLEEP_MAX_S:
        raise InvalidRequest(f"sleep timer must be between 0 and {SLEEP_MAX_S} seconds")
    return seconds
