import asyncio
from types import SimpleNamespace

import pytest
from soco.exceptions import SoCoException

from roomencore.config import Settings
from roomencore.errors import InvalidRequest, SpeakerError
from roomencore.sonos.soco_backend import SocoBackend
from roomencore.state import StateStore


class StubSpeaker:
    """Minimal stand-in for soco.SoCo with the attributes SocoBackend reads."""

    def __init__(self, uid, name, ip):
        self.uid, self.player_name, self.ip_address = uid, name, ip
        self.volume, self.mute, self.play_mode = 20, False, "NORMAL"
        self.queue_size = 0
        self.fail = False
        self.group = SimpleNamespace(coordinator=self, members={self})
        self.media_uri = ""
        self.bass, self.treble, self.loudness = 0, 0, True
        self.cross_fade, self.sleep_left = False, None
        self.sound_reads = []
        self.browsed = []
        self.avTransport = SimpleNamespace(GetMediaInfo=lambda a: {"CurrentURI": self.media_uri})
        self.contentDirectory = SimpleNamespace(Browse=self._browse)

    def _browse(self, args):
        self._check()
        self.browsed.append(dict(args)["ObjectID"])
        return {"Result": "", "TotalMatches": str(self.queue_size)}

    def _check(self):
        if self.fail:
            raise SoCoException("unreachable")

    def get_speaker_info(self, refresh=False):
        self._check()
        return {"model_name": "Stub"}

    def get_current_transport_info(self):
        self._check()
        return {"current_transport_state": "STOPPED"}

    def get_current_track_info(self):
        self._check()
        return {"title": "", "uri": "", "album_art": "", "duration": "", "playlist_position": "0"}

    def play(self):
        self._check()

    def get_sleep_timer(self):
        self.sound_reads.append("get_sleep_timer")
        return self.sleep_left

    def set_sleep_timer(self, seconds):
        self.sleep_left = seconds


async def failing_subscribe(speaker, on_event, on_fail):
    raise SoCoException("no callbacks on this network")


async def start(speakers, poll=0.05):
    store = StateStore()
    backend = SocoBackend(Settings(poll_interval_s=poll), discover=lambda: set(speakers),
                          subscribe=failing_subscribe)
    await backend.start(store)
    return backend, store


async def test_subscription_failure_falls_back_to_polling():
    speaker = StubSpeaker("RINCON_A", "Living Room", "10.0.0.5")
    backend, store = await start([speaker])
    try:
        assert store.snapshot().speakers["RINCON_A"].volume == 20
        speaker.volume = 35
        for _ in range(10):
            await asyncio.sleep(0.05)
            if store.snapshot().speakers["RINCON_A"].volume == 35:
                break
        assert store.snapshot().speakers["RINCON_A"].volume == 35
    finally:
        await backend.stop()


async def test_polling_detects_queue_size_change():
    speaker = StubSpeaker("RINCON_A", "Living Room", "10.0.0.5")
    backend, store = await start([speaker])
    try:
        speaker.queue_size = 5
        for _ in range(10):
            await asyncio.sleep(0.05)
            if store.snapshot().groups["RINCON_A"].queue_version > 0:
                break
        assert store.snapshot().groups["RINCON_A"].queue_version > 0
    finally:
        await backend.stop()


async def test_speaker_exception_maps_to_speaker_error_and_unavailable():
    speaker = StubSpeaker("RINCON_A", "Living Room", "10.0.0.5")
    backend, store = await start([speaker], poll=60)
    try:
        speaker.fail = True
        with pytest.raises(SpeakerError):
            await backend.play("RINCON_A")
        assert store.snapshot().speakers["RINCON_A"].available is False
    finally:
        await backend.stop()


def test_soco_asyncio_events_module_is_importable():
    import importlib

    importlib.import_module("soco.events_asyncio")


class CachedTopologySpeaker(StubSpeaker):
    """Like SoCo: group membership is cached until zone_group_state.poll() refreshes it."""

    topology: dict = {}
    pending: dict = {}

    def __init__(self, uid, name, ip):
        super().__init__(uid, name, ip)
        CachedTopologySpeaker.topology[uid] = uid
        CachedTopologySpeaker.pending[uid] = uid
        speakers = CachedTopologySpeaker.registry
        speakers[uid] = self
        self.zone_group_state = SimpleNamespace(poll=lambda _spk: self._commit())

    registry: dict = {}

    @staticmethod
    def _commit():
        CachedTopologySpeaker.topology.update(CachedTopologySpeaker.pending)

    @property
    def group(self):
        reg, topo = CachedTopologySpeaker.registry, CachedTopologySpeaker.topology
        coord = reg[topo[self.uid]]
        return SimpleNamespace(coordinator=coord,
                               members={s for s in reg.values() if topo[s.uid] == coord.uid})

    @group.setter
    def group(self, _value):
        pass

    def join(self, master):
        CachedTopologySpeaker.pending[self.uid] = master.uid

    def unjoin(self):
        CachedTopologySpeaker.pending[self.uid] = self.uid


async def test_regroup_state_is_fresh_immediately():
    CachedTopologySpeaker.registry, CachedTopologySpeaker.topology = {}, {}
    CachedTopologySpeaker.pending = {}
    a = CachedTopologySpeaker("A", "Living Room", "10.0.0.5")
    b = CachedTopologySpeaker("B", "Kitchen", "10.0.0.6")
    backend, store = await start([a, b], poll=60)
    try:
        await backend.regroup("A", ["B"])
        assert store.snapshot().groups["A"].member_ids == ("A", "B")
        assert "B" not in store.snapshot().groups
    finally:
        await backend.stop()


async def test_regroup_polls_topology_before_deciding():
    # Another app grouped B under A; SoCo's cache and our store still say B is alone.
    CachedTopologySpeaker.registry, CachedTopologySpeaker.topology = {}, {}
    CachedTopologySpeaker.pending = {}
    a = CachedTopologySpeaker("A", "Living Room", "10.0.0.5")
    b = CachedTopologySpeaker("B", "Kitchen", "10.0.0.6")
    backend, store = await start([a, b], poll=60)
    calls = []
    poll = a.zone_group_state.poll
    a.zone_group_state.poll = lambda spk: (calls.append("poll"), poll(spk))
    b.join = lambda master: calls.append("join")
    b.unjoin = lambda: calls.append("unjoin")
    try:
        CachedTopologySpeaker.pending["B"] = "A"
        await backend.regroup("A", ["B"])
        assert calls[0] == "poll" and "join" not in calls and "unjoin" not in calls
        assert store.snapshot().groups["A"].member_ids == ("A", "B")
    finally:
        await backend.stop()


async def test_dropping_the_coordinator_hands_the_music_to_the_speaker_left():
    # Bathroom leads Bathroom + Kitchen; untick Bathroom -> Kitchen keeps playing, Bathroom leaves.
    CachedTopologySpeaker.registry, CachedTopologySpeaker.topology = {}, {}
    CachedTopologySpeaker.pending = {}
    bath = CachedTopologySpeaker("A", "Bathroom", "10.0.0.5")
    kitchen = CachedTopologySpeaker("B", "Kitchen", "10.0.0.6")
    handed = []

    def delegate(args):
        args = dict(args)
        handed.append((args["NewCoordinator"], args["RejoinGroup"]))
        pend = CachedTopologySpeaker.pending
        for uid, coord in list(CachedTopologySpeaker.topology.items()):
            if coord == "A":
                pend[uid] = args["NewCoordinator"]
        pend["A"] = "A"

    bath.avTransport.DelegateGroupCoordinationTo = delegate
    backend, store = await start([bath, kitchen], poll=60)
    try:
        await backend.regroup("A", ["B"])
        assert store.snapshot().groups["A"].member_ids == ("A", "B")
        assert await backend.regroup("B", []) == "B"
        assert handed == [("B", False)]
        groups = store.snapshot().groups
        assert groups["B"].member_ids == ("B",) and groups["A"].member_ids == ("A",)
    finally:
        await backend.stop()


async def test_refresh_tolerates_discovery_adding_speakers_mid_read():
    a = StubSpeaker("A", "Living Room", "10.0.0.5")
    backend, store = await start([a], poll=60)
    late = StubSpeaker("C", "Bathroom", "10.0.0.7")
    original = a.get_speaker_info

    def info_while_discovering(refresh=False):
        backend._speakers.setdefault("C", late)  # discovery runs on the loop meanwhile
        return original(refresh)

    a.get_speaker_info = info_while_discovering
    try:
        await backend._refresh()
        assert "A" in store.snapshot().speakers
    finally:
        await backend.stop()


# ---------- final-review fixes ----------

from soco.exceptions import SoCoUPnPException  # noqa: E402

import roomencore.sonos.soco_backend as sb  # noqa: E402
from roomencore.errors import NotFound  # noqa: E402


async def test_play_mode_unknown_group_is_not_found():
    backend, _ = await start([StubSpeaker("A", "Living Room", "10.0.0.5")], poll=60)
    try:
        with pytest.raises(NotFound):
            await backend.set_play_mode("NOPE", True, None)
    finally:
        await backend.stop()


async def test_refresh_survives_member_whose_coordinator_is_unreachable():
    a, b = StubSpeaker("A", "Living Room", "10.0.0.5"), StubSpeaker("B", "Kitchen", "10.0.0.6")
    backend, store = await start([a, b], poll=60)
    c = StubSpeaker("C", "Bathroom", "10.0.0.7")  # coordinator not discovered (yet)
    b.group = SimpleNamespace(coordinator=c, members={b, c})
    try:
        await backend._refresh()
        assert store.snapshot().speakers["B"].available is True
    finally:
        await backend.stop()


async def test_poll_loop_survives_a_failed_refresh():
    backend, _ = await start([StubSpeaker("A", "Living Room", "10.0.0.5")], poll=0.01)

    async def boom(check_queues=False):
        raise KeyError("x")

    backend._refresh = boom
    try:
        await asyncio.sleep(0.05)
        assert not backend._tasks[0].done()
    finally:
        await backend.stop()


async def test_silent_subscription_falls_back_to_polling(monkeypatch):
    monkeypatch.setattr(sb, "EVENT_GRACE_S", 0.02)

    async def silent_subscribe(speaker, on_event, on_fail):
        return []

    backend = SocoBackend(Settings(poll_interval_s=60), discover=lambda: {
        StubSpeaker("A", "Living Room", "10.0.0.5")}, subscribe=silent_subscribe)
    await backend.start(StateStore())
    try:
        await asyncio.sleep(0.1)
        assert "A" in backend._polling
    finally:
        await backend.stop()


async def test_refreshes_do_not_run_concurrently():
    import threading
    import time
    a = StubSpeaker("A", "Living Room", "10.0.0.5")
    backend, _ = await start([a], poll=60)
    lock, active, peak = threading.Lock(), [0], [0]
    original = a.get_speaker_info

    def slow_info(refresh=False):
        with lock:
            active[0] += 1
            peak[0] = max(peak[0], active[0])
        time.sleep(0.03)
        with lock:
            active[0] -= 1
        return original(refresh)

    a.get_speaker_info = slow_info
    try:
        await asyncio.gather(backend._refresh(), backend._refresh(), backend._refresh())
        assert peak[0] == 1
    finally:
        await backend.stop()


async def test_upnp_fault_does_not_mark_speaker_unavailable():
    a = StubSpeaker("A", "Living Room", "10.0.0.5")
    backend, store = await start([a], poll=60)

    def bad_play():
        raise SoCoUPnPException("bad uri", "714", "<xml/>")

    a.play = bad_play
    try:
        with pytest.raises(SpeakerError):
            await backend.play("A")
        assert store.snapshot().speakers["A"].available is True
    finally:
        await backend.stop()


async def test_event_refresh_tasks_are_released():
    backend, _ = await start([StubSpeaker("A", "Living Room", "10.0.0.5")], poll=60)
    baseline = len(backend._tasks)
    try:
        for _ in range(3):
            backend._schedule_refresh()
            await asyncio.sleep(0.15)
        assert len(backend._tasks) == baseline
    finally:
        await backend.stop()


async def test_rediscovery_replaces_speaker_whose_ip_changed():
    found = [StubSpeaker("A", "Living Room", "10.0.0.5")]
    backend = SocoBackend(Settings(poll_interval_s=60), discover=lambda: list(found),
                          subscribe=failing_subscribe)
    await backend.start(StateStore())
    try:
        found[0] = StubSpeaker("A", "Living Room", "10.0.0.99")
        await backend._discover_speakers()
        assert backend._speakers["A"].ip_address == "10.0.0.99"
    finally:
        await backend.stop()


async def test_group_read_stamps_position_at():
    import time
    a = StubSpeaker("A", "Living Room", "10.0.0.5")
    a.get_current_track_info = lambda: {"title": "T", "uri": "", "album_art": "",
                                        "duration": "0:03:00", "position": "0:00:10",
                                        "playlist_position": "1"}
    backend, store = await start([a], poll=60)
    try:
        group = store.snapshot().groups["A"]
        assert group.position_s == 10
        assert group.position_at is not None and abs(group.position_at - time.time()) < 5
    finally:
        await backend.stop()


async def test_refresh_survives_speaker_with_no_coordinator_yet():
    a, b = StubSpeaker("A", "Living Room", "10.0.0.5"), StubSpeaker("B", "Kitchen", "10.0.0.6")
    backend, store = await start([a, b], poll=60)
    b.group = SimpleNamespace(coordinator=None, members={b})  # mid-regroup topology
    a.group = None  # SoCo returns None when the speaker is missing from the topology
    try:
        await backend._refresh()
        speakers = store.snapshot().speakers
        assert speakers["A"].available is False and speakers["B"].available is False
    finally:
        await backend.stop()


async def test_queue_reads_the_private_queue_the_speaker_plays():
    a = StubSpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri, a.queue_size = "x-rincon-queue:A#16", 18
    backend, store = await start([a], poll=60)
    try:
        items, total = await backend.get_queue("A", 0, 100)
        assert total == 18 and a.browsed[-1] == "Q:16"
    finally:
        await backend.stop()


async def test_any_speaker_is_first_available_coordinator_or_none():
    a = StubSpeaker("RINCON_A", "Living Room", "10.0.0.5")
    backend, store = await start([a], poll=60)
    try:
        assert backend.any_speaker() is a
        a.fail = True
        with pytest.raises(SpeakerError):
            await backend.play("RINCON_A")  # marks the speaker unavailable
        assert backend.any_speaker() is None
    finally:
        await backend.stop()
    assert SocoBackend(Settings()).any_speaker() is None


# ---------- M3: library and station play ----------

QUEUE_DIDL = ('<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" '
              'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
              'xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
              '<item id="Q:16/4" parentID="Q:16" restricted="true"><dc:title>Song</dc:title>'
              '<upnp:class>object.item.audioItem.musicTrack</upnp:class>'
              '<res protocolInfo="sonos.com-http:*:audio/mp4:*">x-sonos-http:t</res>'
              '</item></DIDL-Lite>')


class LibrarySpeaker(StubSpeaker):
    """Records every speaker call so tests can assert none happened."""

    def __init__(self, uid, name, ip):
        super().__init__(uid, name, ip)
        self.calls = []
        self.avTransport = SimpleNamespace(
            GetMediaInfo=self._media_info, AddURIToQueue=self._add,
            Seek=lambda args: self.calls.append(("Seek", dict(args))),
            Play=lambda args: self.calls.append(("Play", dict(args))))
        self.queue_service = SimpleNamespace(
            AddURI=self._queue_add,
            RemoveAllTracks=lambda args: self.calls.append(("RemoveAllTracks", dict(args))),
            RemoveTrackRange=lambda args: self.calls.append(("RemoveTrackRange", dict(args))))

    def _queue_add(self, args, timeout=None):
        self.calls.append(("AddURI", dict(args)))
        return {"FirstTrackNumberEnqueued": "1"}

    def _media_info(self, args):
        self.calls.append("GetMediaInfo")
        return {"CurrentURI": self.media_uri}

    def _add(self, args, timeout=None):
        self.calls.append("AddURIToQueue")
        return {"FirstTrackNumberEnqueued": "1"}

    def _browse(self, args):
        args = dict(args)
        self.browsed.append(args["ObjectID"])
        if args["ObjectID"] != "Q:16":
            return {"Result": "", "TotalMatches": "0"}
        result = QUEUE_DIDL if args["StartingIndex"] < 5 else ""
        return {"Result": result, "TotalMatches": "5"}

    def play_uri(self, uri="", meta="", **kwargs):
        self.calls.append(("play_uri", uri, meta))

    def clear_queue(self):
        self.calls.append("clear_queue")


async def test_queue_item_didl_reads_the_active_private_queue():
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = "x-rincon-queue:RINCON_C#16"
    backend, _ = await start([a], poll=60)
    try:
        uri, didl = await backend.queue_item_didl("A", 3)
        assert a.browsed[-1] == "Q:16"
        assert uri == "x-sonos-http:t" and "<dc:title>Song</dc:title>" in didl
        with pytest.raises(InvalidRequest):
            await backend.queue_item_didl("A", 7)
        a.calls.clear()
        a.browsed.clear()
        with pytest.raises(InvalidRequest):
            await backend.queue_item_didl("A", -1)
        assert a.calls == [] and a.browsed == []
    finally:
        await backend.stop()


async def test_station_next_is_invalid_without_speaker_calls():
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    backend, _ = await start([a], poll=60)
    a.calls.clear()
    a.browsed.clear()
    try:
        for mode in ("next", "end", "replace"):
            with pytest.raises(InvalidRequest):
                await backend.enqueue("A", "x-sonosapi-stream:s1?sid=254", "<m/>", mode)
        assert a.calls == [] and a.browsed == []
    finally:
        await backend.stop()


async def test_station_play_now_uses_play_uri():
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = "x-rincon-queue:A#16"
    backend, _ = await start([a], poll=60)
    a.calls.clear()
    try:
        await backend.enqueue("A", "x-sonosapi-stream:s1?sid=254", "<m/>", "play_now")
        await backend.enqueue("A", "x-rincon-mp3radio:http://x", None, "play_now")
        plays = [c for c in a.calls if isinstance(c, tuple)]
        assert plays == [("play_uri", "x-sonosapi-stream:s1?sid=254", "<m/>"),
                         ("play_uri", "x-rincon-mp3radio:http://x", "")]
        assert "AddURIToQueue" not in a.calls and "clear_queue" not in a.calls
    finally:
        await backend.stop()


async def test_enqueue_writes_into_the_playing_private_queue():
    # Another app's queue (Q:16) is attached: AddURIToQueue / clear_queue only touch
    # the unattached Q:0, so the track would never play.
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = "x-rincon-queue:RINCON_C#16"
    backend, _ = await start([a], poll=60)
    a.calls.clear()
    try:
        await backend.enqueue("A", "x-sonos-http:t", "<m/>", "end")
        await backend.enqueue("A", "https://open.spotify.com/track/6rqhFgbbKwnb9MLmUQDhG6",
                              None, "replace")
        writes = [c for c in a.calls if isinstance(c, tuple)]
        assert writes[0] == ("AddURI", {"QueueID": 16, "UpdateID": 0,
                                        "EnqueuedURI": "x-sonos-http:t",
                                        "EnqueuedURIMetaData": "<m/>",
                                        "DesiredFirstTrackNumberEnqueued": 0,
                                        "EnqueueAsNext": 0})
        share = writes[1][1]
        assert share["QueueID"] == 16
        assert share["EnqueuedURI"] == "spotify%3atrack%3a6rqhFgbbKwnb9MLmUQDhG6"
        assert "<DIDL-Lite" in share["EnqueuedURIMetaData"]
        assert writes[2] == ("RemoveTrackRange", {"QueueID": 16, "UpdateID": 0,  # added first
                                                  "StartingIndex": 1, "NumberOfTracks": 5})
        assert "AddURIToQueue" not in a.calls and "clear_queue" not in a.calls
    finally:
        await backend.stop()


async def test_soco_enqueue_replace_plays_first():
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = "x-rincon-queue:A#16"
    backend, _ = await start([a], poll=60)
    a.calls.clear()
    try:
        await backend.enqueue("A", "x-sonos-http:t", "<m/>", "replace")
        writes = [c[0] for c in a.calls if isinstance(c, tuple)]
        assert writes == ["AddURI", "RemoveTrackRange", "Seek", "Play"]
        seek = next(c[1] for c in a.calls if isinstance(c, tuple) and c[0] == "Seek")
        assert seek["Target"] == 1
    finally:
        await backend.stop()


async def test_library_calls_need_a_speaker():
    backend = SocoBackend(Settings(poll_interval_s=60), discover=lambda: set(),
                          subscribe=failing_subscribe)
    await backend.start(StateStore())
    try:
        for call in (backend.get_favorites, backend.get_playlists,
                     lambda: backend.create_playlist("x"),
                     lambda: backend.get_playlist_items("SQ:1", 0, 10),
                     lambda: backend.add_to_playlist("SQ:1", "x-sonos-http:t", None)):
            with pytest.raises(SpeakerError):
                await call()
    finally:
        await backend.stop()


async def test_library_speaker_errors_map_to_speaker_error():
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")

    def boom(**kw):
        raise SoCoException("unreachable")

    a.get_sonos_playlists = boom
    backend, _ = await start([a], poll=60)
    try:
        with pytest.raises(SpeakerError):
            await backend.get_playlists()
    finally:
        await backend.stop()


# ---------- sound settings: crossfade, sleep timer, EQ ----------

class SoundSpeaker(StubSpeaker):
    """Records sound reads; bass/treble/loudness/cross_fade are properties."""

    def __init__(self, uid, name, ip):
        self._vals = {"bass": 0, "treble": 0, "loudness": True, "cross_fade": False}
        self.writes = []
        self.read_error = None
        super().__init__(uid, name, ip)
        self.writes.clear()

    def _get(self, key):
        self.sound_reads.append(key)
        if self.read_error and key == "bass":
            raise self.read_error
        return self._vals[key]

    def _set(self, key, value):
        self.writes.append((key, value))
        self._vals[key] = value

    bass = property(lambda s: s._get("bass"), lambda s, v: s._set("bass", v))
    treble = property(lambda s: s._get("treble"), lambda s, v: s._set("treble", v))
    loudness = property(lambda s: s._get("loudness"), lambda s, v: s._set("loudness", v))
    cross_fade = property(lambda s: s._get("cross_fade"), lambda s, v: s._set("cross_fade", v))

    def set_sleep_timer(self, seconds):
        self.writes.append(("sleep", seconds))
        self.sleep_left = seconds


async def test_set_crossfade_calls_soco():
    a = SoundSpeaker("A", "Living Room", "10.0.0.5")
    backend, store = await start([a], poll=60)
    try:
        await backend.set_crossfade("A", True)
        assert a.writes == [("cross_fade", True)]
        assert store.snapshot().groups["A"].crossfade is True
        with pytest.raises(NotFound):
            await backend.set_crossfade("nope", True)
    finally:
        await backend.stop()


async def test_set_sleep_timer_calls_soco():
    a = SoundSpeaker("A", "Living Room", "10.0.0.5")
    backend, store = await start([a], poll=60)
    try:
        await backend.set_sleep_timer("A", 1800)
        assert a.writes == [("sleep", 1800)]
        group = store.snapshot().groups["A"]
        assert group.sleep_timer_s == 1800 and group.sleep_timer_at is not None
        await backend.set_sleep_timer("A", 0)
        assert a.writes[-1] == ("sleep", None)
        assert store.snapshot().groups["A"].sleep_timer_s is None
        with pytest.raises(InvalidRequest):
            await backend.set_sleep_timer("A", 86341)
    finally:
        await backend.stop()


async def test_set_speaker_eq_sets_only_given_values():
    a = SoundSpeaker("A", "Living Room", "10.0.0.5")
    backend, store = await start([a], poll=60)
    try:
        await backend.set_speaker_eq("A", bass=4)
        assert a.writes == [("bass", 4)]
        assert store.snapshot().speakers["A"].bass == 4
        await backend.set_speaker_eq("A", treble=-2, loudness=False)
        speaker = store.snapshot().speakers["A"]
        assert (speaker.bass, speaker.treble, speaker.loudness) == (4, -2, False)
        with pytest.raises(InvalidRequest):
            await backend.set_speaker_eq("A", bass=11)
        with pytest.raises(NotFound):
            await backend.set_speaker_eq("nope", bass=1)
    finally:
        await backend.stop()


class TheatreSpeaker(SoundSpeaker):
    """A soundbar with a sub and rear surrounds."""

    is_soundbar = True
    has_subwoofer = True
    has_satellites = True
    _ht_sat_chan_map = "RINCON_A:LF,RF;RINCON_S:SW;RINCON_L:LR;RINCON_R:RR"

    def __init__(self, uid, name, ip):
        super().__init__(uid, name, ip)
        self._vals.update(sub_gain=2, surround_volume_tv=-3, surround_volume_music=4)

    sub_gain = property(lambda s: s._get("sub_gain"), lambda s, v: s._set("sub_gain", v))
    surround_volume_tv = property(lambda s: s._get("surround_volume_tv"),
                                  lambda s, v: s._set("surround_volume_tv", v))
    surround_volume_music = property(lambda s: s._get("surround_volume_music"),
                                     lambda s, v: s._set("surround_volume_music", v))


async def test_sub_and_surround_read_and_set():
    a = TheatreSpeaker("A", "Living Room", "10.0.0.5")
    b = SoundSpeaker("B", "Kitchen", "10.0.0.6")
    backend, store = await start([a, b], poll=60)
    try:
        speaker = store.snapshot().speakers["A"]
        assert (speaker.sub_gain, speaker.surround_tv, speaker.surround_music) == (2, -3, 4)
        kitchen = store.snapshot().speakers["B"]
        assert (kitchen.sub_gain, kitchen.surround_tv, kitchen.surround_music) == (None, None, None)
        a.writes.clear()
        await backend.set_speaker_eq("A", sub_gain=-6, surround_music=10)
        assert a.writes == [("sub_gain", -6), ("surround_volume_music", 10)]
        speaker = store.snapshot().speakers["A"]
        assert (speaker.sub_gain, speaker.surround_tv, speaker.surround_music) == (-6, -3, 10)
        with pytest.raises(InvalidRequest):
            await backend.set_speaker_eq("B", sub_gain=1)
        with pytest.raises(InvalidRequest):
            await backend.set_speaker_eq("A", surround_tv=16)
    finally:
        await backend.stop()


async def test_soundbar_without_rears_has_no_surround_levels():
    a = TheatreSpeaker("A", "Living Room", "10.0.0.5")
    a._ht_sat_chan_map = "RINCON_A:LF,RF;RINCON_S:SW"
    backend, store = await start([a], poll=60)
    try:
        speaker = store.snapshot().speakers["A"]
        assert (speaker.sub_gain, speaker.surround_tv, speaker.surround_music) == (2, None, None)
    finally:
        await backend.stop()


async def test_sound_cache_merges_into_state():
    a = SoundSpeaker("A", "Living Room", "10.0.0.5")
    a._vals.update(bass=3, treble=-4, loudness=False, cross_fade=True)
    a.sleep_left = 600
    backend, store = await start([a], poll=60)
    try:
        await asyncio.to_thread(backend._read_sound)
        await backend._refresh()
        speaker, group = store.snapshot().speakers["A"], store.snapshot().groups["A"]
        assert (speaker.bass, speaker.treble, speaker.loudness,
                speaker.eq_supported) == (3, -4, False, True)
        assert group.crossfade is True and group.sleep_timer_s == 600
        assert group.sleep_timer_at is not None
    finally:
        await backend.stop()


async def test_event_refresh_reads_no_sound_settings():
    a = SoundSpeaker("A", "Living Room", "10.0.0.5")
    backend, store = await start([a], poll=60)
    try:
        a.sound_reads.clear()
        await asyncio.to_thread(backend._read_household, False)
        backend._on_event(SimpleNamespace(variables={}, service=None))
        await asyncio.sleep(0.3)
        assert a.sound_reads == []
    finally:
        await backend.stop()


async def test_eq_unsupported_marks_speaker():
    a = SoundSpeaker("A", "Living Room", "10.0.0.5")
    a.read_error = SoCoUPnPException("bad", "401", "<xml/>")
    backend, store = await start([a], poll=60)
    try:
        assert store.snapshot().speakers["A"].eq_supported is False
        with pytest.raises(InvalidRequest):
            await backend.set_speaker_eq("A", bass=1)
        assert a.writes == []
    finally:
        await backend.stop()


async def test_coordinator_change_reads_and_prunes_group_sound():
    a = SoundSpeaker("A", "Living Room", "10.0.0.5")
    b = SoundSpeaker("B", "Kitchen", "10.0.0.6")
    a.group = SimpleNamespace(coordinator=a, members={a, b})
    b.group = a.group
    a._vals["cross_fade"] = True
    b._vals["cross_fade"] = False
    b.sleep_left = 900
    backend, store = await start([a, b], poll=60)
    try:
        assert set(backend._group_sound) == {"A"}
        a.group = SimpleNamespace(coordinator=a, members={a})
        b.group = SimpleNamespace(coordinator=b, members={b})
        await backend._refresh()
        await asyncio.sleep(0.3)
        groups = store.snapshot().groups
        assert groups["B"].sleep_timer_s == 900 and groups["B"].crossfade is False
        assert groups["A"].crossfade is True
        # B takes over A's group: A is no longer a coordinator, its entry is pruned
        b.group = SimpleNamespace(coordinator=b, members={a, b})
        a.group = b.group
        await backend._refresh()
        await asyncio.sleep(0.3)
        assert set(backend._group_sound) == {"B"}
    finally:
        await backend.stop()


async def test_transient_upnp_error_does_not_mark_eq_unsupported():
    a = SoundSpeaker("A", "Living Room", "10.0.0.5")
    a.read_error = SoCoUPnPException("busy", "501", "<xml/>")
    backend, store = await start([a], poll=60)
    try:
        assert store.snapshot().speakers["A"].eq_supported is True
    finally:
        await backend.stop()


async def test_unsupported_speaker_is_retried_on_rediscovery():
    a = SoundSpeaker("A", "Living Room", "10.0.0.5")
    a.read_error = SoCoUPnPException("bad", "401", "<xml/>")
    backend, store = await start([a], poll=60)
    try:
        assert store.snapshot().speakers["A"].eq_supported is False
        a.read_error = None
        a._vals["bass"] = 5
        await backend._discover_speakers()
        speaker = store.snapshot().speakers["A"]
        assert speaker.eq_supported is True and speaker.bass == 5
    finally:
        await backend.stop()


async def test_bad_sound_read_does_not_abort_discovery_or_other_speakers():
    a = SoundSpeaker("A", "Living Room", "10.0.0.5")
    b = SoundSpeaker("B", "Kitchen", "10.0.0.6")
    a.read_error = ValueError("garbage")
    b._vals["bass"] = 7
    backend, store = await start([a, b], poll=60)
    try:
        assert store.snapshot().speakers["B"].bass == 7
    finally:
        await backend.stop()


class FormatSpeaker(StubSpeaker):
    """Reports a track URI/DIDL and, as a soundbar, an input format."""

    def __init__(self, uri, metadata="", input_format=None):
        super().__init__("A", "Living Room", "10.0.0.5")
        self.uri, self.metadata, self.input_format = uri, metadata, input_format
        self.format_reads = 0

    def get_current_track_info(self):
        self._check()
        return {"title": "T", "uri": self.uri, "album_art": "", "duration": "",
                "playlist_position": "1", "metadata": self.metadata}

    @property
    def soundbar_audio_input_format(self):
        self.format_reads += 1
        if isinstance(self.input_format, Exception):
            raise self.input_format
        return self.input_format


async def test_tv_input_format_becomes_badges():
    a = FormatSpeaker("x-sonos-htastream:A:spdif", input_format="Dolby Atmos (DD+)")
    backend, store = await start([a], poll=60)
    try:
        fmt = store.snapshot().groups["A"].audio_format
        assert fmt.badges == ("Dolby Atmos",) and fmt.source == "tv"
        assert fmt.input_format == "Dolby Atmos (DD+)"
    finally:
        await backend.stop()


async def test_tv_format_read_failure_is_unknown_not_unavailable():
    a = FormatSpeaker("x-sonos-htastream:A:spdif", input_format=SoCoException("no"))
    backend, store = await start([a], poll=60)
    try:
        state = store.snapshot()
        assert state.groups["A"].audio_format is None
        assert state.speakers["A"].available is True
    finally:
        await backend.stop()


async def test_music_reads_the_track_and_never_asks_the_soundbar():
    didl = ('<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"><item>'
            '<res protocolInfo="http-get:*:audio/flac:*" bitsPerSample="24" '
            'sampleFrequency="96000">u</res></item></DIDL-Lite>')
    a = FormatSpeaker("x-file-cifs://nas/a.flac", metadata=didl, input_format="Dolby Atmos")
    backend, store = await start([a], poll=60)
    try:
        fmt = store.snapshot().groups["A"].audio_format
        assert fmt.badges == ("Hi-Res",) and (fmt.bit_depth, fmt.sample_rate) == (24, 96000)
        assert a.format_reads == 0
    finally:
        await backend.stop()


async def test_unknown_stream_has_no_audio_format():
    a = FormatSpeaker("x-sonos-spotify:spotify%3atrack%3a1?sid=12")
    backend, store = await start([a], poll=60)
    try:
        assert store.snapshot().groups["A"].audio_format is None
    finally:
        await backend.stop()


async def test_queue_remove_range_removes_the_rows_in_one_call():
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = "x-rincon-queue:RINCON_C#16"  # 5 tracks
    removed = []
    a.queue_service.RemoveTrackRange = lambda args: removed.append(dict(args))
    backend, store = await start([a], poll=60)
    try:
        await backend.queue_remove_range("A", 2, 4)
        assert store.snapshot().groups["A"].queue_version == 1
        await backend.queue_remove_range("A", 5, 9)  # nothing there
        await backend.queue_remove_range("A", 3, 9)  # only what exists
        assert removed == [
            {"QueueID": 16, "UpdateID": 0, "StartingIndex": 3, "NumberOfTracks": 2},
            {"QueueID": 16, "UpdateID": 0, "StartingIndex": 4, "NumberOfTracks": 2}]
    finally:
        await backend.stop()


async def test_queue_extend_appends_and_publishes_even_when_it_fails_part_way():
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = "x-rincon-queue:RINCON_C#16"
    added = []

    def add(args, timeout=None):
        if len(added) == 2:
            raise SoCoException("gone")
        added.append(dict(args)["EnqueuedURI"])
        return {"FirstTrackNumberEnqueued": "1"}

    a.queue_service.AddURI = add
    backend, store = await start([a], poll=60)
    try:
        with pytest.raises(SpeakerError):
            await backend.queue_extend("A", [("u1", "<m/>"), ("u2", None), ("u3", None)])
        assert added == ["u1", "u2"]
        assert store.snapshot().groups["A"].queue_version == 1
    finally:
        await backend.stop()


class ShuffleSpeaker(LibrarySpeaker):
    """A queue that really inserts, and a reply that names the wrong spot (as shuffle does)."""

    def __init__(self, uid, name, ip):
        super().__init__(uid, name, ip)
        self.uris = ["x-sonos-http:a", "x-sonos-http:b", "x-sonos-http:c", "x-sonos-http:d"]
        self.play_mode = "SHUFFLE_NOREPEAT"

    def get_current_track_info(self):
        return {**super().get_current_track_info(), "playlist_position": "2"}

    def _queue_add(self, args, timeout=None):
        args = dict(args)
        self.calls.append(("AddURI", args))
        at = args["DesiredFirstTrackNumberEnqueued"] or len(self.uris) + 1
        self.uris.insert(at - 1, args["EnqueuedURI"])
        return {"FirstTrackNumberEnqueued": "1"}  # wrong: shuffle order, not queue order

    def _browse(self, args):
        args = dict(args)
        start, count = args["StartingIndex"], args["RequestedCount"]
        rows = "".join(
            f'<item id="Q:16/{i}" parentID="Q:16" restricted="true"><dc:title>T</dc:title>'
            f'<upnp:class>object.item.audioItem.musicTrack</upnp:class>'
            f'<res protocolInfo="sonos.com-http:*:audio/mp4:*">{u}</res></item>'
            for i, u in enumerate(self.uris[start:start + count], start + 1))
        return {"Result": QUEUE_DIDL.split("<item")[0] + rows + "</DIDL-Lite>",
                "TotalMatches": str(len(self.uris))}


async def test_play_now_with_shuffle_plays_the_row_it_added_not_the_one_reported():
    a = ShuffleSpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = "x-rincon-queue:A#16"
    backend, _ = await start([a], poll=60)
    a.calls.clear()
    try:
        await backend.enqueue("A", "x-sonos-http:new", "<m/>", "play_now")
        seek = next(c[1] for c in a.calls if isinstance(c, tuple) and c[0] == "Seek")
        assert seek["Target"] == a.uris.index("x-sonos-http:new") + 1
    finally:
        await backend.stop()


def _queue_event(speaker):
    return SimpleNamespace(variables={"container_update_i_ds": "Q:0,7"},
                           service=SimpleNamespace(soco=speaker))


async def _queue_setup(monkeypatch, size):
    monkeypatch.setattr("roomencore.sonos.soco_backend.QUEUE_CHECK_S", 0.02)
    speaker = StubSpeaker("A", "Living Room", "10.0.0.5")
    speaker.queue_size = size
    backend, store = await start([speaker], poll=60)
    speaker.browsed.clear()

    async def events(count=1):
        for _ in range(count):
            backend._on_event(_queue_event(speaker))
        await asyncio.sleep(0.1)
        return store.snapshot().groups["A"].queue_version

    return speaker, backend, events


async def test_queue_events_on_a_queue_that_stays_empty_do_not_bump(monkeypatch):
    speaker, backend, events = await _queue_setup(monkeypatch, 0)
    try:
        assert await events(6) == 0
        assert len(speaker.browsed) == 1  # a burst is one read
        assert await events() == 0
    finally:
        await backend.stop()


async def test_queue_events_bump_once_per_burst_even_at_the_same_size(monkeypatch):
    speaker, backend, events = await _queue_setup(monkeypatch, 3)
    try:
        assert await events(6) == 1
        assert await events() == 2  # a reorder keeps the size
        speaker.queue_size = 0
        assert await events() == 3  # emptied: told once
        assert await events() == 3
    finally:
        await backend.stop()


async def test_queue_event_bumps_when_the_read_fails(monkeypatch):
    speaker, backend, events = await _queue_setup(monkeypatch, 0)
    try:
        speaker.contentDirectory.Browse = lambda args: (_ for _ in ()).throw(SoCoException("x"))
        assert await events() == 1
    finally:
        await backend.stop()


async def test_emptying_elsewhere_after_our_own_edit_still_bumps(monkeypatch):
    speaker, backend, events = await _queue_setup(monkeypatch, 0)
    try:
        await backend.queue_extend("A", [])  # our own edit, told at once
        assert await events() == 2  # the size is no longer known to be 0
        assert await events() == 2
    finally:
        await backend.stop()
