import pytest

from roomencore.errors import InvalidRequest
from roomencore.model import MediaItem
from roomencore.scenes.model import Scene, SceneRoom
from roomencore.scenes.player import play_scene
from roomencore.state import StateStore


async def started(fake):
    store = StateStore()
    await fake.start(store)
    return store


def item(uri="uri:song", kind="playlist", queueable=True):
    return MediaItem(id="x", title="X", subtitle=None, art_url=None, kind=kind,
                     service="Sonos", uri=uri, metadata=None, queueable=queueable)


def scene(rooms=(("RINCON_B", 30), ("RINCON_C", 40)), coordinator="RINCON_B",
          source=None, shuffle=True, repeat="all"):
    return Scene(id="s1", name="S", rooms=tuple(SceneRoom(r, v) for r, v in rooms),
                 coordinator_room_id=coordinator, source=source, shuffle=shuffle,
                 repeat=repeat)


async def test_groups_sets_volumes_modes_and_plays(fake):
    store = await started(fake)
    await play_scene(fake, store, scene(source=item()))
    state = store.snapshot()
    group = state.groups["RINCON_B"]
    assert set(group.member_ids) == {"RINCON_B", "RINCON_C"}
    assert group.coordinator_id == "RINCON_B"
    assert state.rooms["RINCON_B"].volume == 30
    assert state.rooms["RINCON_C"].volume == 40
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


async def test_rooms_outside_scene_untouched(fake):
    store = await started(fake)
    await fake.set_room_volume("RINCON_A", 55)
    await fake.enqueue("RINCON_A", "uri:a", None, "play_now")
    before = store.snapshot()
    await play_scene(fake, store, scene(source=item()))
    after = store.snapshot()
    assert after.groups["RINCON_A"] == before.groups["RINCON_A"]
    assert after.rooms["RINCON_A"].volume == 55
    assert after.groups["RINCON_A"].playback == "playing"


async def test_missing_room_skipped(fake):
    store = await started(fake)
    await play_scene(fake, store, scene(
        rooms=(("RINCON_B", 30), ("RINCON_GONE", 10), ("RINCON_C", 40)), source=item()))
    group = store.snapshot().groups["RINCON_B"]
    assert set(group.member_ids) == {"RINCON_B", "RINCON_C"}
    assert group.playback == "playing"


async def test_missing_coordinator_first_present_room_leads(fake):
    store = await started(fake)
    await play_scene(fake, store, scene(
        rooms=(("RINCON_GONE", 10), ("RINCON_C", 40), ("RINCON_B", 30)),
        coordinator="RINCON_GONE", source=item()))
    group = store.snapshot().groups["RINCON_C"]
    assert group.coordinator_id == "RINCON_C"
    assert set(group.member_ids) == {"RINCON_B", "RINCON_C"}
    assert group.playback == "playing"


async def test_all_rooms_missing_raises_invalid_request(fake):
    store = await started(fake)
    with pytest.raises(InvalidRequest):
        await play_scene(fake, store, scene(rooms=(("NOPE", 10),), coordinator="NOPE"))


async def test_unavailable_room_skipped(fake):
    store = await started(fake)
    fake.set_unavailable("RINCON_C")
    await play_scene(fake, store, scene(
        rooms=(("RINCON_B", 30), ("RINCON_C", 40), ("RINCON_A", 20)), source=item()))
    state = store.snapshot()
    group = state.groups["RINCON_B"]
    assert set(group.member_ids) == {"RINCON_A", "RINCON_B"}
    assert group.playback == "playing"
    assert state.rooms["RINCON_C"].volume != 40


async def test_unavailable_coordinator_first_available_room_leads(fake):
    store = await started(fake)
    fake.set_unavailable("RINCON_B")
    await play_scene(fake, store, scene(
        rooms=(("RINCON_B", 30), ("RINCON_C", 40), ("RINCON_A", 20)),
        coordinator="RINCON_B", source=item()))
    group = store.snapshot().groups["RINCON_C"]
    assert group.coordinator_id == "RINCON_C"
    assert set(group.member_ids) == {"RINCON_A", "RINCON_C"}
    assert group.playback == "playing"


async def test_all_rooms_unavailable_raises_invalid_request(fake):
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
    assert state.rooms["RINCON_C"].volume == 40
    assert group.playback == "stopped"
    assert group.track is None


async def test_scene_play_emits_source_started(fake):
    from roomencore.state import SourceStarted
    store = await started(fake)
    src = MediaItem(id="p1", title="Mix", subtitle=None, art_url=None, kind="playlist",
                    service="Sonos", uri="uri:mix", metadata=None, queueable=True)
    async with store.subscribe() as sub:
        await play_scene(fake, store, scene(rooms=(("RINCON_A", 10),), coordinator="RINCON_A",
                                            source=src))
        events = [e for e in sub._events if isinstance(e, SourceStarted)]
    assert events == [SourceStarted("RINCON_A", "p1", "uri:mix", "Mix", None)]
