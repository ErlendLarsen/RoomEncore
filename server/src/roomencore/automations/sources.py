"""Source kind of a playing URI: tv, line-in, radio or a music service."""
from __future__ import annotations

from typing import Literal

Kind = Literal["tv", "line_in", "radio", "service"]

_RADIO = ("x-sonosapi-stream", "x-rincon-mp3radio", "aac:", "hls-radio", "x-sonosapi-radio")


def kind_of(uri: str | None) -> Kind | None:
    if not uri:
        return None
    if uri.startswith("x-sonos-htastream"):
        return "tv"
    if uri.startswith("x-rincon-stream"):
        return "line_in"
    if uri.startswith(_RADIO):
        return "radio"
    return "service"
