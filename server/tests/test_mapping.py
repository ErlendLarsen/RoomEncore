import pytest

from roomencore.sonos.mapping import (
    map_play_mode,
    map_playback,
    map_track,
    parse_hms,
    play_mode_for,
    reorder_insert_before,
)

SOCO_MODES = ["NORMAL", "REPEAT_ALL", "SHUFFLE", "SHUFFLE_NOREPEAT", "REPEAT_ONE",
              "SHUFFLE_REPEAT_ONE"]


def test_map_playback_known_and_unknown():
    assert map_playback("PLAYING") == "playing"
    assert map_playback("PAUSED_PLAYBACK") == "paused"
    assert map_playback("STOPPED") == "stopped"
    assert map_playback("TRANSITIONING") == "transitioning"
    assert map_playback("WHATEVER") == "stopped"


@pytest.mark.parametrize("mode", SOCO_MODES)
def test_play_mode_round_trip(mode):
    shuffle, repeat = map_play_mode(mode)
    assert play_mode_for(shuffle, repeat) == mode


def test_map_track_absolute_art_url():
    info = {"title": "Dreams", "artist": "Fleetwood Mac", "album": "Rumours",
            "album_art": "/getaa?s=1&u=x", "duration": "0:04:17", "uri": "x-sonos-spotify:1"}
    track = map_track(info, "10.0.0.5")
    assert track.art_url == "http://10.0.0.5:1400/getaa?s=1&u=x"
    assert track.duration_s == 257
    assert track.title == "Dreams"


def test_map_track_keeps_absolute_art_url():
    info = {"title": "x", "album_art": "https://img/1.jpg", "uri": "u"}
    assert map_track(info, "10.0.0.5").art_url == "https://img/1.jpg"


def test_map_track_empty_returns_none():
    assert map_track({"title": "", "uri": "", "album_art": ""}, "10.0.0.5") is None


def test_parse_hms():
    assert parse_hms("0:03:25") == 205
    assert parse_hms("") is None
    assert parse_hms("NOT_IMPLEMENTED") is None


def test_reorder_insert_before():
    assert reorder_insert_before(0, 2) == 3  # move down: insert before old index 3
    assert reorder_insert_before(2, 0) == 0  # move up
