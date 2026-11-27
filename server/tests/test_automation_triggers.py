from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from roomencore.automations import diff
from roomencore.automations.registry import Registry
from roomencore.automations.triggers import playback, playlist, register, source, sun, time, track
from roomencore.automations.triggers import volume as volume_t
from roomencore.model import Group, HouseholdState, Speaker, Track
from roomencore.settings.store import Location
from roomencore.state import SourceStarted

OSLO = Location(lat=59.91, lon=10.75, tz="Europe/Oslo", source="manual")
TZ = ZoneInfo("Europe/Oslo")


def speaker(uid, volume=20, group_id=None):
    return Speaker(id=uid, name=uid, model="One", ip="10.0.0.5", available=True,
                volume=volume, muted=False, group_id=group_id or uid)


def group(uid, playing=False, uri=None, title="Song", artist="Artist", album="Album",
          members=None):
    tr = Track(title, artist, album, None, 200, uri, None) if uri else None
    return Group(id=uid, coordinator_id=uid, member_ids=tuple(members or (uid,)), name=uid,
                 playback="playing" if playing else "stopped", volume=20, muted=False,
                 track=tr, position_s=None, position_at=None, queue_position=None,
                 queue_version=0, shuffle=False, repeat="off")


def state(*groups, speakers=None):
    speakers = speakers or [speaker(m, group_id=g.id) for g in groups for m in g.member_ids]
    return HouseholdState(1, {r.id: r for r in speakers}, {g.id: g for g in groups})


def test_register_adds_every_spec_trigger():
    reg = Registry()
    register(reg)
    assert set(reg.triggers) == {"time", "sun", "playback", "volume_above", "source", "track",
                                 "playlist", "manual"}
    assert reg.triggers["sun"].needs_location is True
    assert reg.triggers["time"].needs_location is False


def test_diff_group_of_and_playing():
    s = state(group("A", playing=True, members=("A", "B")))
    assert diff.group_of(s, "B").id == "A"
    assert diff.group_of(s, "missing") is None
    assert diff.is_playing(diff.group_of(s, "A")) is True
    assert diff.is_playing(None) is False


def test_time_fires_on_matching_weekday_and_minute():
    cfg = {"type": "time", "at": "07:00", "weekdays": [0]}
    monday = datetime(2026, 11, 23, 7, 0, 30, tzinfo=TZ)
    assert time.on_minute(cfg, monday, None) is True
    assert time.on_minute(cfg, monday + timedelta(days=1), None) is False
    assert time.on_minute(cfg, monday + timedelta(minutes=1), None) is False
    assert time.on_minute({"type": "time", "at": "07:00", "weekdays": []},
                          monday + timedelta(days=1), None) is True


def test_sun_fires_at_offset_and_never_without_location():
    cfg = {"type": "sun", "event": "sunset", "offset_min": -30}
    sunset = sun.sun_time(OSLO, date(2026, 11, 23), "sunset")
    assert sunset.tzinfo is not None and 14 <= sunset.hour <= 16
    at = (sunset - timedelta(minutes=30)).replace(second=0, microsecond=0)
    assert sun.on_minute(cfg, at, OSLO) is True
    assert sun.on_minute(cfg, at + timedelta(minutes=1), OSLO) is False
    assert sun.on_minute(cfg, at, None) is False


def test_sun_polar_day_returns_none():
    tromso_arctic = Location(lat=78.2, lon=15.6, tz="Arctic/Longyearbyen", source="manual")
    assert sun.sun_time(tromso_arctic, date(2026, 6, 21), "sunset") is None


def test_playback_edges():
    cfg = {"type": "playback", "speaker": "B", "state": "started"}
    stopped = state(group("A", members=("A", "B")))
    playing = state(group("A", playing=True, members=("A", "B")))
    assert playback.edge(cfg, stopped, playing) == "start"
    assert playback.edge(cfg, playing, stopped) == "stop"
    assert playback.edge(cfg, playing, playing) is None
    assert playback.on_state(cfg, stopped, playing) is True
    assert playback.on_state({**cfg, "state": "stopped"}, stopped, playing) is False
    assert playback.on_state({**cfg, "for_min": 2}, stopped, playing) is False


def test_volume_above_fires_only_on_crossing():
    cfg = {"type": "volume_above", "speaker": "A", "level": 40}

    def at(v):
        return state(group("A"), speakers=[speaker("A", volume=v)])

    assert volume_t.on_state(cfg, at(40), at(41)) is True
    assert volume_t.on_state(cfg, at(41), at(45)) is False
    assert volume_t.on_state(cfg, at(45), at(30)) is False


def test_source_fires_on_kind_change_to_configured_kind():
    cfg = {"type": "source", "speaker": "A", "kind": "tv"}
    svc = state(group("A", playing=True, uri="x-sonos-spotify:track"))
    tv = state(group("A", playing=True, uri="x-sonos-htastream:RINCON_A:spdif"))
    line = state(group("A", playing=True, uri="x-rincon-stream:RINCON_A"))
    assert source.on_state(cfg, svc, tv) is True
    assert source.on_state(cfg, tv, tv) is False
    assert source.on_state(cfg, tv, line) is False
    assert source.on_state({**cfg, "kind": "line_in"}, tv, line) is True


def test_track_matches_case_insensitive_once_per_change():
    cfg = {"type": "track", "field": "artist", "match": "abba"}
    a = state(group("A", playing=True, uri="u1", artist="Other"))
    b = state(group("A", playing=True, uri="u2", artist="ABBA"))
    assert track.on_state(cfg, a, b) is True
    assert track.on_state(cfg, b, b) is False
    assert track.on_state({**cfg, "speaker": "A"}, a, b) is True
    assert track.on_state({**cfg, "speaker": "Z"}, a, b) is False
    assert track.on_state({**cfg, "field": "title"}, a, b) is False


def test_playlist_fires_on_source_started_and_track_lookup():
    cfg = {"type": "playlist", "playlist_id": "pl1", "playlist_title": "Mix"}
    cur = state(group("A", playing=True, members=("A", "B")))
    assert playlist.on_event(cfg, SourceStarted("A", "pl1", "x"), cur) is True
    assert playlist.on_event(cfg, SourceStarted("A", "other", "x"), cur) is False
    assert playlist.on_event({**cfg, "speaker": "B"}, SourceStarted("A", "pl1", "x"), cur) is True
    assert playlist.on_event({**cfg, "speaker": "C"}, SourceStarted("A", "pl1", "x"), cur) is False
    assert playlist.matches_track(cfg, "u2", {"u1", "u2"}) is True
    assert playlist.matches_track(cfg, "u3", {"u1", "u2"}) is False
    assert playlist.matches_track(cfg, None, {"u1"}) is False


def test_playlist_new_track_uris_in_watched_speaker():
    cfg = {"type": "playlist", "playlist_id": "pl1", "speaker": "A"}
    a = state(group("A", playing=True, uri="u1"), group("C", playing=True, uri="c1"))
    b = state(group("A", playing=True, uri="u2"), group("C", playing=True, uri="c2"))
    assert playlist.new_track_uris(cfg, a, b) == ["u2"]
    assert sorted(playlist.new_track_uris({**cfg, "speaker": None}, a, b)) == ["c2", "u2"]
    assert playlist.new_track_uris(cfg, b, b) == []


@pytest.mark.parametrize("bad", [
    {"type": "sun", "event": "noon"},
    {"type": "volume_above", "speaker": "A", "level": 101},
    {"type": "source", "speaker": "A", "kind": "vinyl"},
    {"type": "track", "field": "artist", "match": ""},
    {"type": "playback", "speaker": "A", "state": "started", "for_min": 0},
])
def test_trigger_validation(bad):
    from roomencore.errors import InvalidRequest
    reg = Registry()
    register(reg)
    with pytest.raises(InvalidRequest):
        reg.validate("triggers", bad)

