"""Sub and surround levels of a SoCo speaker. Blocking; call off the event loop.

Not yet checked on real speakers (8a.2b follow-up): presence relies on SoCo's home theatre
channel map.
"""
from typing import Any

# sub_gain, surround_tv, surround_music; None: the speaker doesn't have it
HT = tuple[int | None, int | None, int | None]
NO_HT: HT = (None, None, None)
SOCO_NAMES = {"sub_gain": "sub_gain", "surround_tv": "surround_volume_tv",
              "surround_music": "surround_volume_music"}


def has_surrounds(spk: Any) -> bool:
    """A soundbar whose home theatre set lists rear satellites (LR/RR)."""
    if not getattr(spk, "is_soundbar", False) or not getattr(spk, "has_satellites", False):
        return False
    chan_map = getattr(spk, "_ht_sat_chan_map", None) or ""
    return ":LR" in chan_map or ":RR" in chan_map


def read_ht(spk: Any) -> HT:
    sub = getattr(spk, "sub_gain", None) if getattr(spk, "has_subwoofer", False) else None
    if not has_surrounds(spk):
        return (None if sub is None else int(sub), None, None)
    tv, music = spk.surround_volume_tv, spk.surround_volume_music
    return (None if sub is None else int(sub), None if tv is None else int(tv),
            None if music is None else int(music))
