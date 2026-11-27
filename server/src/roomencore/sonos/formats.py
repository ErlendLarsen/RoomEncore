"""Read a group's audio format from its coordinator. Blocking; call off the event loop."""
from __future__ import annotations

import logging
from typing import Any

from roomencore.audio_format import AudioFormat, for_track, for_tv, is_tv_uri

log = logging.getLogger(__name__)


def read_audio_format(coord: Any, info: dict[str, Any]) -> AudioFormat | None:
    """On the TV input ask the soundbar; otherwise use the track info already read.
    A failed read is unknown (None), never an unavailable speaker."""
    uri = info.get("uri")
    if not is_tv_uri(uri):
        return for_track(uri, info.get("metadata"))
    try:
        return for_tv(coord.soundbar_audio_input_format)
    except Exception as exc:  # noqa: BLE001 - an optional badge must not break the group read
        log.debug("TV input format read failed for %s: %s", getattr(coord, "uid", "?"), exc)
        return None
