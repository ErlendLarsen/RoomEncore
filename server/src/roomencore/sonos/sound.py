"""Validation shared by every backend for sleep timer and EQ values."""

from __future__ import annotations

from roomencore.errors import InvalidRequest

EQ_MIN, EQ_MAX = -10, 10
HT_MIN, HT_MAX = -15, 15  # sub level and surround levels
SLEEP_MAX_S = 86340  # 23:59:00, the longest Sonos accepts


def check_eq(bass: int | None, treble: int | None) -> None:
    for name, value in (("bass", bass), ("treble", treble)):
        if value is not None and not EQ_MIN <= value <= EQ_MAX:
            raise InvalidRequest(f"{name} must be between {EQ_MIN} and {EQ_MAX}")


def check_ht(sub_gain: int | None, surround_tv: int | None, surround_music: int | None) -> None:
    for name, value in (("sub_gain", sub_gain), ("surround_tv", surround_tv),
                        ("surround_music", surround_music)):
        if value is not None and not HT_MIN <= value <= HT_MAX:
            raise InvalidRequest(f"{name} must be between {HT_MIN} and {HT_MAX}")


def check_ht_present(name: str, has_sub: bool, has_surrounds: bool, sub_gain: int | None,
                     surround_tv: int | None, surround_music: int | None) -> None:
    """Refuse a level the speaker doesn't have: sub without a sub, surround without surrounds."""
    if sub_gain is not None and not has_sub:
        raise InvalidRequest(f"{name} has no sub")
    if (surround_tv is not None or surround_music is not None) and not has_surrounds:
        raise InvalidRequest(f"{name} has no surround speakers")


def check_sleep(seconds: int | None) -> int | None:
    """Return the seconds to set, or None to clear (None and 0 both clear)."""
    if seconds is None or seconds == 0:
        return None
    if not 0 < seconds <= SLEEP_MAX_S:
        raise InvalidRequest(f"sleep timer must be between 0 and {SLEEP_MAX_S} seconds")
    return seconds
