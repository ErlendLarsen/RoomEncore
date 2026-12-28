"""Real backend: talks to Sonos speakers on the LAN through SoCo.

State is read from the speakers and pushed into the StateStore. Changes arrive as UPnP
events; any speaker whose subscription fails is polled every `poll_interval_s` instead,
and its subscription is retried on each poll.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import replace
from typing import Any

import requests
import soco
from soco.data_structures import to_didl_string
from soco.exceptions import SoCoException, SoCoUPnPException
from soco.plugins.sharelink import ShareLinkPlugin

from roomencore.config import Settings
from roomencore.errors import InvalidRequest, NotFound, RoomEncoreError, SpeakerError
from roomencore.model import Group, MediaItem, QueueItem, Repeat, Speaker, Track, group_name
from roomencore.music.model import Item
from roomencore.music.streams import is_stream
from roomencore.sonos import library
from roomencore.sonos.backend import EnqueueMode
from roomencore.sonos.direct import DirectSources, without_query
from roomencore.sonos.episodes import Episodes, episode_key
from roomencore.sonos.formats import read_audio_format
from roomencore.sonos.home_theatre import HT, NO_HT, SOCO_NAMES, read_ht
from roomencore.sonos.mapping import (
    map_play_mode,
    map_playback,
    map_track,
    parse_hms,
    play_mode_for,
    reorder_insert_before,
)
from roomencore.sonos.now_playing import describe
from roomencore.sonos.queue_memory import ResumeMemory, remember
from roomencore.sonos.queues import (
    active_queue_id,
    add_to_active_queue,
    browse_queue,
    clear_active_queue,
    current_uri,
    first_added,
    note_queue,
    play_from_active_queue,
    queue_total,
    queue_uris,
    remove_from_active_queue,
    remove_range_from_active_queue,
    reorder_active_queue,
)
from roomencore.sonos.sound import check_eq, check_ht, check_ht_present, check_sleep
from roomencore.state import StateStore

log = logging.getLogger(__name__)

ENQUEUE_TIMEOUT_S = 120  # M0: a 2,166-track playlist took >20 s to enqueue
REDISCOVER_S = 60
ART_RETRY_S = 600  # a station logo that could not be looked up
QUEUE_CHECK_S = 0.5  # queue events within this are answered by one read of the queue
SOUND_POLL_S = 60  # EQ, crossfade and sleep timer raise no usable events
UPNP_UNSUPPORTED = {"401", "402"}  # invalid action / invalid args: no tone controls
EVENT_GRACE_S = 5.0  # Sonos sends an initial NOTIFY right after SUBSCRIBE
SPEAKER_ERRORS = (SoCoException, requests.RequestException, OSError)

SoCoSpeaker = Any  # soco.SoCo, or a stand-in with the same attributes in tests
Subscribe = Callable[[SoCoSpeaker, Callable[[Any], None], Callable[[Exception], None]],
                     Awaitable[list[Any]]]


def _default_discover() -> set[SoCoSpeaker]:
    return soco.discover(timeout=5) or set()


async def _default_subscribe(player: SoCoSpeaker, on_event: Callable[[Any], None],
                             on_fail: Callable[[Exception], None]) -> list[Any]:
    subs = []
    for service in (player.avTransport, player.renderingControl,
                    player.zoneGroupTopology, player.contentDirectory):
        sub = await service.subscribe(auto_renew=True)
        sub.callback = on_event
        sub.auto_renew_fail = on_fail
        subs.append(sub)
    return subs


class SocoBackend:
    def __init__(self, settings: Settings,
                 discover: Callable[[], Iterable[SoCoSpeaker]] | None = None,
                 subscribe: Subscribe | None = None) -> None:
        self._settings = settings
        self._discover = discover or _default_discover
        self._subscribe = subscribe or _default_subscribe
        self._store: StateStore | None = None
        self._speakers: dict[str, SoCoSpeaker] = {}
        self._subs: dict[str, list[Any]] = {}
        self._polling: set[str] = set()
        self._queue_sizes: dict[str, int | None] = {}  # None: edited by us since last read
        self._queue_checks: set[str] = set()  # groups with a queue event waiting to be checked
        # The art of a station whose speaker has none, looked up through the music services.
        self.art_for_uri: Callable[[str], Awaitable[str | None]] | None = None
        self._station_art: dict[str, tuple[str | None, float]] = {}  # uri -> art, when tried
        # The podcast episode behind a speaker uri, looked up through the music services.
        self.episode_for_uri: Callable[[str], Awaitable[Item | None]] | None = None
        self._episodes = Episodes()
        self._episode_tried: dict[str, float] = {}  # sources asked about, when
        self._wanted_episodes: set[str] = set()
        # group -> last queue position, kept across restarts
        self._resume = ResumeMemory(settings.data_dir / "resume-positions.json")
        # for uris the speakers refuse
        self.direct = DirectSources(settings.data_dir / "direct-sources.json")
        self._wanted_art: set[str] = set()
        self._tasks: list[asyncio.Task] = []
        self._side_tasks: set[asyncio.Task] = set()  # short-lived; removed when done
        self._refresh_pending = False
        self._refresh_lock = asyncio.Lock()
        self._heard_from: set[str] = set()
        # Sound settings are read off the event path; events only merge these cached values.
        self._speaker_eq: dict[str, tuple[int, int, bool, bool]] = {}  # bass, treble, loudness, ok
        self._speaker_ht: dict[str, HT] = {}  # sub/surround levels; missing: none
        self._coordinators: frozenset[str] = frozenset()
        self._group_sound: dict[str, tuple[bool, int | None, float]] = {}  # xfade, sleep, at

    # ---------- lifecycle ----------

    async def start(self, store: StateStore) -> None:
        self._store = store
        if self._subscribe is _default_subscribe:
            soco.config.EVENTS_MODULE = __import__("soco.events_asyncio").events_asyncio
        await self._discover_speakers()
        self._tasks = [asyncio.create_task(self._poll_loop()),
                       asyncio.create_task(self._sound_loop()),
                       asyncio.create_task(self._rediscover_loop())]

    async def stop(self) -> None:
        for task in [*self._tasks, *self._side_tasks]:
            task.cancel()
        for subs in self._subs.values():
            for sub in subs:
                with contextlib.suppress(Exception):
                    await sub.unsubscribe()
        if self._subscribe is _default_subscribe:
            with contextlib.suppress(Exception):
                from soco.events_asyncio import event_listener
                await event_listener.async_stop()
        self._store = None

    async def _discover_speakers(self) -> None:
        found = await asyncio.to_thread(lambda: list(self._discover()))
        for player in found:
            known = self._speakers.get(player.uid)
            if known is None or known.ip_address != player.ip_address:
                for sub in self._subs.pop(player.uid, []):
                    with contextlib.suppress(Exception):
                        await sub.unsubscribe()
                self._speakers[player.uid] = player
                await self._try_subscribe(player)
        # a speaker wrongly marked as having no EQ gets another chance here
        self._speaker_eq = {u: v for u, v in self._speaker_eq.items() if v[3]}
        await asyncio.to_thread(self._read_sound)
        await self._refresh(check_queues=True)  # also records queue-size baselines for polling

    async def _try_subscribe(self, player: SoCoSpeaker) -> None:
        try:
            self._subs[player.uid] = await self._subscribe(
                player, self._on_event, lambda exc, uid=player.uid: self._on_sub_fail(uid, exc))
            self._polling.discard(player.uid)
            self._heard_from.discard(player.uid)
            self._spawn(self._expect_event(player.uid))
        except Exception as exc:  # noqa: BLE001 - any failure means "poll this speaker"
            log.info("Events unavailable for %s (%s); polling", player.player_name, exc)
            self._polling.add(player.uid)

    # ---------- events and polling ----------

    def _spawn(self, coro: Awaitable[None]) -> None:
        task = asyncio.create_task(coro)
        self._side_tasks.add(task)
        task.add_done_callback(self._side_tasks.discard)

    async def _expect_event(self, uid: str) -> None:
        """SUBSCRIBE can succeed while NOTIFYs never arrive (NAT, VLANs): poll instead."""
        await asyncio.sleep(EVENT_GRACE_S)
        if uid not in self._heard_from and uid in self._subs:
            log.info("No events from %s; polling", uid)
            self._polling.add(uid)

    def _on_event(self, event: Any) -> None:
        source = getattr(getattr(getattr(event, "service", None), "soco", None), "uid", None)
        if source:
            self._heard_from.add(source)
        ids = (getattr(event, "variables", {}) or {}).get("container_update_i_ds", "")
        if "Q:" in str(ids):
            uid = getattr(getattr(event, "service", None), "soco", None)
            group_id = self._group_of(getattr(uid, "uid", ""))
            if group_id and group_id not in self._queue_checks:
                self._queue_checks.add(group_id)
                self._spawn(self._check_queue(group_id))
        self._schedule_refresh()

    async def _check_queue(self, group_id: str) -> None:
        """Some sources report queue updates several times a second with nothing queued:
        tell clients only if there is, or was, something in it."""
        await asyncio.sleep(QUEUE_CHECK_S)
        self._queue_checks.discard(group_id)  # an event during the read is checked again
        coord = self._speakers.get(group_id)
        if not self._store or coord is None:
            return
        try:
            total = await asyncio.to_thread(
                lambda: queue_total(coord, active_queue_id(coord)))
        except SPEAKER_ERRORS as exc:
            log.debug("Queue read failed for %s: %s", group_id, exc)
        else:
            if total == 0 and self._queue_sizes.get(group_id) == 0:
                return
            self._queue_sizes[group_id] = total
        self._store.queue_changed(group_id)

    def _queue_edited(self, group_id: str) -> None:
        """Our own edit: tell clients at once. The size is unknown until read again."""
        self._queue_sizes[group_id] = None
        if self._store:
            self._store.queue_changed(group_id)

    def _on_sub_fail(self, uid: str, exc: Exception) -> None:
        log.info("Subscription renewal failed for %s (%s); polling", uid, exc)
        self._subs.pop(uid, None)
        self._polling.add(uid)

    def _schedule_refresh(self) -> None:
        if self._refresh_pending:
            return
        self._refresh_pending = True

        async def later() -> None:
            await asyncio.sleep(0.1)  # coalesce bursts of events
            self._refresh_pending = False
            await self._refresh()

        self._spawn(later())

    async def _poll_loop(self) -> None:
        while True:
            await asyncio.sleep(self._settings.poll_interval_s)
            if not self._polling:
                continue
            try:
                await asyncio.to_thread(self._read_sound)
                await self._refresh(check_queues=True)
                for uid in list(self._polling):
                    if uid in self._speakers:
                        await self._try_subscribe(self._speakers[uid])
            except Exception:  # noqa: BLE001 - keep polling after a bad pass
                log.exception("Poll failed")

    async def _refresh_sound(self) -> None:
        try:
            await asyncio.to_thread(self._read_sound)
            await self._refresh()
        except Exception:  # noqa: BLE001 - a failed read just keeps the cache
            log.exception("Sound settings read failed")

    async def _sound_loop(self) -> None:
        while True:
            await asyncio.sleep(SOUND_POLL_S)
            try:
                await asyncio.to_thread(self._read_sound)
                await self._refresh()
            except Exception:  # noqa: BLE001 - keep running on a bad pass
                log.exception("Sound settings read failed")

    async def _rediscover_loop(self) -> None:
        while True:
            await asyncio.sleep(REDISCOVER_S)
            try:
                await self._discover_speakers()
            except Exception:  # noqa: BLE001 - keep running on a bad discovery pass
                log.exception("Rediscovery failed")

    # ---------- reading state ----------

    async def _refresh(self, check_queues: bool = False) -> None:
        async with self._refresh_lock:  # keep reads in order so older state never wins
            await self._refresh_locked(check_queues)

    async def _refresh_locked(self, check_queues: bool) -> None:
        if not self._store:
            return
        speakers, groups, sizes = await asyncio.to_thread(self._read_household, check_queues)
        previous = self._store.snapshot().groups
        groups = {gid: replace(g, queue_version=previous[gid].queue_version)
                  if gid in previous else g for gid, g in groups.items()}
        self._store.replace(speakers, groups)
        for uri in self._wanted_episodes:
            self._episode_tried[episode_key(uri)] = time.monotonic()
            self._spawn(self._find_episode(uri))
        if self.art_for_uri:
            for uri in self._wanted_art:
                self._station_art[uri] = (None, time.monotonic())
                self._spawn(self._find_station_art(uri))
        coordinators = frozenset(groups)
        if coordinators != self._coordinators:  # regroup: read the new coordinators' sound
            self._coordinators = coordinators
            for gid in [g for g in self._group_sound if g not in coordinators]:
                del self._group_sound[gid]
            if coordinators - self._group_sound.keys():
                self._spawn(self._refresh_sound())
        for gid, size in sizes.items():
            if gid in self._queue_sizes and self._queue_sizes[gid] != size:
                self._store.queue_changed(gid)
            self._queue_sizes[gid] = size

    async def _find_episode(self, uri: str) -> None:
        """A source not started by us (or before a restart): ask its service what it is."""
        try:
            found = await self.is_episode(uri)
        except RoomEncoreError as exc:
            log.debug("Episode lookup failed: %s", type(exc).__name__)
            return
        if found:
            await self._refresh()

    async def _find_station_art(self, uri: str) -> None:
        try:
            art = await self.art_for_uri(uri)
        except Exception:  # noqa: BLE001 - a station without a picture is fine
            log.debug("Station art lookup failed", exc_info=True)
            return
        if art:
            self._station_art[uri] = (art, time.monotonic())
            await self._refresh()

    def _read_household(self, check_queues: bool
                        ) -> tuple[dict[str, Speaker], dict[str, Group], dict[str, int]]:
        old_speakers = self._store.snapshot().speakers if self._store else {}
        speakers: dict[str, Speaker] = {}
        coordinators: dict[str, SoCoSpeaker] = {}
        for uid, spk in list(self._speakers.items()):  # discovery may add concurrently
            try:
                coordinator = spk.group.coordinator if spk.group else None
                if coordinator is None:  # topology mid-update, e.g. during a regroup
                    raise SoCoException("no group coordinator yet")
                info = spk.get_speaker_info()
                speakers[uid] = Speaker(uid, spk.player_name, info.get("model_name", ""),
                                  spk.ip_address, True, int(spk.volume), bool(spk.mute),
                                  coordinator.uid)
                coordinators[coordinator.uid] = coordinator
            except SPEAKER_ERRORS as exc:
                log.debug("Read failed for %s: %s", uid, exc)
                if uid in old_speakers:
                    speakers[uid] = replace(old_speakers[uid], available=False)
        for uid, speaker in speakers.items():
            if uid in self._speaker_eq:
                bass, treble, loudness, ok = self._speaker_eq[uid]
                speakers[uid] = replace(speaker, bass=bass, treble=treble, loudness=loudness,
                                     eq_supported=ok)
            sub, tv, music = self._speaker_ht.get(uid, NO_HT)
            speakers[uid] = replace(speakers[uid], sub_gain=sub, surround_tv=tv,
                                    surround_music=music)
        groups: dict[str, Group] = {}
        sizes: dict[str, int] = {}
        self._wanted_art: set[str] = set()
        self._wanted_episodes = set()
        for gid, coord in coordinators.items():
            if gid not in speakers:  # coordinator not discovered or never read
                continue
            members = tuple([gid, *sorted(m.uid for m in coord.group.members
                                          if m.uid in speakers and m.uid != gid)])
            try:
                group, wanted = self._read_group(coord, members, speakers)
                if wanted:
                    art, tried = self._station_art.get(wanted, (None, float("-inf")))
                    if art:
                        group = replace(group, track=replace(group.track, art_url=art))
                    elif time.monotonic() - tried >= ART_RETRY_S:
                        self._wanted_art.add(wanted)
                masked, source = None, ""
                if group.track:
                    source = current_uri(coord)
                    note_queue(coord, source)
                    masked = self.direct.mask(group.track, source)
                    if masked:
                        group, wanted = replace(group, track=masked), None
                if group.track and not masked:
                    group = replace(group, track=without_query(group.track))
                if group.track:
                    episode = self._episodes.apply(group.track, source)
                    if episode:  # as a source it is never radio
                        group, wanted = replace(group, track=episode), None
                    elif group.track.kind is None:
                        self._want_episode(source)
                outside = bool(masked) or self._outside_queue(source, group.track)
                group = remember(self._resume, group, outside)
                groups[gid] = group
                if gid in self._group_sound:
                    crossfade, sleep_s, read_at = self._group_sound[gid]
                    groups[gid] = replace(
                        groups[gid], crossfade=crossfade, sleep_timer_s=sleep_s,
                        sleep_timer_at=read_at if sleep_s is not None else None)
                if check_queues:
                    sizes[gid] = queue_total(coord, active_queue_id(coord))
            except SPEAKER_ERRORS as exc:
                log.debug("Group read failed for %s: %s", gid, exc)
                speakers[gid] = replace(speakers[gid], available=False)
        return speakers, groups, sizes

    def _want_episode(self, source: str) -> None:
        if not self.episode_for_uri or "sid=" not in source or is_stream(source) \
                or source.startswith(("x-rincon-queue:", "x-rincon-cpcontainer:")):
            return
        tried = self._episode_tried.get(episode_key(source), float("-inf"))
        if time.monotonic() - tried >= ART_RETRY_S:
            self._wanted_episodes.add(source)

    @staticmethod
    def _outside_queue(source: str, track: Track | None) -> bool:
        """A station, or an episode that is the source itself rather than a queue entry."""
        if track is None or track.kind is None:
            return False
        return track.kind == "radio" or not source.startswith("x-rincon-queue:")

    def _read_ht(self, uid: str, spk: SoCoSpeaker) -> None:
        """Sub/surround levels; a failure keeps what we had and never marks EQ unsupported."""
        try:
            self._speaker_ht[uid] = read_ht(spk)
        except Exception as exc:  # noqa: BLE001 - optional levels must not break the EQ read
            log.debug("Home theatre read failed for %s: %s", uid, exc)

    def _read_sound(self) -> None:
        """Read EQ per speaker and crossfade/sleep timer per coordinator into the caches.
        Blocking; call off the event loop. Never part of an event-driven refresh."""
        coordinators: dict[str, SoCoSpeaker] = {}
        for uid, spk in list(self._speakers.items()):
            old = self._speaker_eq.get(uid, (0, 0, True, True))
            try:
                coordinator = spk.group.coordinator if spk.group else None
                if coordinator is not None:
                    coordinators[coordinator.uid] = coordinator
                if old[3]:  # skip speakers already known not to have tone controls
                    self._speaker_eq[uid] = (int(spk.bass), int(spk.treble), bool(spk.loudness),
                                          True)
                    self._read_ht(uid, spk)
            except SoCoUPnPException as exc:
                if str(exc.error_code) in UPNP_UNSUPPORTED:
                    log.info("No EQ on %s (%s)", uid, exc)
                    self._speaker_eq[uid] = (old[0], old[1], old[2], False)
                else:  # transient fault: keep what we had
                    log.debug("EQ read failed for %s: %s", uid, exc)
            except SPEAKER_ERRORS as exc:
                log.debug("EQ read failed for %s: %s", uid, exc)
            except Exception:  # noqa: BLE001 - one bad speaker must not stop the rest
                log.warning("Unexpected EQ read error for %s", uid, exc_info=True)
        for gid, coord in coordinators.items():
            try:
                sleep_s = coord.get_sleep_timer()
                self._group_sound[gid] = (bool(coord.cross_fade),
                                          int(sleep_s) if sleep_s else None, time.time())
            except SPEAKER_ERRORS as exc:
                log.debug("Sound read failed for %s: %s", gid, exc)
            except Exception:  # noqa: BLE001
                log.warning("Unexpected sound read error for %s", gid, exc_info=True)

    @staticmethod
    def _read_group(coord: SoCoSpeaker, members: tuple[str, ...],
                    speakers: dict[str, Speaker]) -> tuple[Group, str | None]:
        """The group, and the media uri of a station that still needs a logo."""
        transport = coord.get_current_transport_info()
        info = coord.get_current_track_info()
        track, art_wanted = describe(map_track(info, coord.ip_address), info, coord)
        shuffle, repeat = map_play_mode(coord.play_mode)
        position = info.get("playlist_position", "")
        member_speakers = [speakers[m] for m in members]
        group = Group(
            id=coord.uid, coordinator_id=coord.uid, member_ids=members,
            name=group_name(speakers[coord.uid].name, len(members)),
            playback=map_playback(transport.get("current_transport_state", "")),
            volume=round(sum(r.volume for r in member_speakers) / len(member_speakers)),
            muted=all(r.muted for r in member_speakers),
            track=track,
            position_s=parse_hms(info.get("position")), position_at=time.time(),
            queue_position=int(position) - 1 if str(position).isdigit() and int(position) > 0
            else None,
            queue_version=0, shuffle=shuffle, repeat=repeat,
            audio_format=read_audio_format(coord, info))
        return group, art_wanted

    # ---------- helpers ----------

    def any_speaker(self) -> SoCoSpeaker | None:
        """First available coordinator speaker, for service calls that need a device."""
        if not self._store:
            return None
        state = self._store.snapshot()
        for gid in state.groups:
            speaker = state.speakers.get(gid)
            if speaker and speaker.available and gid in self._speakers:
                return self._speakers[gid]
        return None

    def _group_of(self, speaker_id: str) -> str | None:
        speaker = self._store.snapshot().speakers.get(speaker_id) if self._store else None
        return speaker.group_id if speaker else None

    def _coordinator(self, group_id: str) -> SoCoSpeaker:
        if not self._store or group_id not in self._store.snapshot().groups:
            raise NotFound(f"group {group_id} not found")
        return self._speakers[group_id]

    def _speaker(self, speaker_id: str) -> SoCoSpeaker:
        if speaker_id not in self._speakers:
            raise NotFound(f"speaker {speaker_id} not found")
        return self._speakers[speaker_id]

    def _mark_unavailable(self, speaker_id: str) -> None:
        if not self._store:
            return
        speaker = self._store.snapshot().speakers.get(speaker_id)
        if speaker and speaker.available:
            self._store.update_speaker(replace(speaker, available=False))

    async def _run(self, speaker_id: str, fn: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
        try:
            return await asyncio.to_thread(fn, *args, **kwargs)
        except SPEAKER_ERRORS as exc:
            if not isinstance(exc, SoCoUPnPException):  # a UPnP fault means it answered
                self._mark_unavailable(speaker_id)
            raise SpeakerError(str(exc) or type(exc).__name__) from exc

    async def _group_cmd(self, group_id: str, fn: Callable[[SoCoSpeaker], Any]) -> Any:
        coord = self._coordinator(group_id)
        result = await self._run(group_id, fn, coord)
        await self._refresh()
        return result

    # ---------- transport and volume ----------

    async def play(self, group_id: str) -> None:
        await self._group_cmd(group_id, lambda c: c.play())

    async def pause(self, group_id: str) -> None:
        await self._group_cmd(group_id, lambda c: c.pause())

    async def next(self, group_id: str) -> None:
        await self._group_cmd(group_id, lambda c: c.next())

    async def previous(self, group_id: str) -> None:
        await self._group_cmd(group_id, lambda c: c.previous())

    async def seek(self, group_id: str, position_s: int) -> None:
        h, rest = divmod(position_s, 3600)
        stamp = f"{h}:{rest // 60:02d}:{rest % 60:02d}"
        await self._group_cmd(group_id, lambda c: c.seek(stamp))

    async def set_group_volume(self, group_id: str, volume: int) -> None:
        await self._group_cmd(group_id, lambda c: setattr(c.group, "volume", volume))

    async def set_speaker_volume(self, speaker_id: str, volume: int) -> None:
        await self._run(speaker_id, setattr, self._speaker(speaker_id), "volume", volume)
        await self._refresh()

    async def set_speaker_mute(self, speaker_id: str, muted: bool) -> None:
        await self._run(speaker_id, setattr, self._speaker(speaker_id), "mute", muted)
        await self._refresh()

    async def set_play_mode(self, group_id: str, shuffle: bool | None,
                            repeat: Repeat | None) -> None:
        current = self._store.snapshot().groups.get(group_id) if self._store else None
        if current is None:
            raise NotFound(f"group {group_id} not found")
        mode = play_mode_for(current.shuffle if shuffle is None else shuffle,
                             current.repeat if repeat is None else repeat)
        await self._group_cmd(group_id, lambda c: setattr(c, "play_mode", mode))

    # ---------- sound settings ----------

    async def set_crossfade(self, group_id: str, on: bool) -> None:
        coord = self._coordinator(group_id)
        await self._run(group_id, setattr, coord, "cross_fade", on)
        _, sleep_s, at = self._group_sound.get(group_id, (on, None, time.time()))
        self._group_sound[group_id] = (on, sleep_s, at)
        await self._refresh()

    async def set_sleep_timer(self, group_id: str, seconds: int | None) -> None:
        coord = self._coordinator(group_id)
        wanted = check_sleep(seconds)
        await self._run(group_id, coord.set_sleep_timer, wanted)
        crossfade = self._group_sound.get(group_id, (False, None, 0.0))[0]
        self._group_sound[group_id] = (crossfade, wanted, time.time())
        await self._refresh()

    async def set_speaker_eq(self, speaker_id: str, bass: int | None = None,
                          treble: int | None = None, loudness: bool | None = None,
                          sub_gain: int | None = None, surround_tv: int | None = None,
                          surround_music: int | None = None) -> None:
        player = self._speaker(speaker_id)
        check_eq(bass, treble)
        check_ht(sub_gain, surround_tv, surround_music)
        cur = self._speaker_eq.get(speaker_id, (0, 0, True, True))
        if not cur[3]:
            raise InvalidRequest(f"{player.player_name} does not support EQ")
        ht = self._speaker_ht.get(speaker_id, NO_HT)
        check_ht_present(player.player_name, ht[0] is not None, ht[1] is not None,
                         sub_gain, surround_tv, surround_music)
        wanted = {"bass": bass, "treble": treble, "loudness": loudness,
                  SOCO_NAMES["sub_gain"]: sub_gain, SOCO_NAMES["surround_tv"]: surround_tv,
                  SOCO_NAMES["surround_music"]: surround_music}

        def apply() -> None:
            for name, value in wanted.items():
                if value is not None:
                    setattr(player, name, value)

        await self._run(speaker_id, apply)
        self._speaker_eq[speaker_id] = (cur[0] if bass is None else bass,
                                  cur[1] if treble is None else treble,
                                  cur[2] if loudness is None else loudness, True)
        self._speaker_ht[speaker_id] = (ht[0] if sub_gain is None else sub_gain,
                                  ht[1] if surround_tv is None else surround_tv,
                                  ht[2] if surround_music is None else surround_music)
        await self._refresh()

    # ---------- grouping ----------

    async def regroup(self, coordinator_id: str, member_ids: list[str]) -> str:
        coord = self._speaker(coordinator_id)
        wanted = [m for m in dict.fromkeys(member_ids) if m != coordinator_id]
        speakers = [self._speaker(m) for m in wanted]
        await self._refresh_topology(coord)  # decide on live membership, not the cache
        snap = self._store.snapshot() if self._store else None
        speaker = snap.speakers.get(coordinator_id) if snap else None
        current = snap.groups.get(speaker.group_id) if snap and speaker else None
        old = current.coordinator_id if current else None
        # The leading speaker was unticked: hand it the music instead of breaking the group up.
        handover = old is not None and old != coordinator_id and old not in wanted
        dropped = [m for m in (current.member_ids if current else ())
                   if m not in (coordinator_id, old if handover else None) and m not in wanted]

        def apply() -> None:
            if handover:
                self._speakers[old].avTransport.DelegateGroupCoordinationTo([
                    ("InstanceID", 0), ("NewCoordinator", coordinator_id), ("RejoinGroup", False)])
                state = getattr(coord, "zone_group_state", None)
                if state is not None:
                    state.poll(coord)
            elif coord.group.coordinator.uid != coordinator_id:
                coord.unjoin()
            for uid in dropped:
                self._speakers[uid].unjoin()
            for spk in speakers:
                if spk.group.coordinator.uid != coordinator_id:
                    spk.join(coord)

        await self._run(coordinator_id, apply)
        await self._refresh_topology(coord)
        return coordinator_id

    async def ungroup(self, speaker_id: str) -> None:
        player = self._speaker(speaker_id)
        await self._run(speaker_id, player.unjoin)
        await self._refresh_topology(player)

    async def _refresh_topology(self, player: SoCoSpeaker) -> None:
        """SoCo caches group membership; force a fresh read after grouping commands."""
        state = getattr(player, "zone_group_state", None)
        if state is not None:
            await self._run(player.uid, state.poll, player)
        await self._refresh()

    # ---------- queue ----------

    async def get_queue(self, group_id: str, offset: int,
                        limit: int) -> tuple[list[QueueItem], int]:
        coord = self._coordinator(group_id)
        queue, total = await self._run(
            group_id, lambda: browse_queue(coord, active_queue_id(coord), offset, limit))
        return [QueueItem(offset + i, _queue_track(item)) for i, item in enumerate(queue)], total

    async def enqueue(self, group_id: str, uri: str, metadata: str | None,
                      mode: EnqueueMode) -> None:
        coord = self._coordinator(group_id)
        async def direct(address: str, didl: str) -> None:
            await self._play_source(group_id, coord, address, didl, "play_now")

        episode = False
        if mode == "play_now" and not is_stream(uri):
            try:
                episode = await self.is_episode(uri)
            except RoomEncoreError as exc:  # queueing keeps what is there
                log.warning("Episode lookup failed, queueing instead: %s", type(exc).__name__)
        if is_stream(uri) or episode:
            try:
                await self._play_source(group_id, coord, uri, metadata, mode)
            except SpeakerError as exc:
                await self.direct.instead_of(uri, exc, mode, direct)
            return
        group = self._store.snapshot().groups[group_id] if self._store else None
        current = group.queue_position if group else None
        shuffled = bool(group and group.shuffle)
        resume = group.resume_position if group and current is None else None
        # SoCo/UPnP positions are 1-based; 0 means "append at the end".
        position = 0 if mode in ("end", "replace") else (current + 2 if current is not None
                                                         else 1)

        def apply() -> None:
            nonlocal position
            # Writes go to the queue that is playing, even another app's private one.
            old = 0
            if mode == "replace":  # add first: a refused item must leave the queue as it was
                old = queue_total(coord, active_queue_id(coord))
                position = 0
            elif resume is not None and mode != "end":  # after the remembered track
                total = queue_total(coord, active_queue_id(coord))
                position = min(resume + 2, total + 1)
            # With shuffle on the reply's track number is not the queue row, so read the queue.
            before = (queue_uris(coord, active_queue_id(coord))
                      if shuffled and mode == "play_now" else None)
            first = _add_to_queue(coord, uri, metadata, position)
            if before is not None:
                added = first_added(before, queue_uris(coord, active_queue_id(coord)))
                if added is not None:
                    first = added + 1
            if mode == "replace":
                if old:
                    remove_range_from_active_queue(coord, 0, old)
                self._resume.pop(group_id, None)
                first = 1
            if mode in ("play_now", "replace"):
                play_from_active_queue(coord, first - 1)

        try:
            await self._run(group_id, apply)
        except SpeakerError as exc:
            await self.direct.instead_of(uri, exc, mode, direct)
            return
        self._queue_edited(group_id)
        await self._refresh()

    async def is_episode(self, uri: str) -> bool:
        """A podcast episode, which plays as the source and leaves the queue alone."""
        episode = await self.episode_for_uri(uri) if self.episode_for_uri else None
        if episode:
            self._episodes.remember(uri, episode)
        return episode is not None

    async def _play_source(self, group_id: str, coord: SoCoSpeaker, uri: str,
                           metadata: str | None, mode: EnqueueMode) -> None:
        """A stream or episode replaces the transport source; the queue (even a private one)
        is left alone. Streams cannot be queued."""
        if mode != "play_now":
            raise InvalidRequest("a radio station can only be played now, not queued")
        def switch() -> None:
            note_queue(coord, current_uri(coord))  # the way back
            coord.play_uri(uri, metadata or "")

        await self._run(group_id, switch)
        await self._refresh()

    async def resume_queue(self, group_id: str) -> None:
        coord = self._coordinator(group_id)
        position = self._resume.get(group_id, 0)

        def apply() -> None:
            if current_uri(coord).startswith("x-rincon-queue:"):
                return  # already on the queue
            total = queue_total(coord, active_queue_id(coord))
            if not total:
                raise InvalidRequest("the queue is empty")
            play_from_active_queue(coord, min(position, total - 1))

        await self._run(group_id, apply)
        await self._refresh()

    async def queue_item_didl(self, group_id: str, position: int) -> tuple[str, str]:
        coord = self._coordinator(group_id)
        if position < 0:
            raise InvalidRequest(f"position {position} out of range")
        items, total = await self._run(
            group_id, lambda: browse_queue(coord, active_queue_id(coord), position, 1))
        if not items:
            raise InvalidRequest(f"position {position} out of range (queue has {total})")
        return items[0].get_uri(), to_didl_string(items[0])

    async def _checked_queue_cmd(self, group_id: str, positions: list[int],
                                 fn: Callable[[SoCoSpeaker], Any]) -> None:
        coord = self._coordinator(group_id)
        size = await self._run(group_id, lambda: queue_total(coord, active_queue_id(coord)))
        for p in positions:
            if not 0 <= p < size:
                raise InvalidRequest(f"position {p} out of range (queue has {size})")
        await self._run(group_id, fn, coord)
        self._queue_edited(group_id)
        await self._refresh()

    async def queue_remove(self, group_id: str, position: int) -> None:
        await self._checked_queue_cmd(group_id, [position],
                                      lambda c: remove_from_active_queue(c, position))
        self._resume.removed(group_id, position, position + 1)

    async def queue_move(self, group_id: str, from_position: int, to_position: int) -> None:
        before = reorder_insert_before(from_position, to_position)
        await self._checked_queue_cmd(group_id, [from_position, to_position],
                                      lambda c: reorder_active_queue(c, from_position, before))
        self._resume.moved(group_id, from_position, to_position)

    async def queue_clear(self, group_id: str) -> None:
        self._resume.pop(group_id, None)
        await self._checked_queue_cmd(group_id, [], clear_active_queue)

    async def queue_play(self, group_id: str, position: int) -> None:
        await self._checked_queue_cmd(group_id, [position],
                                      lambda c: play_from_active_queue(c, position))

    async def queue_remove_range(self, group_id: str, start: int, end: int) -> None:
        await self._checked_queue_cmd(group_id, [],
                                      lambda c: remove_range_from_active_queue(c, start, end))
        self._resume.removed(group_id, start, end)

    async def queue_extend(self, group_id: str, items: list[tuple[str, str | None]]) -> None:
        coord = self._coordinator(group_id)

        def apply() -> None:
            for uri, metadata in items:
                _add_to_queue(coord, uri, metadata, 0)

        try:
            await self._run(group_id, apply)
        finally:  # a failure part way still changed the queue
            self._queue_edited(group_id)
        await self._refresh()

    # ---------- Sonos library (household-wide, any speaker answers) ----------

    async def _library(self, fn: Callable[..., Any], *args: Any) -> Any:
        player = self.any_speaker()
        if player is None:
            raise SpeakerError("no speaker available")
        return await self._run(player.uid, fn, player, *args)

    async def get_favorites(self) -> list[MediaItem]:
        return await self._library(library.favorites)

    async def get_playlists(self) -> list[MediaItem]:
        return await self._library(library.playlists)

    async def get_playlist_items(self, playlist_id: str, offset: int,
                                 limit: int) -> tuple[list[MediaItem], int]:
        return await self._library(library.playlist_items, playlist_id, offset, limit)

    async def create_playlist(self, title: str) -> str:
        return await self._library(library.create_playlist, title)

    async def add_to_playlist(self, playlist_id: str, uri: str, metadata: str | None) -> None:
        await self._library(library.add_to_playlist, playlist_id, uri, metadata)

    async def get_recents(self) -> list[MediaItem]:
        return []

    async def get_playlist_update_id(self, playlist_id: str) -> int:
        return await self._library(library.update_id, playlist_id)

    async def remove_from_playlist(self, playlist_id: str, positions: list[int],
                                   update_id: int) -> None:
        await self._library(library.remove_from_playlist, playlist_id, positions, update_id)

    async def reorder_playlist(self, playlist_id: str, from_positions: list[int],
                               to_positions: list[int], update_id: int) -> None:
        await self._library(library.reorder_playlist, playlist_id, from_positions,
                            to_positions, update_id)

    async def rename_playlist(self, playlist_id: str, title: str) -> None:
        await self._library(library.rename_playlist, playlist_id, title)

    async def delete_playlist(self, playlist_id: str) -> None:
        await self._library(library.delete_playlist, playlist_id)


def _add_to_queue(coord: SoCoSpeaker, uri: str, metadata: str | None, position: int) -> int:
    if ShareLinkPlugin(coord).is_share_link(uri):
        uri, metadata = library.share_link_didl(coord, uri)
    return add_to_active_queue(coord, uri, metadata or "", position, timeout=ENQUEUE_TIMEOUT_S)


def _queue_track(item: Any) -> Track:
    resources = getattr(item, "resources", None) or []
    first = resources[0] if resources else None
    return Track(title=getattr(item, "title", "") or "",
                 artist=getattr(item, "creator", None) or None,
                 album=getattr(item, "album", None) or None,
                 art_url=getattr(item, "album_art_uri", None) or None,
                 duration_s=parse_hms(getattr(first, "duration", None)),
                 uri=getattr(first, "uri", None), service=None)
