import pytest

from roomencore.errors import NotSupported
from roomencore.music.service_items import ServiceInfo
from roomencore.music.service_targets import ref_for_uri, target
from roomencore.music.sonos_accounts import ServiceAccount

INFO = ServiceInfo(277, "Radio", "Anonymous")


def test_station_target_plays_as_stream():
    t = target(INFO, "station", "live:p3", "P3", None, None)
    assert t.uri == "x-sonosapi-stream:live%3ap3?sid=277&flags=8224&sn=0"
    assert t.how == "set_uri"
    assert "SA_RINCON70919_<" in t.metadata
    assert 'id="10092020live%3ap3"' in t.metadata and "audioBroadcast<" in t.metadata


def test_episode_uri_round_trips_to_ref():
    t = target(INFO, "track", "podcast:a:b", "E", "audio/mpeg", None)
    assert t.how == "enqueue" and ".mp3?sid=277" in t.uri
    assert 'id="10032020podcast%3aa%3ab"' in t.metadata and "musicTrack<" in t.metadata
    assert ref_for_uri(INFO, t.uri) == "s277:track:podcast:a:b"


def test_hls_episode_round_trips_to_ref():
    t = target(INFO, "track", "ep:1", "E", "application/vnd.apple.mpegurl", None)
    assert t.uri == "x-sonosapi-hls-static:ep%3a1?sid=277&flags=8232&sn=0"
    assert t.how == "enqueue" and "musicTrack<" in t.metadata
    assert ref_for_uri(INFO, t.uri) == "s277:track:ep:1"


@pytest.mark.parametrize(("mime", "ext"), [
    ("audio/mp4", ".mp4"), ("audio/aac", ".mp4"), ("audio/vnd.radiotime", ""), (None, "")])
def test_track_extension_follows_mime(mime, ext):
    t = target(INFO, "track", "e1", "E", mime, None)
    assert t.uri == f"x-sonos-http:e1{ext}?sid=277&flags=8224&sn=0"
    assert ref_for_uri(INFO, t.uri) == "s277:track:e1"


def test_account_supplies_sn_and_desc():
    t = target(INFO, "station", "x", "X", None, ServiceAccount(277, 3, "SA_acc"))
    assert "&sn=3" in t.uri and "SA_acc" in t.metadata


@pytest.mark.parametrize(("kind", "prefix"), [("album", "1004206c"), ("playlist", "1006206c")])
def test_container_targets_round_trip(kind, prefix):
    t = target(INFO, kind, "a:1", "A", None, None)
    assert t.uri == f"x-rincon-cpcontainer:{prefix}a%3a1?sid=277&flags=8300&sn=0"
    assert t.how == "enqueue" and f'id="{prefix}a%3a1"' in t.metadata
    assert ref_for_uri(INFO, t.uri) == f"s277:{kind}:a:1"


def test_title_is_escaped():
    assert "A &lt;&amp; B" in target(INFO, "station", "x", "A <& B", None, None).metadata


@pytest.mark.parametrize("kind", ["shelf", "artist"])
def test_unplayable_kind_is_refused(kind):
    with pytest.raises(NotSupported):
        target(INFO, kind, "x", "X", None, None)


@pytest.mark.parametrize(("uri", "ref"), [
    ("x-sonosapi-hls:p3?sid=277&flags=8224&sn=0", "s277:station:p3"),
    ("x-sonosapi-rtrecent:x?sid=277&flags=24616&sn=8", "s277:track:x"),
])
def test_uris_as_the_speaker_reports_them(uri, ref):
    assert ref_for_uri(INFO, uri) == ref


@pytest.mark.parametrize("uri", [
    "x-sonosapi-stream:x?sid=9&flags=8224&sn=0",
    "x-sonosapi-stream:x?sid=2770",
    "x-sonosapi-stream:x",
    "x-rincon-cpcontainer:0fffffffx?sid=277",
    "aac://example.com/stream?sid=277",
    "",
])
def test_foreign_uris_are_not_ours(uri):
    assert ref_for_uri(INFO, uri) is None
