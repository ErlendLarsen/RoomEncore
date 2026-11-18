"""Stream (radio) URIs: playable only as the current item, never queued."""

from __future__ import annotations

STREAM_PREFIXES = (
    "x-sonosapi-stream:",
    "x-sonosapi-radio:",
    "x-rincon-mp3radio:",
    "aac:",
    "x-sonosapi-hls:",
)


def is_stream(uri: str) -> bool:
    return uri.startswith(STREAM_PREFIXES)
