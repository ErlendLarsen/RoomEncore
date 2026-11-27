import pytest

from roomencore.errors import InvalidRequest, NotFound, SpeakerError
from roomencore.sonos.fake import FakeBackend
from roomencore.state import StateStore

SPEAKERS = [("A", "Living Room"), ("B", "Kitchen"), ("C", "Bathroom")]


async def started():
    store = StateStore()
    backend = FakeBackend(SPEAKERS)
    await backend.start(store)
    return backend, store


async def test_start_populates_store_with_solo_groups():
    _, store = await started()
    state = store.snapshot()
    assert set(state.speakers) == {"A", "B", "C"}
    assert all(g.id == g.coordinator_id and g.member_ids == (g.id,) for g in state.groups.values())


async def test_regroup_returns_coordinator_id_and_updates_members():
    backend, store = await started()
    assert await backend.regroup("A", ["B"]) == "A"
    groups = store.snapshot().groups
    assert groups["A"].member_ids == ("A", "B")
    assert groups["A"].name == "Living Room + 1"
    assert "B" not in groups
    assert store.snapshot().speakers["B"].group_id == "A"


async def test_unknown_group_raises_not_found():
    backend, _ = await started()
    with pytest.raises(NotFound):
        await backend.play("NOPE")


async def queue_uris(backend, gid):
    items, _ = await backend.get_queue(gid, 0, 100)
    return [i.track.uri for i in items]


async def test_enqueue_modes():
    backend, store = await started()
    await backend.enqueue("A", "u1", None, "end")
    await backend.enqueue("A", "u2", None, "end")
    assert await queue_uris(backend, "A") == ["u1", "u2"]
    await backend.queue_play("A", 0)
    await backend.enqueue("A", "n1", None, "next")
    assert await queue_uris(backend, "A") == ["u1", "n1", "u2"]
    await backend.enqueue("A", "p1", None, "play_now")
    assert await queue_uris(backend, "A") == ["u1", "p1", "n1", "u2"]
    group = store.snapshot().groups["A"]
    assert group.playback == "playing" and group.queue_position == 1
    await backend.enqueue("A", "r1", None, "replace")
    assert await queue_uris(backend, "A") == ["r1"]


async def test_queue_move_out_of_range_raises_invalid_request():
    backend, _ = await started()
    await backend.enqueue("A", "u1", None, "end")
    with pytest.raises(InvalidRequest):
        await backend.queue_move("A", 0, 5)


async def test_fail_next_raises_given_error():
    backend, _ = await started()
    backend.fail_next(SpeakerError("timeout"))
    with pytest.raises(SpeakerError):
        await backend.play("A")
    await backend.play("A")  # only the next call fails


async def test_regroup_to_fewer_members_leaves_dropped_speakers_solo():
    backend, store = await started()
    await backend.regroup("A", ["B", "C"])
    await backend.regroup("A", ["B"])
    state = store.snapshot()
    assert state.groups["A"].member_ids == ("A", "B")
    assert state.groups["C"].member_ids == ("C",)
    assert set(state.speakers) == {"A", "B", "C"}


async def test_station_uri_only_plays_now():
    backend, _ = await started()
    for uri in ("x-sonosapi-stream:1", "x-sonosapi-radio:1", "x-rincon-mp3radio:h",
                "aac:h", "x-sonosapi-hls:1"):
        with pytest.raises(InvalidRequest):
            await backend.enqueue("A", uri, None, "end")
    await backend.enqueue("A", "x-sonosapi-stream:1", None, "play_now")


async def test_queue_item_didl_and_playlists():
    backend, _ = await started()
    await backend.enqueue("A", "u1", None, "end")
    assert await backend.queue_item_didl("A", 0) == ("u1", "<didl:u1>")
    with pytest.raises(InvalidRequest):
        await backend.queue_item_didl("A", 5)
    with pytest.raises(NotFound):
        await backend.add_to_playlist("SQ:9", "u", None)
    pid = await backend.create_playlist("X")
    await backend.add_to_playlist(pid, "u", None)
    items, total = await backend.get_playlist_items(pid, 0, 10)
    assert total == 1 and items[0].uri == "u"


async def test_set_crossfade_reflects_in_state():
    backend, store = await started()
    await backend.set_crossfade("A", True)
    assert store.snapshot().groups["A"].crossfade is True
    await backend.set_crossfade("A", False)
    assert store.snapshot().groups["A"].crossfade is False


async def test_set_sleep_timer_sets_and_clears():
    backend, store = await started()
    await backend.set_sleep_timer("A", 1800)
    g = store.snapshot().groups["A"]
    assert g.sleep_timer_s == 1800 and g.sleep_timer_at is not None
    for clear in (None, 0):
        await backend.set_sleep_timer("A", 1800)
        await backend.set_sleep_timer("A", clear)
        g = store.snapshot().groups["A"]
        assert g.sleep_timer_s is None and g.sleep_timer_at is None


async def test_sleep_timer_range_errors():
    backend, _ = await started()
    for bad in (-1, 86341):
        with pytest.raises(InvalidRequest):
            await backend.set_sleep_timer("A", bad)


async def test_set_speaker_eq_partial():
    backend, store = await started()
    await backend.set_speaker_eq("A", bass=3)
    r = store.snapshot().speakers["A"]
    assert (r.bass, r.treble, r.loudness) == (3, 0, True)
    await backend.set_speaker_eq("A", treble=-2, loudness=False)
    r = store.snapshot().speakers["A"]
    assert (r.bass, r.treble, r.loudness) == (3, -2, False)


async def test_eq_range_errors():
    backend, _ = await started()
    with pytest.raises(InvalidRequest):
        await backend.set_speaker_eq("A", bass=11)
    with pytest.raises(InvalidRequest):
        await backend.set_speaker_eq("A", treble=-11)


async def test_unknown_ids_raise_not_found():
    backend, _ = await started()
    with pytest.raises(NotFound):
        await backend.set_crossfade("NOPE", True)
    with pytest.raises(NotFound):
        await backend.set_sleep_timer("NOPE", 60)
    with pytest.raises(NotFound):
        await backend.set_speaker_eq("NOPE", bass=1)


async def test_eq_unsupported_speaker_rejects():
    backend, store = await started()
    backend.set_eq_supported("A", False)
    assert store.snapshot().speakers["A"].eq_supported is False
    with pytest.raises(InvalidRequest):
        await backend.set_speaker_eq("A", bass=1)


async def test_sub_and_surround_absent_by_default():
    backend, store = await started()
    r = store.snapshot().speakers["A"]
    assert (r.sub_gain, r.surround_tv, r.surround_music) == (None, None, None)
    with pytest.raises(InvalidRequest):
        await backend.set_speaker_eq("A", sub_gain=2)
    with pytest.raises(InvalidRequest):
        await backend.set_speaker_eq("A", surround_tv=2)


async def test_sub_and_surround_when_present():
    backend, store = await started()
    backend.set_home_theatre("A", sub=True, surrounds=True)
    r = store.snapshot().speakers["A"]
    assert (r.sub_gain, r.surround_tv, r.surround_music) == (0, 0, 0)
    await backend.set_speaker_eq("A", sub_gain=-4, surround_music=7)
    r = store.snapshot().speakers["A"]
    assert (r.sub_gain, r.surround_tv, r.surround_music, r.bass) == (-4, 0, 7, 0)
    for bad in ({"sub_gain": 16}, {"surround_tv": -16}):
        with pytest.raises(InvalidRequest):
            await backend.set_speaker_eq("A", **bad)
    backend.set_home_theatre("A", sub=False, surrounds=True)
    assert store.snapshot().speakers["A"].sub_gain is None


async def test_audio_format_follows_the_current_track():
    backend, store = await started()
    assert store.snapshot().groups["A"].audio_format is None
    await backend.enqueue("A", "x-file-cifs://nas/song.flac", None, "play_now")
    fmt = store.snapshot().groups["A"].audio_format
    assert fmt.badges == ("Lossless",) and fmt.codec == "flac"
    await backend.enqueue("A", "x-sonos-spotify:track", None, "play_now")
    assert store.snapshot().groups["A"].audio_format is None


async def test_set_audio_format_overrides_and_clears():
    from roomencore.audio_format import for_tv
    backend, store = await started()
    backend.set_audio_format("A", for_tv("Dolby Atmos"))
    assert store.snapshot().groups["A"].audio_format.badges == ("Dolby Atmos",)
    backend.set_audio_format("A", None)
    assert store.snapshot().groups["A"].audio_format is None
    with pytest.raises(NotFound):
        backend.set_audio_format("Z", None)
