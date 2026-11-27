import pytest

from roomencore.errors import InvalidRequest
from roomencore.model import MediaItem
from roomencore.scenes.model import Scene, SceneSpeaker
from roomencore.scenes.player import play_scene
from roomencore.state import StateStore


async def started(fake):
    store = StateStore()
    await fake.start(store)
    return store


def item(uri="uri:song", kind="playlist", queueable=True):
    return MediaItem(id="x", title="X", subtitle=None, art_url=None, kind=kind,
                     service="Sonos", uri=uri, metadata=None, queueable=queueable)


def scene(speakers=(("RINCON_B", 30), ("RINCON_C", 40)), coordinator="RINCON_B",
          source=None, shuffle=True, repeat="all", crossfade=None, sleep_timer_min=None,
          eq=None):
    eq = eq or {}
    return Scene(id="s1", name="S",
                 speakers=tuple(SceneSpeaker(r, v, **eq.get(r, {})) for r, v in speakers),
                 coordinator_speaker_id=coordinator, source=source, shuffle=shuffle,
                 repeat=repeat, crossfade=crossfade, sleep_timer_min=sleep_timer_min)


def record(fake):
    """Wrap the backend methods play_scene uses and return the list of call names."""
    calls: list[str] = []
    for name in ("set_speaker_volume", "set_speaker_eq", "queue_clear", "enqueue",
                 "set_play_mode", "set_crossfade", "set_sleep_timer"):
        real = getattr(fake, name)

        async def wrapper(*a, _real=real, _name=name, **kw):
            calls.append(_name)
            return await _real(*a, **kw)

        setattr(fake, name, wrapper)
    return calls


async def test_groups_sets_volumes_modes_and_plays(fake):
    store = await started(fake)
    await play_scene(fake, store, scene(source=item()))
    state = store.snapshot()
    group = state.groups["RINCON_B"]
    assert set(group.member_ids) == {"RINCON_B", "RINCON_C"}
    assert group.coordinator_id == "RINCON_B"
    assert state.speakers["RINCON_B"].volume == 30
    assert state.speakers["RINCON_C"].volume == 40
    assert group.shuffle is True and group.repeat == "all"
    assert group.playback == "playing"
    assert group.track.uri == "uri:song"


async def test_station_plays_without_queue_clear(fake):
    store = await started(fake)
    uri = "x-sonosapi-stream:s1"
    await play_scene(fake, store, scene(source=item(uri, "station", False)))
    group = store.snapshot().groups["RINCON_B"]
    assert group.playback == "playing"
    assert group.track.uri == uri
    assert group.shuffle is False and group.repeat == "off"  # not set for radio


async def test_queueable_source_replaces_prefilled_queue(fake):
    store = await started(fake)
    await fake.regroup("RINCON_B", ["RINCON_C"])
    await fake.enqueue("RINCON_B", "uri:old1", None, "end")
    await fake.enqueue("RINCON_B", "uri:old2", None, "end")
    await play_scene(fake, store, scene(source=item()))
    queue, total = await fake.get_queue("RINCON_B", 0, 50)
    assert [q.track.uri for q in queue] == ["uri:song"]
    assert total == 1


async def test_speakers_outside_scene_untouched(fake):
    store = await started(fake)
    await fake.set_speaker_volume("RINCON_A", 55)
    await fake.enqueue("RINCON_A", "uri:a", None, "play_now")
    before = store.snapshot()
    await play_scene(fake, store, scene(source=item()))
    after = store.snapshot()
    assert after.groups["RINCON_A"] == before.groups["RINCON_A"]
    assert after.speakers["RINCON_A"].volume == 55
    assert after.groups["RINCON_A"].playback == "playing"


async def test_missing_speaker_skipped(fake):
    store = await started(fake)
    await play_scene(fake, store, scene(
        speakers=(("RINCON_B", 30), ("RINCON_GONE", 10), ("RINCON_C", 40)), source=item()))
    group = store.snapshot().groups["RINCON_B"]
    assert set(group.member_ids) == {"RINCON_B", "RINCON_C"}
    assert group.playback == "playing"


async def test_missing_coordinator_first_present_speaker_leads(fake):
    store = await started(fake)
    await play_scene(fake, store, scene(
        speakers=(("RINCON_GONE", 10), ("RINCON_C", 40), ("RINCON_B", 30)),
        coordinator="RINCON_GONE", source=item()))
    group = store.snapshot().groups["RINCON_C"]
    assert group.coordinator_id == "RINCON_C"
    assert set(group.member_ids) == {"RINCON_B", "RINCON_C"}
    assert group.playback == "playing"


async def test_all_speakers_missing_raises_invalid_request(fake):
    store = await started(fake)
    with pytest.raises(InvalidRequest):
        await play_scene(fake, store, scene(speakers=(("NOPE", 10),), coordinator="NOPE"))


async def test_unavailable_speaker_skipped(fake):
    store = await started(fake)
    fake.set_unavailable("RINCON_C")
    await play_scene(fake, store, scene(
        speakers=(("RINCON_B", 30), ("RINCON_C", 40), ("RINCON_A", 20)), source=item()))
    state = store.snapshot()
    group = state.groups["RINCON_B"]
    assert set(group.member_ids) == {"RINCON_A", "RINCON_B"}
    assert group.playback == "playing"
    assert state.speakers["RINCON_C"].volume != 40


async def test_unavailable_coordinator_first_available_speaker_leads(fake):
    store = await started(fake)
    fake.set_unavailable("RINCON_B")
    await play_scene(fake, store, scene(
        speakers=(("RINCON_B", 30), ("RINCON_C", 40), ("RINCON_A", 20)),
        coordinator="RINCON_B", source=item()))
    group = store.snapshot().groups["RINCON_C"]
    assert group.coordinator_id == "RINCON_C"
    assert set(group.member_ids) == {"RINCON_A", "RINCON_C"}
    assert group.playback == "playing"


async def test_all_speakers_unavailable_raises_invalid_request(fake):
    store = await started(fake)
    fake.set_unavailable("RINCON_B")
    fake.set_unavailable("RINCON_C")
    with pytest.raises(InvalidRequest):
        await play_scene(fake, store, scene())


async def test_no_source_only_groups_and_volumes(fake):
    store = await started(fake)
    await play_scene(fake, store, scene(source=None))
    state = store.snapshot()
    group = state.groups["RINCON_B"]
    assert set(group.member_ids) == {"RINCON_B", "RINCON_C"}
    assert state.speakers["RINCON_C"].volume == 40
    assert group.playback == "stopped"
    assert group.track is None


async def test_scene_play_emits_source_started(fake):
    from roomencore.state import SourceStarted
    store = await started(fake)
    src = MediaItem(id="p1", title="Mix", subtitle=None, art_url=None, kind="playlist",
                    service="Sonos", uri="uri:mix", metadata=None, queueable=True)
    async with store.subscribe() as sub:
        await play_scene(fake, store, scene(speakers=(("RINCON_A", 10),), coordinator="RINCON_A",
                                            source=src))
        events = [e for e in sub._events if isinstance(e, SourceStarted)]
    assert events == [SourceStarted("RINCON_A", "p1", "uri:mix", "Mix", None)]


NEW = ("set_speaker_eq", "set_crossfade", "set_sleep_timer")


async def test_old_scene_calls_no_new_methods(fake):
    store = await started(fake)
    calls = record(fake)
    await play_scene(fake, store, scene(source=item()))
    assert not [c for c in calls if c in NEW]


async def test_order_queue_source(fake):
    store = await started(fake)
    calls = record(fake)
    await play_scene(fake, store, scene(source=item(), crossfade=True, sleep_timer_min=20))
    assert calls[-4:] == ["enqueue", "set_play_mode", "set_crossfade", "set_sleep_timer"]
    group = store.snapshot().groups["RINCON_B"]
    assert group.crossfade is True and group.sleep_timer_s == 1200


async def test_order_radio_source(fake):
    store = await started(fake)
    calls = record(fake)
    await play_scene(fake, store, scene(source=item("x-sonosapi-stream:s1", "station", False),
                                        crossfade=False, sleep_timer_min=5))
    assert calls[-3:] == ["enqueue", "set_crossfade", "set_sleep_timer"]
    assert "set_play_mode" not in calls
    assert store.snapshot().groups["RINCON_B"].sleep_timer_s == 300


async def test_order_no_source(fake):
    store = await started(fake)
    calls = record(fake)
    await play_scene(fake, store, scene(source=None, crossfade=True, sleep_timer_min=1))
    assert calls[-3:] == ["set_play_mode", "set_crossfade", "set_sleep_timer"]
    assert store.snapshot().groups["RINCON_B"].sleep_timer_s == 60


async def test_eq_applied_after_volume_per_speaker(fake):
    store = await started(fake)
    calls = record(fake)
    await play_scene(fake, store, scene(
        eq={"RINCON_B": {"bass": 4, "loudness": False}, "RINCON_C": {"treble": -2}}))
    assert calls[:4] == ["set_speaker_volume", "set_speaker_eq",
                         "set_speaker_volume", "set_speaker_eq"]
    speakers = store.snapshot().speakers
    assert (speakers["RINCON_B"].bass, speakers["RINCON_B"].loudness) == (4, False)
    assert speakers["RINCON_C"].treble == -2


async def test_eq_failure_does_not_stop_scene(fake, caplog):
    store = await started(fake)
    real = fake.set_speaker_eq

    async def flaky(speaker_id, **kw):
        if speaker_id == "RINCON_B":
            raise RuntimeError("boom")
        return await real(speaker_id, **kw)

    fake.set_speaker_eq = flaky
    await play_scene(fake, store, scene(
        source=item(), sleep_timer_min=10,
        eq={"RINCON_B": {"bass": 4}, "RINCON_C": {"bass": 2}}))
    state = store.snapshot()
    assert state.speakers["RINCON_C"].bass == 2
    assert state.groups["RINCON_B"].playback == "playing"
    assert state.groups["RINCON_B"].sleep_timer_s == 600
    assert "boom" in caplog.text


async def test_crossfade_and_sleep_failures_are_skipped(fake):
    store = await started(fake)

    async def boom(*a, **kw):
        raise RuntimeError("boom")

    fake.set_crossfade = boom
    fake.set_sleep_timer = boom
    await play_scene(fake, store, scene(source=item(), crossfade=True, sleep_timer_min=10))
    assert store.snapshot().groups["RINCON_B"].playback == "playing"
