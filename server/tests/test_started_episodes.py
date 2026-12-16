"""An episode the server started is a podcast, whatever the speaker says about it."""
import asyncio
from types import SimpleNamespace

from roomencore.model import Track
from roomencore.music.ref_registry import Registry
from roomencore.music.service_items import to_item
from roomencore.state import StateStore

from .test_music_service_provider import Svc, build, raw
from .test_soco_backend import LibrarySpeaker, start

URI = "x-sonosapi-rtrecent:p1%3at2?sid=277&flags=8224&sn=0"
SPEAKER_URI = "x-sonosapi-rtrecent:p1%3at2?sid=277&flags=24616&sn=7"


def registry(tmp_path):
    svc = Svc()
    svc.media["p1:t2"] = {"title": "Episode 2", "mimeType": "audio/vnd.radiotime",
                          "semanticType": "episode", "releaseDate": "2026-01-02",
                          "trackMetadata": {"artist": "The host", "podcast": "The show",
                                            "duration": "1800"}}
    out = Registry()
    out.add(build(tmp_path, svc=svc))
    return out


def check(track):
    assert (track.kind, track.source, track.published) == ("podcast", "The show", "2026-01-02")
    assert track.duration_s == 1800


async def test_started_episode_keeps_its_details_and_the_queue_position(fake, tmp_path):
    fake.episode_for_uri = registry(tmp_path).episode_for_uri
    fake.speaker_reports[URI] = Track("Episode 2", None, None, None, None, SPEAKER_URI, None)
    store = StateStore()
    await fake.start(store)
    gid = next(iter(store.snapshot().groups))
    for i in range(2):
        await fake.enqueue(gid, f"x-fake:{i}", None, "end")
    await fake.queue_play(gid, 1)
    await fake.enqueue(gid, URI, "<m/>", "play_now")
    group = store.snapshot().groups[gid]
    check(group.track)
    assert (group.track.uri, group.queue_position, group.resume_position) == (URI, None, 1)


async def test_episode_already_playing_is_recognised_after_a_restart(tmp_path):
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = SPEAKER_URI
    a.get_current_track_info = lambda: {
        "title": "Episode 2", "uri": SPEAKER_URI, "album_art": "", "duration": "0:30:00",
        "playlist_position": "1", "metadata": ""}
    backend, store = await start([a], poll=60)
    backend.episode_for_uri = registry(tmp_path).episode_for_uri
    try:
        await backend.play("A")
        for _ in range(100):
            if store.snapshot().groups["A"].track.kind:
                break
            await asyncio.sleep(0.01)
        group = store.snapshot().groups["A"]
        check(group.track)
        assert group.queue_position is None
    finally:
        await backend.stop()


def test_list_entry_keeps_the_show_name():
    entry = raw("e1", "E", "track", semantic_type="episode",
                track_metadata=SimpleNamespace(metadata={"artist": "Host", "podcast": "Show"}))
    item = to_item(entry, "s277")
    assert (item.show, item.subtitle) == ("Show", "Host") and "show" not in item.to_json()
