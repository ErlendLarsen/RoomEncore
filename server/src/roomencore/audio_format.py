"""What a group is playing, as format badges: from the TV input or the track's metadata.

Unknown means no badge; nothing here guesses (decision 124).
"""
from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass
from typing import Literal

TV_URI_PREFIX = "x-sonos-htastream:"
LOSSLESS = frozenset({"flac", "alac", "wav", "aiff"})

# First match wins; an empty tuple means "known, but no badge for it".
_TV_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("no input", ()), ("no audio", ()),
    ("atmos", ("Dolby Atmos",)),
    ("multichannel pcm", ("Multichannel PCM",)),
    ("truehd", ()), ("dts", ()),
    ("dolby", ("Dolby Digital",)),
    ("pcm 2.0", ("Stereo PCM",)), ("stereo", ("Stereo PCM",)),
)
_MIME_CODECS = {
    "audio/flac": "flac", "audio/x-flac": "flac",
    "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav",
    "audio/aiff": "aiff", "audio/x-aiff": "aiff",
    "audio/alac": "alac", "audio/x-alac": "alac",
    "audio/mpeg": "mp3", "audio/mp3": "mp3",
    "audio/aac": "aac", "audio/x-aac": "aac",
    "audio/ogg": "ogg", "application/ogg": "ogg",
}
_EXT_CODECS = {
    "flac": "flac", "wav": "wav", "aif": "aiff", "aiff": "aiff", "mp3": "mp3", "ogg": "ogg",
}


@dataclass(frozen=True)
class AudioFormat:
    badges: tuple[str, ...]
    source: Literal["tv", "track"]
    codec: str | None = None
    bit_depth: int | None = None
    sample_rate: int | None = None
    input_format: str | None = None


def is_tv_uri(uri: str | None) -> bool:
    return bool(uri) and uri.startswith(TV_URI_PREFIX)


def for_tv(raw: str | None) -> AudioFormat | None:
    """The soundbar's input format (e.g. "Dolby Atmos (DD+)"); None when it could not be read."""
    if not raw:
        return None
    low = raw.lower()
    badges = next((b for key, b in _TV_RULES if key in low), ())
    return AudioFormat(badges=badges, source="tv", input_format=raw)


def for_track(uri: str | None, didl: str | None) -> AudioFormat | None:
    """From the DIDL `res` (mime type, bitsPerSample, sampleFrequency), else the URI's extension."""
    mime, depth, rate = _read_res(didl)
    codec = _MIME_CODECS.get(mime or "") or _codec_from_ext(uri)
    if codec is None and depth is None and rate is None:
        return None
    badges: tuple[str, ...] = ()
    if codec in LOSSLESS:
        hi = (depth or 0) > 16 or (rate or 0) > 48000
        badges = ("Hi-Res",) if hi else ("Lossless",)
    return AudioFormat(badges=badges, source="track", codec=codec,
                       bit_depth=depth, sample_rate=rate)


def _read_res(didl: str | None) -> tuple[str | None, int | None, int | None]:
    if not didl:
        return None, None, None
    try:
        root = ET.fromstring(didl)
    except ET.ParseError:
        return None, None, None
    res = next((e for e in root.iter() if e.tag == "res" or e.tag.endswith("}res")), None)
    if res is None:
        return None, None, None
    parts = res.get("protocolInfo", "").split(":")
    mime = parts[2].strip().lower() if len(parts) > 2 else None
    return mime, _positive(res.get("bitsPerSample")), _positive(res.get("sampleFrequency"))


def _positive(value: str | None) -> int | None:
    try:
        n = int(value) if value is not None else 0
    except ValueError:
        return None
    return n if n > 0 else None


def _codec_from_ext(uri: str | None) -> str | None:
    if not uri:
        return None
    name = uri.split("?", 1)[0].rsplit("/", 1)[-1]
    if "." not in name:
        return None
    return _EXT_CODECS.get(name.rsplit(".", 1)[-1].lower())
