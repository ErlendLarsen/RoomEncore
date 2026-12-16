"""Episodes play as the source, the queue stays, and publish dates reach the lists."""
import asyncio

from roomencore.music.providers import service_provider
from roomencore.music.ref_registry import Registry
from roomencore.state import StateStore

from .test_music_service_provider import Result, Svc, build, raw
from .test_soco_backend import LibrarySpeaker, start

URI = "x-sonos-http:ep1.mp3?sid=277&flags=8224&sn=0"
REF = "s277:track:ep1"


def episode(id_="ep1", **extra):
    return raw(id_, "Episode " + id_, "track", semantic_type="episode.full", **extra)


def service(tmp_path, entries):
    svc = Svc()
    svc.pages["show"] = lambda index, count: Result(entries if index == 0 else [], len(entries))
    svc.media["ep1"] = {"title": "Episode 1", "mimeType": "audio/mpeg", "itemType": "track",
                        "semanticType": "episode", "releaseDate": "2026-01-02T03:04:05Z",
                        "trackMetadata": {"duration": "1800"}}
    return svc, build(tmp_path, svc=svc)


async def test_list_release_date_is_used_and_missing_ones_are_looked_up_once(tmp_path):
    svc, p = service(tmp_path, [episode("ep0", release_date="2025-12-01"), episode(),
                                episode("gone")])
    for _ in range(2):
        items = (await p.children("s277:shelf:show")).items
        assert [i.published for i in items] == ["2025-12-01", "2026-01-02T03:04:05Z", None]
    asked = [c[1] for c in svc.calls if c[0] == "media"]
    assert asked.count("ep1") == 1 and "ep0" not in asked
    assert "episode" not in items[0].to_json() and items[2].to_json()["published"] is None


async def test_slow_date_lookups_do_not_hold_the_list(tmp_path, monkeypatch):
    svc, p = service(tmp_path, [episode()])
    monkeypatch.setattr(service_provider, "DATES_WAIT_S", 0.05)

    async def never(fn):
        if fn.__code__.co_names[:1] == ("get_media_metadata",):
            await asyncio.sleep(5)
        return fn(svc)

    monkeypatch.setattr(p, "_call", never)
    [item] = (await p.children("s277:shelf:show")).items
    assert item.published is None


async def test_unseen_episode_is_known_by_its_uri(tmp_path):
    _, p = service(tmp_path, [])
    registry = Registry()
    registry.add(p)
    found = await registry.episode_for_uri(URI)
    assert (found.duration_s, found.published) == (1800, "2026-01-02T03:04:05Z")
    assert await registry.episode_for_uri("x-sonos-http:live%3ap3?sid=277") is None


async def test_episode_play_now_leaves_the_queue_alone(tmp_path):
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = "x-rincon-queue:A#0"
    backend, _ = await start([a], poll=60)
    _, p = service(tmp_path, [])
    registry = Registry()
    registry.add(p)
    backend.episode_for_uri = registry.episode_for_uri
    a.calls.clear()
    try:
        await backend.enqueue("A", URI, "<m/>", "play_now")
        assert [c for c in a.calls if isinstance(c, tuple)] == [("play_uri", URI, "<m/>")]
        assert "AddURIToQueue" not in a.calls and "clear_queue" not in a.calls
    finally:
        await backend.stop()


async def test_fake_source_remembers_the_queue_position(fake, tmp_path):
    _, p = service(tmp_path, [])
    registry = Registry()
    registry.add(p)
    fake.episode_for_uri = registry.episode_for_uri
    store = StateStore()
    await fake.start(store)
    gid = next(iter(store.snapshot().groups))
    for i in range(3):
        await fake.enqueue(gid, f"x-fake:{i}", None, "end")
    await fake.queue_play(gid, 2)
    await fake.enqueue(gid, URI, "<m/>", "play_now")
    group = store.snapshot().groups[gid]
    assert (group.track.kind, group.track.duration_s) == ("podcast", 1800)
    assert (group.queue_position, group.resume_position) == (None, 2)
    assert (await fake.get_queue(gid, 0, 10))[1] == 3
    await fake.queue_clear(gid)
    assert store.snapshot().groups[gid].resume_position is None
