"""Play a saved scene: group the rooms, set volumes and modes, start the source."""

from __future__ import annotations

from roomencore.errors import InvalidRequest
from roomencore.scenes.model import Scene
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore


async def play_scene(backend: SonosBackend, store: StateStore, scene: Scene) -> None:
    known = store.snapshot().rooms
    # an unavailable room stays in the snapshot; joining it would time out mid-scene
    present = [r for r in scene.rooms if r.room_id in known and known[r.room_id].available]
    if not present:
        raise InvalidRequest("none of the scene's rooms are available")
    ids = [r.room_id for r in present]
    coordinator = scene.coordinator_room_id if scene.coordinator_room_id in ids else ids[0]

    group_id = await backend.regroup(coordinator, [i for i in ids if i != coordinator])
    for room in present:
        await backend.set_room_volume(room.room_id, room.volume)

    source = scene.source
    if source is None:
        await backend.set_play_mode(group_id, scene.shuffle, scene.repeat)
        return
    if not source.queueable:
        # radio: shuffle/repeat mean nothing
        await backend.enqueue(group_id, source.uri, source.metadata, "play_now")
        store.source_started(group_id, source.id, source.uri, source.title, source.art_url)
        return
    await backend.queue_clear(group_id)
    await backend.enqueue(group_id, source.uri, source.metadata, "play_now")
    store.source_started(group_id, source.id, source.uri, source.title, source.art_url)
    # after the source starts: Sonos can reset play mode when the queue changes
    await backend.set_play_mode(group_id, scene.shuffle, scene.repeat)
