"""Apple Music play targets for Sonos (spike 2026-11-19 URI table)."""
import pytest

from roomencore.errors import NotSupported
from roomencore.music.model import PlayTarget
from roomencore.music.providers.apple.sonos import APPLE_SID, apple_ref_for_uri, apple_target
from roomencore.music.sonos_accounts import ServiceAccount

DESC = "SA_RINCON52231_X_#Svc52231-0-Token"
ACC = ServiceAccount(204, 3, DESC)
Q = "?sid=204&flags=8300&sn=3"


def _check(t, uri, item_id, cls, how="enqueue"):
    assert t.uri == uri and t.how == how
    assert f'<item id="{item_id}" parentID="-1" restricted="true">' in t.metadata
    assert f"<upnp:class>{cls}</upnp:class>" in t.metadata
    assert f">{DESC}</desc>" in t.metadata


def test_sid():
    assert APPLE_SID == 204


def test_song():
    t = apple_target("track", "123", "Song", ACC, "us")
    _check(t, "x-sonos-http:song%3A123.mp4?sid=204&flags=8232&sn=3", "10032020song%3A123",
           "object.item.audioItem.musicTrack")


def test_album():
    t = apple_target("album", "55", "Album", ACC, "us")
    _check(t, "x-rincon-cpcontainer:1004206calbum%3A55" + Q, "1004206calbum%3A55",
           "object.container.album.musicAlbum")


def test_library_album():
    t = apple_target("album", "l.AbC", "Album", ACC, "us")
    _check(t, "x-rincon-cpcontainer:1004206clibraryalbum%3Al.AbC" + Q,
           "1004206clibraryalbum%3Al.AbC", "object.container.album.musicAlbum")


def test_library_playlist():
    t = apple_target("playlist", "p.XyZ", "Mine", ACC, "us")
    _check(t, "x-rincon-cpcontainer:1006206clibraryplaylist%3Ap.XyZ" + Q,
           "1006206clibraryplaylist%3Ap.XyZ", "object.container.playlistContainer")


def test_catalogue_playlist():
    t = apple_target("playlist", "pl.abc", "Hits", ACC, "us")
    _check(t, "x-rincon-cpcontainer:1006206cplaylist%3Apl.abc" + Q,
           "1006206cplaylist%3Apl.abc", "object.container.playlistContainer")


def test_station_is_set_uri():
    t = apple_target("station", "ra.9", "Radio", ACC, "us")
    _check(t, "x-sonosapi-radio:radio%3Ara.9" + Q, "100c706cradio%3Ara.9",
           "object.item.audioItem.audioBroadcast", how="set_uri")


def test_title_is_escaped():
    t = apple_target("track", "1", "A & B <x>", ACC, "us")
    assert "<dc:title>A &amp; B &lt;x&gt;</dc:title>" in t.metadata


def test_no_account_gives_share_link():
    assert apple_target("track", "123", "S", None, "gb") == PlayTarget(
        uri="https://music.apple.com/gb/song/_/123", metadata=None)
    assert apple_target("playlist", "pl.abc", "P", None, "us").uri == \
        "https://music.apple.com/us/playlist/_/pl.abc"


def test_no_account_station_is_not_supported():
    with pytest.raises(NotSupported):
        apple_target("station", "ra.9", "R", None, "us")


@pytest.mark.parametrize("kind,id_", [("playlist", "p.XyZ"), ("station", "ra.9"),
                                      ("track", "123"), ("album", "55")])
def test_ref_round_trip(kind, id_):
    assert apple_ref_for_uri(apple_target(kind, id_, "t", ACC, "us").uri) == \
        f"apple:{kind}:{id_}"


def test_library_song_uri_maps_to_track_ref():
    assert apple_ref_for_uri("x-sonos-http:librarytrack%3Ai.Q1.mp4?sid=204&flags=8232&sn=3") \
        == "apple:track:i.Q1"


def test_hls_song_uri_maps_to_track_ref():
    # What a speaker reports while playing a catalogue song (seen live, no .mp4 suffix).
    assert apple_ref_for_uri("x-sonosapi-hls-static:song%3a1097861836?sid=204&flags=8232&sn=3") \
        == "apple:track:1097861836"


def test_other_uris_are_none():
    assert apple_ref_for_uri("x-sonos-http:song%3A1.mp4?sid=9&sn=1") is None
    assert apple_ref_for_uri("x-file-cifs://x") is None


def test_a_song_inside_an_apple_station_is_recognised():
    uri = "x-sonosprog-http:song%3a1749926250.mp4?sid=204&flags=8232&sn=3"
    assert apple_ref_for_uri(uri) == "apple:track:1749926250"
