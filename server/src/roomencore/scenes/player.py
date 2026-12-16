"""Play a saved scene: group the speakers, set volumes and modes, start the source."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable

from roomencore.errors import InvalidRequest, NotSupported, RoomEncoreError
from roomencore.scenes.model import Scene
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore

log = logging.getLogger(__name__)


async def play_scene(backend: SonosBackend, store: StateStore, scene: Scene) -> None:
    known = store.snapshot().speakers
    # an unavailable speaker stays in the snapshot; joining it would time out mid-scene
    present = [r for r in scene.speakers if r.speaker_id in known and known[r.speaker_id].available]
    if not present:
        raise InvalidRequest("none of the scene's speakers are available")
    ids = [r.speaker_id for r in present]
    coordinator = scene.coordinator_speaker_id if scene.coordinator_speaker_id in ids else ids[0]

    group_id = await backend.regroup(coordinator, [i for i in ids if i != coordinator])
    for speaker in present:
        await backend.set_speaker_volume(speaker.speaker_id, speaker.volume)
        if any(v is not None for v in (speaker.bass, speaker.treble, speaker.loudness)):
            await _best_effort(
                f"EQ for {speaker.speaker_id}",
                backend.set_speaker_eq(
                    speaker.speaker_id, bass=speaker.bass, treble=speaker.treble,
                    loudness=speaker.loudness,
                ),
            )

    source = scene.source
    if source is None:
        await backend.set_play_mode(group_id, scene.shuffle, scene.repeat)
    else:
        queued = await start_source(backend, group_id, source.uri, source.metadata,
                                    source.queueable)
        store.source_started(group_id, source.id, source.uri, source.title, source.art_url)
        if queued:  # radio and episodes: shuffle/repeat mean nothing
            # after the source starts: Sonos can reset play mode when the queue changes
            await backend.set_play_mode(group_id, scene.shuffle, scene.repeat)

    if scene.crossfade is not None:
        await _best_effort("crossfade", backend.set_crossfade(group_id, scene.crossfade))
    if scene.sleep_timer_min is not None:
        # last: the countdown starts when it is set
        await _best_effort(
            "sleep timer", backend.set_sleep_timer(group_id, scene.sleep_timer_min * 60)
        )


async def start_source(backend: SonosBackend, group_id: str, uri: str, metadata: str | None,
                       queueable: bool) -> bool:
    """Play a saved source; True when it replaced the queue. Stations, episodes, refused items
    and ones a service can't describe right now never clear the queue for nothing."""
    if queueable:
        try:
            episode = await backend.is_episode(uri)
        except RoomEncoreError as exc:
            log.warning("Episode lookup failed, keeping the queue: %s", type(exc).__name__)
            episode = True
        if not episode:
            try:
                await backend.enqueue(group_id, uri, metadata, "replace")
                return True
            except NotSupported:
                pass  # refused by the speaker: play_now takes the stream address
    await backend.enqueue(group_id, uri, metadata, "play_now")
    return False


async def _best_effort(what: str, call: Awaitable[None]) -> None:
    """Extras must not stop the scene: log a failure and carry on."""
    try:
        await call
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        log.warning("Scene extra skipped (%s): %s", what, exc)
