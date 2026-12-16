"""Play any ref into a group (spec §7.4 playing in context, §7.7 queue/items)."""
import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.errors import SpeakerError
from roomencore.model import Track
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry

from .conftest import AUTH, TOKEN

ITEMS = "/api/v1/groups/RINCON_A/queue/items"


class Spy:
    """Wraps the fake backend's enqueue and queue_play to record calls."""

    def __init__(self, fake):
        self.calls = []
        enqueue, queue_play = fake.enqueue, fake.queue_play

        async def spy_enqueue(gid, uri, meta, mode):
            self.calls.append(("enqueue", uri, mode))
            await enqueue(gid, uri, meta, mode)

        async def spy_play(gid, pos):
            self.calls.append(("queue_play", pos))
            await queue_play(gid, pos)

        fake.enqueue, fake.queue_play = spy_enqueue, spy_play


@pytest.fixture
def spy(fake):
    return Spy(fake)


@pytest.fixture
def v2(tmp_path, fake, music, spy):
    r = Registry()
    r.add(FakeProvider("fake"))
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    with TestClient(app) as c:
        c.headers.update(AUTH)
        yield c


def test_track_play_now(v2, spy):
    r = v2.post(ITEMS, json={"ref": "fake:track:t1"})
    assert r.status_code == 202
    assert spy.calls == [("enqueue", "x-fake:t1", "play_now")]


def test_context_play_now_queues_container_then_jumps(v2, spy, fake):
    fake.external_queue_edit("RINCON_A", [Track(f"q{i}", None, None, None, 1, f"u{i}", None)
                                          for i in range(3)])
    v2.post("/api/v1/groups/RINCON_A/queue/0/play")
    r = v2.post(ITEMS, json={"ref": "fake:track:t3", "context": "fake:playlist:p1",
                             "start": 2})
    assert r.status_code == 202
    # The container lands after the current track (position 1); start 2 → position 3.
    assert spy.calls[-2:] == [("enqueue", "x-fake:p1", "play_now"), ("queue_play", 3)]


def test_context_replace_jumps_to_start(v2, spy):
    v2.post(ITEMS, json={"ref": "fake:track:t2", "context": "fake:album:a1", "start": 1,
                         "mode": "replace"})
    assert spy.calls == [("enqueue", "x-fake:a1", "replace"), ("queue_play", 1)]


def test_context_ignored_for_next(v2, spy):
    v2.post(ITEMS, json={"ref": "fake:track:t2", "context": "fake:album:a1", "start": 1,
                         "mode": "next"})
    assert spy.calls == [("enqueue", "x-fake:t2", "next")]


def test_station_plays_now_whatever_the_mode(v2, spy):
    assert v2.post(ITEMS, json={"ref": "fake:station:s1", "mode": "end"}).status_code == 202
    assert spy.calls == [("enqueue", "x-fake:s1", "play_now")]


def test_unknown_provider_409_and_bad_ref_400(v2, spy):
    assert v2.post(ITEMS, json={"ref": "nope:track:x"}).status_code == 409
    assert v2.post(ITEMS, json={"ref": "garbage"}).status_code == 400
    assert v2.post(ITEMS, json={"ref": "fake:track:t1", "context": "garbage",
                                "start": 0}).status_code == 400
    assert spy.calls == []


def test_start_needs_context(v2):
    assert v2.post(ITEMS, json={"ref": "fake:track:t1", "start": 1}).status_code == 400


def test_old_mode_name_is_422(v2):
    assert v2.post(ITEMS, json={"ref": "fake:track:t1", "mode": "play_next"}).status_code == 422


def test_backend_failure_is_pushed(v2, fake):
    store = v2.app.state.store
    failures = []
    original = store.enqueue_failed
    store.enqueue_failed = lambda *args: (failures.append(args), original(*args))
    fake.fail_next(SpeakerError("timeout"))
    assert v2.post(ITEMS, json={"ref": "fake:track:t1"}).status_code == 202
    assert failures == [("RINCON_A", "speaker_error", "timeout")]


def test_backend_failure_log_names_ref_mode_and_target(v2, fake, caplog):
    fake.fail_next(SpeakerError("UPnP Error 701"))
    v2.post(ITEMS, json={"ref": "fake:track:t1", "mode": "end"})
    assert "ref=fake:track:t1 mode=end uri=x-fake:t1" in caplog.text
