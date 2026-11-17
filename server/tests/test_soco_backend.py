import asyncio
from types import SimpleNamespace

import pytest
from soco.exceptions import SoCoException

from roomencore.config import Settings
from roomencore.errors import SpeakerError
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
        assert store.snapshot().rooms["RINCON_A"].volume == 20
        speaker.volume = 35
        for _ in range(10):
            await asyncio.sleep(0.05)
            if store.snapshot().rooms["RINCON_A"].volume == 35:
                break
        assert store.snapshot().rooms["RINCON_A"].volume == 35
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
        assert store.snapshot().rooms["RINCON_A"].available is False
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
        assert "A" in store.snapshot().rooms
    finally:
        await backend.stop()
