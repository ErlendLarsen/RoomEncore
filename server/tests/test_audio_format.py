import pytest

from roomencore.audio_format import AudioFormat, for_track, for_tv, is_tv_uri


def didl(mime: str = "audio/flac", **attrs: str) -> str:
    extra = "".join(f' {k}="{v}"' for k, v in attrs.items())
    return ('<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/">'
            f'<item id="-1" parentID="-1"><dc:title>T</dc:title>'
            f'<res protocolInfo="sonos.com-http:*:{mime}:*"{extra}>x</res></item></DIDL-Lite>')


@pytest.mark.parametrize(("raw", "badges"), [
    ("Dolby Atmos", ["Dolby Atmos"]),
    ("Dolby Atmos (DD+)", ["Dolby Atmos"]),
    ("Dolby Atmos (TrueHD)", ["Dolby Atmos"]),
    ("Dolby 5.1", ["Dolby Digital"]),
    ("Dolby 2.0", ["Dolby Digital"]),
    ("Dolby Digital Plus 5.1", ["Dolby Digital"]),
    ("Multichannel PCM 5.1", ["Multichannel PCM"]),
    ("Dolby Multichannel PCM 5.1", ["Multichannel PCM"]),
    ("PCM 2.0", ["Stereo PCM"]),
    ("Stereo", ["Stereo PCM"]),
    ("Dolby TrueHD 5.1", []),
    ("DTS 5.1", []),
    ("PCM 2.0 no audio", []),
    ("No input", []),
    ("No input connected", []),
    ("Something new", []),
])
def test_tv_input_mapping(raw, badges):
    fmt = for_tv(raw)
    assert fmt == AudioFormat(badges=tuple(badges), source="tv", input_format=raw)


@pytest.mark.parametrize("raw", [None, ""])
def test_tv_without_a_reading_is_unknown(raw):
    assert for_tv(raw) is None


CD = {"bitsPerSample": "16", "sampleFrequency": "44100"}


@pytest.mark.parametrize(("uri", "meta", "badges", "codec", "depth", "rate"), [
    ("x-sonos-http:a.flac?sid=1", None, ["Lossless"], "flac", None, None),
    ("x-file-cifs://nas/Music/a.FLAC", None, ["Lossless"], "flac", None, None),
    ("x-file-cifs://nas/a.wav", None, ["Lossless"], "wav", None, None),
    ("x-file-cifs://nas/a.aif", None, ["Lossless"], "aiff", None, None),
    ("x-file-cifs://nas/a.aiff", None, ["Lossless"], "aiff", None, None),
    ("x", didl("audio/flac", **CD), ["Lossless"], "flac", 16, 44100),
    ("x", didl("audio/flac", bitsPerSample="16", sampleFrequency="48000"),
     ["Lossless"], "flac", 16, 48000),
    ("x", didl("audio/flac", bitsPerSample="24", sampleFrequency="44100"),
     ["Hi-Res"], "flac", 24, 44100),
    ("x", didl("audio/x-flac", sampleFrequency="96000"), ["Hi-Res"], "flac", None, 96000),
    ("x", didl("audio/x-wav", bitsPerSample="24"), ["Hi-Res"], "wav", 24, None),
    ("x", didl("audio/x-alac"), ["Lossless"], "alac", None, None),
    ("x", didl("audio/aiff"), ["Lossless"], "aiff", None, None),
    ("x", didl("audio/mpeg"), [], "mp3", None, None),
    ("x.mp3", None, [], "mp3", None, None),
    ("x", didl("audio/aac"), [], "aac", None, None),
    ("x.ogg", None, [], "ogg", None, None),
    # mime wins over the extension
    ("x-sonos-http:a.flac", didl("audio/mpeg"), [], "mp3", None, None),
    # ambiguous mp4 falls back to the extension
    ("x-sonos-http:a.flac", didl("audio/mp4"), ["Lossless"], "flac", None, None),
    # a lossy codec with a high rate is still no badge
    ("x", didl("audio/mpeg", sampleFrequency="96000"), [], "mp3", None, 96000),
    # unknown codec but a known depth: reported, no badge
    ("x", didl("audio/mp4", bitsPerSample="24"), [], None, 24, None),
])
def test_track_mapping(uri, meta, badges, codec, depth, rate):
    want = AudioFormat(badges=tuple(badges), source="track", codec=codec,
                       bit_depth=depth, sample_rate=rate)
    assert for_track(uri, meta) == want


@pytest.mark.parametrize(("uri", "meta"), [
    (None, None), ("", ""),
    ("x-sonos-spotify:spotify%3atrack%3a1?sid=12", None),
    ("x-sonos-http:song%3a1.mp4?sid=204", didl("audio/mp4")),
    ("x-sonos-http:a.m4a", None),
    ("x", "<not xml"),
    ("x", "NOT_IMPLEMENTED"),
    ("x", didl("audio/flac", bitsPerSample="abc").replace("audio/flac", "")),
    ("x-rincon-mp3radio://host/stream", None),
    ("x-sonos-http:a.flac.json", None),
])
def test_track_unknown(uri, meta):
    assert for_track(uri, meta) is None


def test_bad_numbers_are_ignored():
    fmt = for_track("x", didl("audio/flac", bitsPerSample="-1", sampleFrequency="abc"))
    assert fmt == AudioFormat(badges=("Lossless",), source="track", codec="flac")


def test_is_tv_uri():
    assert is_tv_uri("x-sonos-htastream:RINCON_A01400:spdif")
    assert not is_tv_uri("x-rincon-stream:RINCON_A")
    assert not is_tv_uri(None)


def test_group_serialises_audio_format():
    from roomencore.model import Group, to_jsonable
    g = Group(id="g", coordinator_id="r", member_ids=("r",), name="R", playback="playing",
              volume=1, muted=False, track=None, position_s=None, position_at=None,
              queue_position=None, queue_version=0, shuffle=False, repeat="off",
              audio_format=for_tv("Dolby Atmos"))
    assert to_jsonable(g)["audio_format"] == {
        "badges": ["Dolby Atmos"], "source": "tv", "codec": None,
        "bit_depth": None, "sample_rate": None, "input_format": "Dolby Atmos"}
    assert to_jsonable(Group(**{**g.__dict__, "audio_format": None}))["audio_format"] is None
