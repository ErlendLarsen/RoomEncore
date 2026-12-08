"""Start Radio: queue a song and similar ones on a group."""
from __future__ import annotations

from roomencore.errors import NotFound, NotSupported
from roomencore.music.model import parse_ref
from roomencore.music.play import Run
from roomencore.music.ref_registry import Registry
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore


async def radio_ref(backend: SonosBackend, store: StateStore, registry: Registry,
                    group_id: str, ref: str) -> Run:
    """Look everything up now (so failures leave the speaker alone), return the speaker work.

    If the song is what the queue is playing, it keeps playing and the radio takes the place
    of what comes after it. Otherwise the queue is replaced and played from the top."""
    parse_ref(ref)
    provider = registry.for_ref(ref)
    songs = await provider.radio(ref)  # the seed first
    if len(songs) < 2:
        raise NotSupported("this song has no radio")
    targets = [await provider.sonos_target(song.ref) for song in songs]
    items = [(t.uri, t.metadata) for t in targets]

    async def current_row() -> int | None:
        """The queue position the seed is playing (or paused) at."""
        group = store.snapshot().groups.get(group_id)
        if group is None:
            raise NotFound(f"group {group_id} not found")
        position, track = group.queue_position, group.track
        if group.playback == "stopped" or position is None or track is None:
            return None
        playing = registry.ref_for_uri(track.uri or "")
        if playing is None or _song(playing) != _song(ref):
            return None
        rows, _ = await backend.get_queue(group_id, position, 1)
        # TV and stations leave a queue position behind: the row must be what is playing.
        return position if rows and rows[0].track.uri == track.uri else None

    async def run() -> None:
        position = await current_row()
        if position is not None:
            await backend.set_play_mode(group_id, False, None)
            await backend.queue_truncate(group_id, position + 1)
            await backend.queue_extend(group_id, items[1:])
            return
        await backend.queue_clear(group_id)
        await backend.queue_extend(group_id, items)
        await backend.queue_play(group_id, 0)
        store.source_started(group_id, ref, targets[0].uri)
        # Last: speakers on TV or a station refuse play modes until the queue is attached.
        await backend.set_play_mode(group_id, False, None)

    return run


def _song(ref: str) -> tuple[str, str]:
    provider, _, id_ = parse_ref(ref)
    return provider, id_.rsplit(":", 1)[-1]
