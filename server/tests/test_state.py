import asyncio

from roomencore.model import Group, Speaker, Track, group_name, to_jsonable
from roomencore.state import QueueChanged, StateChanged, StateStore


def speaker(uid="RINCON_A", name="Living Room", volume=20):
    return Speaker(id=uid, name=name, model="Arc", ip="10.0.0.5", available=True,
                volume=volume, muted=False, group_id=uid)


def group(uid="RINCON_A", track=None):
    return Group(id=uid, coordinator_id=uid, member_ids=(uid,), name="Living Room",
                 playback="stopped", volume=20, muted=False, track=track, position_s=None,
                 position_at=None, queue_position=None, queue_version=0, shuffle=False,
                 repeat="off")


def test_group_name_formats_members():
    assert group_name("Living Room", 1) == "Living Room"
    assert group_name("Living Room", 3) == "Living Room + 2"


def test_replace_bumps_version_only_on_change():
    store = StateStore()
    store.replace({"RINCON_A": speaker()}, {"RINCON_A": group()})
    v1 = store.snapshot().version
    store.replace({"RINCON_A": speaker()}, {"RINCON_A": group()})
    assert store.snapshot().version == v1
    store.replace({"RINCON_A": speaker(volume=30)}, {"RINCON_A": group()})
    assert store.snapshot().version == v1 + 1


async def test_update_speaker_emits_state_changed():
    store = StateStore()
    store.replace({"RINCON_A": speaker()}, {"RINCON_A": group()})
    async with store.subscribe() as events:
        store.update_speaker(speaker(volume=40))
        event = await asyncio.wait_for(anext(events), 1)
    assert isinstance(event, StateChanged)
    assert event.state.speakers["RINCON_A"].volume == 40


async def test_source_started_carries_title():
    from roomencore.state import SourceStarted
    store = StateStore()
    async with store.subscribe() as events:
        store.source_started("A", "i", "u", title="T", art_url="http://a")
        store.source_started("A", "i", "u")
        first = await asyncio.wait_for(anext(events), 1)
        second = await asyncio.wait_for(anext(events), 1)
    assert first == SourceStarted("A", "i", "u", "T", "http://a")
    assert (second.title, second.art_url) == (None, None)


async def test_queue_changed_bumps_queue_version_and_emits_event():
    store = StateStore()
    store.replace({"RINCON_A": speaker()}, {"RINCON_A": group()})
    async with store.subscribe() as events:
        store.queue_changed("RINCON_A")
        received = [await asyncio.wait_for(anext(events), 1) for _ in range(2)]
    assert store.snapshot().groups["RINCON_A"].queue_version == 1
    assert QueueChanged("RINCON_A", 1) in received


async def test_slow_subscriber_gets_latest_state_only():
    store = StateStore()
    store.replace({"RINCON_A": speaker()}, {"RINCON_A": group()})
    async with store.subscribe() as events:
        for v in range(10):
            store.update_speaker(speaker(volume=v + 50))
        assert events.pending_state_changes() <= 1
        event = await asyncio.wait_for(anext(events), 1)
    assert isinstance(event, StateChanged)
    assert event.state.version == store.snapshot().version
    assert event.state.speakers["RINCON_A"].volume == 59


def test_to_jsonable_round_trip():
    track = Track(title="Dreams", artist="Fleetwood Mac", album="Rumours", art_url=None,
                  duration_s=257, uri="x-sonos:1", service="Spotify")
    data = to_jsonable(group(track=track))
    assert data["member_ids"] == ["RINCON_A"]
    assert data["track"]["title"] == "Dreams"
