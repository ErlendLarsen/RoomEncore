"""Start Radio: queue a song and similar ones on a group, or play the song's station."""
from __future__ import annotations

import asyncio
from collections import defaultdict
from weakref import WeakKeyDictionary

from roomencore.errors import NotFound, NotSupported
from roomencore.model import Group
from roomencore.music.model import parse_ref
from roomencore.music.play import Run, play_ref, safe_uri
from roomencore.music.ref_registry import Registry
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore

# One lock per group (per store): two radios on a group must not interleave their queue edits.
_locks: WeakKeyDictionary[StateStore, defaultdict[str, asyncio.Lock]] = WeakKeyDictionary()


async def radio_ref(backend: SonosBackend, store: StateStore, registry: Registry,
                    group_id: str, ref: str) -> Run:
    """Look everything up now (so failures leave the speaker alone), return the speaker work.

    A provider that answers with a station (Apple Music) has it played, queue untouched.
    Otherwise, if the song is what the queue is playing, it keeps playing and the radio takes
    the place of what comes after it. Else the queue is replaced and played from the top."""
    parse_ref(ref)
    provider = registry.for_ref(ref)
    songs = await provider.radio(ref)  # the seed first, or one station
    if len(songs) == 1 and songs[0].kind == "station":
        return await play_ref(backend, store, registry, group_id, songs[0].ref, "play_now")
    if len(songs) < 2:
        raise NotSupported("this song has no radio")
    targets = await provider.sonos_targets([song.ref for song in songs])
    items = [(t.uri, t.metadata) for t in targets]

    def current_group() -> Group:
        group = store.snapshot().groups.get(group_id)
        if group is None:
            raise NotFound(f"group {group_id} not found")
        return group

    async def current_row() -> int | None:
        """The queue position the seed is playing (or paused) at."""
        group = current_group()
        position, track = group.queue_position, group.track
        if group.playback == "stopped" or position is None or track is None:
            return None
        if not is_seed(track.uri):
            return None
        rows, _ = await backend.get_queue(group_id, position, 1)
        # TV and stations leave a queue position behind: the row must be what is playing.
        # Flags and escaping may differ between the two, the scheme (station or not) may not.
        row = rows[0].track.uri if rows else None
        same = is_seed(row) and row.partition(":")[0] == track.uri.partition(":")[0]
        return position if same else None

    def is_seed(uri: str | None) -> bool:
        found = registry.ref_for_uri(uri or "")
        return found is not None and _song(found) == _song(ref)

    async def set_modes() -> None:
        # Repeat-one would loop the seed for ever.
        repeat = "off" if current_group().repeat == "one" else None
        await backend.set_play_mode(group_id, False, repeat)

    async def keep_seed() -> bool:
        """Put the radio after the playing seed; False if the seed is not what is playing."""
        if await current_row() is None:
            return False
        await set_modes()  # first: the position is read once the order is settled
        position = await current_row()
        if position is None:
            return False
        _, total = await backend.get_queue(group_id, position, 1)
        # Add before removing: a failed add keeps the old upcoming songs.
        await backend.queue_extend(group_id, items[1:])
        await backend.queue_remove_range(group_id, position + 1, total)
        return True

    async def replace_queue() -> None:
        await backend.queue_clear(group_id)
        # The seed alone first: music starts at once and survives a failure adding the rest.
        await backend.queue_extend(group_id, items[:1])
        await backend.queue_play(group_id, 0)
        store.source_started(group_id, ref, targets[0].uri)
        # After play: speakers on TV or a station refuse play modes until the queue is attached.
        await set_modes()
        await backend.queue_extend(group_id, items[1:])

    async def run() -> None:
        async with _locks.setdefault(store, defaultdict(asyncio.Lock))[group_id]:
            if not await keep_seed():
                await replace_queue()

    run.detail = f"ref={ref} mode=radio uri={safe_uri(targets[0].uri)}"
    return run


def _song(ref: str) -> tuple[str, str]:
    provider, _, id_ = parse_ref(ref)
    return provider, id_.rsplit(":", 1)[-1]
