"""Party songs in the Sonos queue: queue at the end, find upcoming and waiting songs."""
from __future__ import annotations

from collections import Counter

from roomencore.music.play import play_ref
from roomencore.music.ref_registry import Registry
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore

QUEUE_LIMIT = 1000


async def queue_at_end(backend: SonosBackend, store: StateStore, registry: Registry,
                       group_id: str, ref: str) -> None:
    """Append `ref` to the speaker's queue (the same path as POST /queue/items, mode end)."""
    run = await play_ref(backend, store, registry, group_id, ref, "end")
    await run()


async def upcoming(backend: SonosBackend, store: StateStore,
                   group_id: str) -> list[tuple[int, str | None]]:
    """(position, uri) of the queue items after the current track."""
    items, _ = await backend.get_queue(group_id, 0, QUEUE_LIMIT)
    group = store.snapshot().groups.get(group_id)
    current = None
    if group:  # outside the queue, the remembered track is the one that played last
        current = group.queue_position
        current = group.resume_position if current is None else current
    first = 0 if current is None else current + 1
    return [(i.position, i.track.uri) for i in items if i.position >= first]


async def upcoming_uris(backend: SonosBackend, store: StateStore,
                        group_id: str) -> Counter[str]:
    """How often each uri is in the queue after the current track."""
    return Counter(uri for _, uri in await upcoming(backend, store, group_id) if uri)


async def remove_waiting(backend: SonosBackend, store: StateStore, group_id: str,
                         uri: str) -> bool:
    """Remove the first upcoming queue item with `uri`; False when it is not waiting."""
    for position, item_uri in await upcoming(backend, store, group_id):
        if item_uri == uri:
            await backend.queue_remove(group_id, position)
            return True
    return False
