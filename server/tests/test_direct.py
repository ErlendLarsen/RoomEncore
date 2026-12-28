"""A speaker that refuses a service's Sonos uri gets the service's own stream address."""
import pytest
from soco.exceptions import SoCoUPnPException

from roomencore.errors import NotSupported, SpeakerError
from roomencore.music.ref_registry import Registry
from roomencore.music.service_targets import direct
from roomencore.state import StateStore

from .test_music_service_provider import Svc, build
from .test_soco_backend import LibrarySpeaker, start

STATION = "x-sonosapi-stream:live%3ap3?sid=277&flags=8224&sn=0"
EPISODE = "x-sonos-http:ep1.mp3?sid=277&flags=8224&sn=0"
SECRET = "user=12345&token=s3cret"


async def setup(tmp_path, fake):
    svc = Svc()
    svc.media["ep1"] = {"title": "Episode 1", "mimeType": "audio/mpeg", "semanticType": "episode",
                        "releaseDate": "2026-01-02", "trackMetadata": {"duration": "1800"}}
    fetched = []

    def get_media_uri(item_id):
        fetched.append(item_id)
        return f"https://cdn.example/{item_id.replace(':', '-')}.mp3?{SECRET}"

    svc.get_media_uri = get_media_uri
    registry = Registry()
    registry.add(build(tmp_path, svc=svc))
    fake.episode_for_uri = registry.episode_for_uri
    fake.direct.lookup = registry.direct_for_uri
    store = StateStore()
    await fake.start(store)
    gid = next(iter(store.snapshot().groups))
    return store, gid, fetched


async def test_rejected_station_and_episode_play_direct_without_showing_the_address(
        fake, tmp_path, caplog):
    store, gid, fetched = await setup(tmp_path, fake)
    caplog.set_level("DEBUG", logger="roomencore")
    fake.rejects = {STATION: "402", EPISODE: "800"}
    await fake.enqueue(gid, "x-fake:0", None, "play_now")

    await fake.enqueue(gid, STATION, "<m/>", "play_now")
    track = store.snapshot().groups[gid].track
    assert (track.kind, track.source, track.uri) == ("radio", "P3", STATION)

    await fake.enqueue(gid, EPISODE, "<m/>", "play_now")
    group = store.snapshot().groups[gid]
    track = group.track
    assert (track.kind, track.title, track.uri) == ("podcast", "Episode 1", EPISODE)
    assert (group.track.duration_s, group.track.published) == (1800, "2026-01-02")
    assert (group.queue_position, group.resume_position) == (None, 0)
    await fake.enqueue(gid, EPISODE, "<m/>", "play_now")
    assert fetched == ["live:p3", "ep1", "ep1"]  # fresh every time
    assert "s3cret" not in repr(store.snapshot()) and "s3cret" not in caplog.text


async def test_rejected_service_cannot_be_queued(fake, tmp_path):
    _, gid, fetched = await setup(tmp_path, fake)
    fake.rejects = {EPISODE: "800"}
    with pytest.raises(NotSupported, match="only be played now") as caught:
        await fake.enqueue(gid, EPISODE, "<m/>", "end")
    assert "s3cret" not in str(caught.value)


async def test_other_errors_and_other_uris_are_not_retried(fake, tmp_path):
    _, gid, fetched = await setup(tmp_path, fake)
    fake.rejects = {STATION: "701", "x-fake:1": "800"}
    for uri in (STATION, "x-fake:1"):
        with pytest.raises(SpeakerError):
            await fake.enqueue(gid, uri, "<m/>", "play_now")
    assert fetched == []


async def test_direct_metadata(tmp_path):
    registry = Registry()
    provider = build(tmp_path)
    registry.add(provider)
    item = await provider.item("s277:station:live:p3")
    found = direct(item, "https://cdn.example/a?x=1&y=2")
    assert found.uri == "x-rincon-mp3radio://cdn.example/a?x=1&y=2"
    assert "audioBroadcast" in found.metadata and "RINCON_AssociatedZPUDN" in found.metadata
    assert "<dc:title>P3</dc:title>" in found.metadata
    assert "<upnp:albumArtURI>https://art/p3.png</upnp:albumArtURI>" in found.metadata


async def test_soco_retries_a_refused_station_and_hides_the_address(tmp_path):
    speaker = LibrarySpeaker("A", "Bathroom", "10.0.0.5")

    def play_uri(uri="", meta="", **kwargs):
        if uri == STATION:
            raise SoCoUPnPException("UPnP Error 402 received", "402", "")
        speaker.media_uri = uri

    speaker.play_uri = play_uri
    speaker.get_current_track_info = lambda: {
        "title": "", "uri": speaker.media_uri, "album_art": "", "duration": "0:00:00",
        "playlist_position": "1", "metadata": ""}
    backend, store = await start([speaker], poll=60)
    svc = Svc()
    svc.get_media_uri = lambda item_id: f"https://cdn.example/live?{SECRET}"
    registry = Registry()
    registry.add(build(tmp_path, svc=svc))
    backend.direct.lookup = registry.direct_for_uri
    try:
        await backend.enqueue("A", STATION, "<m/>", "play_now")
        track = store.snapshot().groups["A"].track
        assert (track.kind, track.source, track.uri) == ("radio", "P3", STATION)
        assert "s3cret" not in repr(store.snapshot())
        backend.direct = type(backend.direct)()  # as after a restart
        await backend.play("A")
        assert "s3cret" not in repr(store.snapshot())
    finally:
        await backend.stop()


def test_direct_items_are_recognised_after_a_restart_without_storing_the_address(tmp_path):
    from roomencore.music.model import Item
    from roomencore.sonos.direct import DirectSources

    path = tmp_path / "direct.json"
    address = f"https://cdn.example/live.mp3?{SECRET}"
    first = DirectSources(path)
    item = Item(ref="r", kind="station", title="P3", art_url="https://art/p3.png")
    first._remember(address, STATION, item)
    assert "s3cret" not in path.read_text() and "cdn.example" not in path.read_text()

    from roomencore.model import Track
    track = Track(title="x", artist=None, album=None, art_url=None, duration_s=None,
                  uri=address, service=None)
    masked = DirectSources(path).mask(track, address)
    assert masked is not None and (masked.uri, masked.source) == (STATION, "P3")
