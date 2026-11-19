"""Play a saved scene: group the rooms, set volumes and modes, start the source."""

from __future__ import annotations

from roomencore.errors import InvalidRequest
from roomencore.scenes.model import Scene
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore


async def play_scene(backend: SonosBackend, store: StateStore, scene: Scene) -> None:
    known = store.snapshot().rooms
    present = [r for r in scene.rooms if r.room_id in known]
    if not present:
        raise InvalidRequest("none of the scene's rooms exist")
    ids = [r.room_id for r in present]
    coordinator = scene.coordinator_room_id if scene.coordinator_room_id in ids else ids[0]

    group_id = await backend.regroup(coordinator, [i for i in ids if i != coordinator])
    for room in present:
        await backend.set_room_volume(room.room_id, room.volume)
    await backend.set_play_mode(group_id, scene.shuffle, scene.repeat)

    source = scene.source
    if source is None:
        return
    if source.queueable:
        await backend.queue_clear(group_id)
    await backend.enqueue(group_id, source.uri, source.metadata, "play_now")
