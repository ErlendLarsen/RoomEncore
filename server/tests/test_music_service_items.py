from types import SimpleNamespace

import pytest

from roomencore.music.service_items import ServiceInfo, to_item


def raw(item_type, **meta):
    return SimpleNamespace(metadata={"item_type": item_type, **meta})


def nested(**meta):
    return SimpleNamespace(metadata=meta)


def test_folder_is_browsable_not_playable():
    i = to_item(raw("container", id="live", title="Channels"), "s277")
    assert (i.kind, i.playable, i.browsable) == ("shelf", False, True)
    assert (i.ref, i.title, i.provider) == ("s277:shelf:live", "Channels", "s277")


@pytest.mark.parametrize("item_type", ["container", "stream", "album", "program"])
def test_only_tracks_carry_a_publish_date(item_type):
    i = to_item(raw(item_type, id="x", title="Library", can_play=True,
                    release_date="2026-01-02"), "s1")
    assert i.published is None


def test_placeholder_release_date_is_dropped():
    for value, want in (("0001-01-01T00:00:00", None), ("2026-01-02", "2026-01-02")):
        i = to_item(raw("track", id="t", title="T", release_date=value), "s1")
        assert i.published == want


def test_stream_is_a_playable_station_with_https_logo():
    i = to_item(raw("stream", id="p3", title="P3",
                    stream_metadata=nested(logo="http://img/p3.png")), "s1")
    assert (i.kind, i.playable, i.browsable) == ("station", True, False)
    assert i.art_url == "https://img/p3.png" and i.subtitle is None


def test_track_takes_artist_and_art_from_nested_metadata():
    i = to_item(raw("track", id="t", title="T", track_metadata=nested(
        artist="A", album_art_uri="https://img/a.jpg", logo="https://img/l.png")), "s1")
    assert (i.kind, i.playable, i.subtitle) == ("track", True, "A")
    assert i.art_url == "https://img/a.jpg"


def test_subtitle_repeating_the_title_is_dropped():
    i = to_item(raw("track", id="t", title="T", track_metadata=nested(artist="T")), "s1")
    assert i.subtitle is None


@pytest.mark.parametrize("kind", ["album", "playlist"])
@pytest.mark.parametrize("can_play", [True, "true"])
def test_playable_collections_keep_their_kind(kind, can_play):
    i = to_item(raw(kind, id="x", title="X", can_play=can_play), "s1")
    assert (i.kind, i.playable, i.browsable) == (kind, True, True)


@pytest.mark.parametrize("can_play", [None, False, "false"])
def test_unplayable_album_is_a_shelf(can_play):
    i = to_item(raw("album", id="x", title="X", can_play=can_play), "s1")
    assert (i.kind, i.playable, i.browsable) == ("shelf", False, True)


@pytest.mark.parametrize("meta", [{"title": "X"}, {"id": "x"}, {"id": "x", "title": ""}])
def test_missing_id_or_title_is_skipped(meta):
    assert to_item(raw("track", **meta), "s1") is None


def test_service_info():
    info = ServiceInfo(277, "Radio", "Anonymous")
    assert (info.service_type, info.anonymous, info.desc) == (70919, True, "SA_RINCON70919_")
    linked = ServiceInfo(277, "Radio", "AppLink")
    assert not linked.anonymous
    assert linked.desc == "SA_RINCON70919_X_#Svc70919-0-Token"


def test_track_keeps_duration_and_summary():
    i = to_item(raw("track", id="e", title="E", summary="About this episode.",
                    track_metadata=nested(artist="Show", duration="1800")), "s1")
    assert (i.duration_s, i.description) == (1800, "About this episode.")
    assert i.to_json()["description"] == "About this episode."


def test_no_duration_or_summary_is_left_out():
    i = to_item(raw("track", id="e", title="E", track_metadata=nested(duration="0")), "s1")
    assert i.duration_s is None and "description" not in i.to_json()
