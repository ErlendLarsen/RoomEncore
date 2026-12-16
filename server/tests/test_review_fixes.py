"""Refused items keep the queue, Resume returns to the attached queue, queries stay private."""
import pytest
from soco.exceptions import SoCoUPnPException

from roomencore.errors import InvalidRequest, ServiceError, SpeakerError
from roomencore.music.ref_registry import Registry
from roomencore.music.service_items import ServiceInfo
from roomencore.music.service_targets import target
from roomencore.scenes.player import start_source
from roomencore.sonos.direct import REJECTED, without_query

from .test_direct import EPISODE, setup
from .test_music_service_provider import Svc, build
from .test_soco_backend import LibrarySpeaker, start

G = "RINCON_A"


def test_radiotime_episodes_use_their_own_scheme():
    info = ServiceInfo(id=254, name="X", auth="Anonymous")
    found = target(info, "track", "p1:t2", "T", "audio/vnd.radiotime", None)
    assert found.uri == "x-sonosapi-rtrecent:p1%3at2?sid=254&flags=8224&sn=0"
    assert "714" in REJECTED


def test_web_stream_queries_are_dropped():
    from roomencore.model import Track
    for uri in ("aac://https://a.example/s?userid=1", "hls-radio://https://a.example/s?userid=1"):
        track = Track("t", None, None, None, None, uri, None)
        assert without_query(track).uri == uri.partition("?")[0]
    kept = Track("t", None, None, None, None, "x-sonos-http:e?sid=1", None)
    assert without_query(kept) == kept


async def test_scene_keeps_the_queue_for_a_refused_item(fake, tmp_path):
    store, gid, _ = await setup(tmp_path, fake)
    await fake.enqueue(gid, "x-fake:0", None, "end")
    fake.rejects = {EPISODE: "714"}
    assert not await start_source(fake, gid, EPISODE, "<m/>", True)
    assert (await fake.get_queue(gid, 0, 10))[1] == 1
    assert store.snapshot().groups[gid].track.title == "Episode 1"


async def test_scene_keeps_the_queue_when_the_episode_lookup_fails(fake, tmp_path):
    store, gid, _ = await setup(tmp_path, fake)
    await fake.enqueue(gid, "x-fake:0", None, "end")

    async def down(uri):
        raise ServiceError("not answering")

    fake.episode_for_uri = down
    assert not await start_source(fake, gid, EPISODE, "<m/>", True)
    assert (await fake.get_queue(gid, 0, 10))[1] == 2


async def test_lookup_errors_reach_the_caller(tmp_path):
    svc = Svc()
    registry = Registry()
    registry.add(build(tmp_path, svc=svc))
    with pytest.raises(Exception, match="no such item|not answering"):
        await registry.episode_for_uri("x-sonos-http:nope.mp3?sid=277")


async def test_soco_replace_of_a_refused_item_removes_nothing(tmp_path):
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = "x-rincon-queue:A#16"
    backend, _ = await start([a], poll=60)

    def refuse(args, timeout=None):
        raise SoCoUPnPException("UPnP Error 800 received", "800", "")

    a.queue_service.AddURI = refuse
    a.calls.clear()
    try:
        with pytest.raises(SpeakerError):
            await backend.enqueue("A", "x-sonos-http:t", "<m/>", "replace")
        assert [c for c in a.calls if isinstance(c, tuple)] == []
    finally:
        await backend.stop()


async def test_soco_resume_reattaches_the_private_queue_and_only_when_away():
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    queue = "x-rincon-queue:RINCON_C#16"  # 5 tracks
    a.media_uri = queue
    a.avTransport.SetAVTransportURI = lambda args: a.calls.append(("Set", dict(args)))
    backend, _ = await start([a], poll=60)

    def play_uri(uri="", meta="", **kwargs):
        a.media_uri = uri

    a.play_uri = play_uri
    try:
        a.calls.clear()
        await backend.resume_queue("A")
        assert [c for c in a.calls if isinstance(c, tuple)] == []
        await backend.enqueue("A", "x-sonosapi-stream:s1", "<m/>", "play_now")
        assert (await backend.get_queue("A", 0, 1))[1] == 5
        await backend.resume_queue("A")
        writes = [c for c in a.calls if isinstance(c, tuple)]
        assert [c[0] for c in writes] == ["Set", "Seek", "Play"]
        assert writes[0][1]["CurrentURI"] == queue
    finally:
        await backend.stop()


async def test_fake_resume_does_nothing_on_the_queue_and_needs_a_queue(fake, tmp_path):
    store, gid, _ = await setup(tmp_path, fake)
    await fake.resume_queue(gid)
    await fake.enqueue(gid, "x-sonosapi-stream:s1", None, "play_now")
    with pytest.raises(InvalidRequest):
        await fake.resume_queue(gid)
