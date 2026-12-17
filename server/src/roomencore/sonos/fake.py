"""In-memory backend for tests and demo mode (ROOMENCORE_FAKE=1)."""

from __future__ import annotations

import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace

from soco.exceptions import SoCoUPnPException

from roomencore.audio_format import AudioFormat, for_track
from roomencore.errors import (
    InvalidRequest,
    NotFound,
    PlaylistChanged,
    RoomEncoreError,
    SpeakerError,
)
from roomencore.model import (
    Group,
    MediaItem,
    Playback,
    QueueItem,
    Repeat,
    Speaker,
    Track,
    group_name,
)
from roomencore.music.model import Item
from roomencore.music.streams import is_stream
from roomencore.sonos.backend import EnqueueMode
from roomencore.sonos.direct import DirectSources
from roomencore.sonos.episodes import Episodes
from roomencore.sonos.queue_memory import ResumeMemory, remember
from roomencore.sonos.sound import check_eq, check_ht, check_ht_present, check_sleep
from roomencore.state import StateStore


@dataclass
class _Speaker:
    id: str
    name: str
    volume: int = 20
    muted: bool = False
    available: bool = True
    bass: int = 0
    treble: int = 0
    loudness: bool = True
    eq_supported: bool = True
    sub_gain: int | None = None  # None: no sub
    surround_tv: int | None = None  # None: no surrounds
    surround_music: int | None = None


@dataclass
class _Group:
    members: list[str]
    playback: Playback = "stopped"
    position_s: int | None = None
    queue: list[Track] = field(default_factory=list)
    queue_position: int | None = None
    shuffle: bool = False
    repeat: Repeat = "off"
    crossfade: bool = False
    sleep_timer_s: int | None = None
    sleep_timer_at: float | None = None
    audio_format: AudioFormat | None = None  # test/demo override; else derived from the track
    source: Track | None = None  # a station or episode playing outside the queue


def _track(uri: str) -> Track:
    return Track(title=uri, artist=None, album=None, art_url=None, duration_s=180,
                 uri=uri, service=None)


class FakeBackend:
    def __init__(self, speakers: list[tuple[str, str]]) -> None:
        self._speakers = {uid: _Speaker(uid, name) for uid, name in speakers}
        self._groups = {uid: _Group([uid]) for uid, _ in speakers}
        self._fail: Exception | None = None
        self._store: StateStore | None = None
        self.favorites: list[MediaItem] = []
        self.playlists: dict[str, tuple[str, list[MediaItem]]] = {}
        self.recents: list[MediaItem] = []
        self.playlist_calls: list[tuple] = []
        self._update_ids: dict[str, int] = {}
        self._resume = ResumeMemory()
        self.episode_for_uri: Callable[[str], Awaitable[Item | None]] | None = None
        self._episodes = Episodes()
        self.speaker_reports: dict[str, Track] = {}  # source uri -> what the "speaker" shows
        self.direct = DirectSources()
        self.rejects: dict[str, str] = {}  # uri -> UPnP error code the "speaker" answers

    # --- test hooks ---
    def fail_next(self, exc: Exception) -> None:
        self._fail = exc

    def set_unavailable(self, speaker_id: str) -> None:
        self._speaker(speaker_id).available = False
        self._publish()

    def set_eq_supported(self, speaker_id: str, supported: bool) -> None:
        self._speaker(speaker_id).eq_supported = supported
        self._publish()

    def set_home_theatre(self, speaker_id: str, sub: bool, surrounds: bool) -> None:
        """Give a speaker a sub and/or surround speakers (levels start at 0), or take them away."""
        r = self._speaker(speaker_id)
        r.sub_gain = (r.sub_gain or 0) if sub else None
        r.surround_tv = (r.surround_tv or 0) if surrounds else None
        r.surround_music = (r.surround_music or 0) if surrounds else None
        self._publish()

    def set_audio_format(self, group_id: str, fmt: AudioFormat | None) -> None:
        """Pretend the group plays this format (e.g. a TV input); None goes back to the track's."""
        self._group(group_id).audio_format = fmt
        self._publish()

    def external_queue_edit(self, group_id: str, tracks: list[Track]) -> None:
        self._group(group_id).queue = list(tracks)
        self._publish()
        self._queue_changed(group_id)

    # --- lifecycle ---
    async def start(self, store: StateStore) -> None:
        self._store = store
        self._publish()

    async def stop(self) -> None:
        self._store = None

    # --- transport ---
    async def play(self, group_id: str) -> None:
        self._cmd(group_id).playback = "playing"
        self._publish()

    async def pause(self, group_id: str) -> None:
        self._cmd(group_id).playback = "paused"
        self._publish()

    async def next(self, group_id: str) -> None:
        g = self._cmd(group_id)
        if g.queue_position is not None and g.queue_position + 1 < len(g.queue):
            g.queue_position += 1
        self._publish()

    async def previous(self, group_id: str) -> None:
        g = self._cmd(group_id)
        if g.queue_position:
            g.queue_position -= 1
        self._publish()

    async def seek(self, group_id: str, position_s: int) -> None:
        self._cmd(group_id).position_s = position_s
        self._publish()

    # --- volume ---
    async def set_group_volume(self, group_id: str, volume: int) -> None:
        for rid in self._cmd(group_id).members:
            self._speakers[rid].volume = volume
        self._publish()

    async def set_speaker_volume(self, speaker_id: str, volume: int) -> None:
        self._check_fail()
        self._speaker(speaker_id).volume = volume
        self._publish()

    async def set_speaker_mute(self, speaker_id: str, muted: bool) -> None:
        self._check_fail()
        self._speaker(speaker_id).muted = muted
        self._publish()

    async def set_play_mode(self, group_id: str, shuffle: bool | None,
                            repeat: Repeat | None) -> None:
        g = self._cmd(group_id)
        if shuffle is not None:
            g.shuffle = shuffle
        if repeat is not None:
            g.repeat = repeat
        self._publish()

    async def set_crossfade(self, group_id: str, on: bool) -> None:
        self._cmd(group_id).crossfade = on
        self._publish()

    async def set_sleep_timer(self, group_id: str, seconds: int | None) -> None:
        g = self._cmd(group_id)
        g.sleep_timer_s = check_sleep(seconds)
        g.sleep_timer_at = time.time() if g.sleep_timer_s is not None else None
        self._publish()

    async def set_speaker_eq(self, speaker_id: str, bass: int | None = None,
                          treble: int | None = None, loudness: bool | None = None,
                          sub_gain: int | None = None, surround_tv: int | None = None,
                          surround_music: int | None = None) -> None:
        self._check_fail()
        r = self._speaker(speaker_id)
        check_eq(bass, treble)
        check_ht(sub_gain, surround_tv, surround_music)
        if not r.eq_supported:
            raise InvalidRequest(f"{r.name} does not support EQ")
        check_ht_present(r.name, r.sub_gain is not None, r.surround_tv is not None,
                         sub_gain, surround_tv, surround_music)
        if sub_gain is not None:
            r.sub_gain = sub_gain
        if surround_tv is not None:
            r.surround_tv = surround_tv
        if surround_music is not None:
            r.surround_music = surround_music
        if bass is not None:
            r.bass = bass
        if treble is not None:
            r.treble = treble
        if loudness is not None:
            r.loudness = loudness
        self._publish()

    # --- grouping ---
    async def regroup(self, coordinator_id: str, member_ids: list[str]) -> str:
        self._check_fail()
        for rid in [coordinator_id, *member_ids]:
            self._speaker(rid)
        for rid in [coordinator_id, *member_ids]:
            self._detach(rid)
        target = self._groups.setdefault(coordinator_id, _Group([coordinator_id]))
        target.members = [coordinator_id, *[m for m in member_ids if m != coordinator_id]]
        for m in target.members[1:]:
            self._groups.pop(m, None)
        self._publish()
        return coordinator_id

    async def ungroup(self, speaker_id: str) -> None:
        self._check_fail()
        self._speaker(speaker_id)
        self._detach(speaker_id)
        self._groups.setdefault(speaker_id, _Group([speaker_id]))
        self._publish()

    # --- queue ---
    async def get_queue(self, group_id: str, offset: int,
                        limit: int) -> tuple[list[QueueItem], int]:
        g = self._cmd(group_id)
        items = [QueueItem(i, t) for i, t in enumerate(g.queue)][offset:offset + limit]
        return items, len(g.queue)

    async def enqueue(self, group_id: str, uri: str, metadata: str | None,
                      mode: EnqueueMode) -> None:
        g = self._cmd(group_id)
        if is_stream(uri) and mode != "play_now":
            raise InvalidRequest("a radio station can only be played now, not queued")
        if uri in self.rejects:
            async def play(address: str, _didl: str) -> None:
                self._direct_source(group_id, address)

            code = self.rejects[uri]
            error = SpeakerError(f"UPnP Error {code} received")
            error.__cause__ = SoCoUPnPException(str(error), code, "")
            await self.direct.instead_of(uri, error, mode, play)
            return
        track = _track(uri)
        if is_stream(uri) or (mode == "play_now" and await self._is_episode_if_known(uri)):
            shown = self.speaker_reports.get(uri, replace(track, duration_s=None))
            g.source = (replace(shown, kind="radio") if is_stream(uri)
                        else self._episodes.apply(shown, uri))
            if g.queue_position is not None:
                self._resume[group_id] = g.queue_position
            g.queue_position, g.position_s, g.playback = None, 0, "playing"
            self._publish()
            return
        if g.queue_position is None and g.source and mode != "end":
            g.queue_position = self._resume.get(group_id)
            if g.queue_position is not None:
                g.queue_position = min(g.queue_position, len(g.queue) - 1)
        if mode in ("play_now", "replace"):
            g.source = None
        if mode == "replace":
            self._resume.pop(group_id, None)
            g.queue = [track]
            g.queue_position = 0
            g.playback = "playing"
        elif mode == "end":
            g.queue.append(track)
        else:
            at = 0 if g.queue_position is None else g.queue_position + 1
            g.queue.insert(at, track)
            if mode == "play_now":
                g.queue_position = at
                g.playback = "playing"
        self._publish()
        self._queue_changed(group_id)

    async def queue_remove(self, group_id: str, position: int) -> None:
        g = self._cmd(group_id)
        self._check_pos(g, position)
        del g.queue[position]
        self._resume.removed(group_id, position, position + 1)
        self._publish()
        self._queue_changed(group_id)

    async def queue_move(self, group_id: str, from_position: int, to_position: int) -> None:
        g = self._cmd(group_id)
        self._check_pos(g, from_position)
        self._check_pos(g, to_position)
        g.queue.insert(to_position, g.queue.pop(from_position))
        self._resume.moved(group_id, from_position, to_position)
        self._publish()
        self._queue_changed(group_id)

    async def queue_clear(self, group_id: str) -> None:
        g = self._cmd(group_id)
        g.queue, g.queue_position = [], None
        g.playback = g.playback if g.source else "stopped"
        self._resume.pop(group_id, None)
        self._publish()
        self._queue_changed(group_id)

    async def queue_play(self, group_id: str, position: int) -> None:
        g = self._cmd(group_id)
        self._check_pos(g, position)
        g.source = None
        g.queue_position, g.playback = position, "playing"
        self._publish()

    async def queue_remove_range(self, group_id: str, start: int, end: int) -> None:
        g = self._cmd(group_id)
        del g.queue[start:end]
        if g.queue_position is not None and g.queue_position >= end:
            g.queue_position -= end - start  # the speaker keeps playing the same song
        self._resume.removed(group_id, start, end)
        self._publish()
        self._queue_changed(group_id)

    async def queue_extend(self, group_id: str, items: list[tuple[str, str | None]]) -> None:
        self._cmd(group_id).queue.extend(_track(uri) for uri, _ in items)
        self._publish()
        self._queue_changed(group_id)

    async def _is_episode_if_known(self, uri: str) -> bool:
        try:
            return await self.is_episode(uri)
        except RoomEncoreError:  # queueing keeps what is there
            return False

    async def resume_queue(self, group_id: str) -> None:
        g = self._cmd(group_id)
        if g.source is None:
            return  # already on the queue
        if not g.queue:
            raise InvalidRequest("the queue is empty")
        await self.queue_play(group_id, min(self._resume.get(group_id, 0), len(g.queue) - 1))

    def _direct_source(self, group_id: str, address: str) -> None:
        g = self._group(group_id)
        if g.queue_position is not None:
            self._resume[group_id] = g.queue_position
        g.source = self.direct.mask(replace(_track(address), duration_s=None), address)
        g.queue_position, g.position_s, g.playback = None, 0, "playing"
        self._publish()

    async def is_episode(self, uri: str) -> bool:
        episode = await self.episode_for_uri(uri) if self.episode_for_uri else None
        if episode:
            self._episodes.remember(uri, episode)
        return episode is not None

    # --- library ---
    async def get_favorites(self) -> list[MediaItem]:
        self._check_fail()
        return list(self.favorites)

    async def get_playlists(self) -> list[MediaItem]:
        self._check_fail()
        return [MediaItem(id=pid, title=title, subtitle=None, art_url=None, kind="playlist",
                          service="Sonos", uri=pid, metadata=None)
                for pid, (title, _) in self.playlists.items()]

    async def get_playlist_items(self, playlist_id: str, offset: int,
                                 limit: int) -> tuple[list[MediaItem], int]:
        self._check_fail()
        items = self._playlist(playlist_id)[1]
        return items[offset:offset + limit], len(items)

    async def create_playlist(self, title: str) -> str:
        self._check_fail()
        n = 1 + max((int(p.split(":")[1]) for p in self.playlists), default=0)
        self.playlists[f"SQ:{n}"] = (title, [])
        self._bump(f"SQ:{n}")
        return f"SQ:{n}"

    async def add_to_playlist(self, playlist_id: str, uri: str, metadata: str | None) -> None:
        self._check_fail()
        items = self._playlist(playlist_id)[1]
        items.append(MediaItem(id=uri, title=uri, subtitle=None, art_url=None, kind="track",
                               service="Sonos", uri=uri, metadata=metadata))
        self._bump(playlist_id)

    async def get_recents(self) -> list[MediaItem]:
        self._check_fail()
        return list(self.recents)

    async def get_playlist_update_id(self, playlist_id: str) -> int:
        self._check_fail()
        self._playlist(playlist_id)
        return self._update_ids.get(playlist_id, 0)

    async def remove_from_playlist(self, playlist_id: str, positions: list[int],
                                   update_id: int) -> None:
        items = self._edit(playlist_id, update_id, ("remove", playlist_id, positions, update_id))
        for pos in sorted(set(positions), reverse=True):
            del items[pos]
        self._bump(playlist_id)

    async def reorder_playlist(self, playlist_id: str, from_positions: list[int],
                               to_positions: list[int], update_id: int) -> None:
        items = self._edit(playlist_id, update_id,
                           ("reorder", playlist_id, from_positions, to_positions, update_id))
        for src, dst in zip(from_positions, to_positions, strict=True):
            items.insert(dst, items.pop(src))
        self._bump(playlist_id)

    async def rename_playlist(self, playlist_id: str, title: str) -> None:
        self._check_fail()
        self.playlists[playlist_id] = (title, self._playlist(playlist_id)[1])
        self._bump(playlist_id)

    async def delete_playlist(self, playlist_id: str) -> None:
        self._check_fail()
        self._playlist(playlist_id)
        del self.playlists[playlist_id]

    async def queue_item_didl(self, group_id: str, position: int) -> tuple[str, str]:
        g = self._cmd(group_id)
        self._check_pos(g, position)
        uri = g.queue[position].uri
        return uri, f"<didl:{uri}>"

    # --- internals ---
    def _bump(self, playlist_id: str) -> None:
        self._update_ids[playlist_id] = self._update_ids.get(playlist_id, 0) + 1

    def _edit(self, playlist_id: str, update_id: int, call: tuple) -> list[MediaItem]:
        self._check_fail()
        items = self._playlist(playlist_id)[1]
        self.playlist_calls.append(call)
        if update_id != self._update_ids.get(playlist_id, 0):
            raise PlaylistChanged("playlist changed; reload and retry")
        return items

    def _playlist(self, playlist_id: str) -> tuple[str, list[MediaItem]]:
        if playlist_id not in self.playlists:
            raise NotFound(f"playlist {playlist_id} not found")
        return self.playlists[playlist_id]

    def _check_fail(self) -> None:
        if self._fail is not None:
            exc, self._fail = self._fail, None
            raise exc

    def _cmd(self, group_id: str) -> _Group:
        self._check_fail()
        return self._group(group_id)

    def _group(self, group_id: str) -> _Group:
        if group_id not in self._groups:
            raise NotFound(f"group {group_id} not found")
        return self._groups[group_id]

    def _speaker(self, speaker_id: str) -> _Speaker:
        if speaker_id not in self._speakers:
            raise NotFound(f"speaker {speaker_id} not found")
        return self._speakers[speaker_id]

    @staticmethod
    def _check_pos(g: _Group, position: int) -> None:
        if not 0 <= position < len(g.queue):
            raise InvalidRequest(f"position {position} out of range (queue has {len(g.queue)})")

    def _detach(self, speaker_id: str) -> None:
        """Remove a speaker from whatever group it is in; remaining members keep a group."""
        for gid, g in list(self._groups.items()):
            if speaker_id in g.members:
                g.members.remove(speaker_id)
                if gid == speaker_id:
                    del self._groups[gid]
                    if g.members:
                        g.queue, g.queue_position = [], None
                        self._groups[g.members[0]] = g

    def _queue_changed(self, group_id: str) -> None:
        if self._store:
            self._store.queue_changed(group_id)

    def _publish(self) -> None:
        if not self._store:
            return
        old = self._store.snapshot().groups
        speakers, groups = {}, {}
        for gid, g in self._groups.items():
            for rid in g.members:
                r = self._speakers[rid]
                speakers[rid] = Speaker(rid, r.name, "Fake", "127.0.0.1", r.available, r.volume,
                                  r.muted, gid, r.bass, r.treble, r.loudness, r.eq_supported,
                                  r.sub_gain, r.surround_tv, r.surround_music)
            current = g.source or (g.queue[g.queue_position] if g.queue_position is not None and \
                g.queue_position < len(g.queue) else None)
            vols = [self._speakers[m].volume for m in g.members]
            prev = old.get(gid)
            groups[gid] = Group(
                id=gid, coordinator_id=gid, member_ids=tuple(g.members),
                name=group_name(self._speakers[gid].name, len(g.members)), playback=g.playback,
                volume=round(sum(vols) / len(vols)), muted=all(self._speakers[m].muted
                                                               for m in g.members),
                track=current, position_s=g.position_s, position_at=None,
                queue_position=g.queue_position,
                queue_version=prev.queue_version if prev else 0,
                shuffle=g.shuffle, repeat=g.repeat, crossfade=g.crossfade,
                sleep_timer_s=g.sleep_timer_s, sleep_timer_at=g.sleep_timer_at,
                audio_format=g.audio_format or (for_track(current.uri, None) if current else None))
            groups[gid] = remember(self._resume, groups[gid], g.source is not None)
        self._store.replace(speakers, groups)
