import sqlite3
import time

import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.history.store import Play
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry

from .conftest import AUTH, TOKEN

DAY = 86400


def _play(ref, at, title="T"):
    return Play(at=at, ref=ref, kind="track", title=title, provider="apple",
                group_id="RINCON_A", speakers=("RINCON_A",), origin="roomencore",
                subtitle="Artist", art_url="http://art")


@pytest.fixture
def client(tmp_path, fake, music):
    r = Registry()
    r.add(FakeProvider("fake", page_size=2))
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    app.state.accounts.set("fake", {"user_token": "fake-user-token-123456"})
    with TestClient(app) as c:
        c.headers.update(AUTH)
        yield c


def _habit(client, ref, n=2):
    now = time.time()
    for d in range(1, n + 1):
        client.app.state.history.add(_play(ref, now - d * DAY))


def _shelves(client):
    return client.get("/api/v1/music/home").json()["shelves"]


def test_home_local_shelves_first(client):
    _habit(client, "apple:track:h")
    client.app.state.history.add(_play("apple:track:other", time.time() - 10))
    shelves = _shelves(client)
    assert [s["title"] for s in shelves[:2]] == ["Usually played now", "Recently played"]
    assert {s["provider"] for s in shelves[:2]} == {"roomencore"}
    assert shelves[2]["title"] == "Fake picks"
    assert shelves[0]["items"][0]["ref"] == "apple:track:h"


def test_recently_played_excludes_usually_refs(client):
    _habit(client, "apple:track:h")
    client.app.state.history.add(_play("apple:track:other", time.time() - 10))
    usually, recent, *_ = _shelves(client)
    assert "apple:track:h" in [i["ref"] for i in usually["items"]]
    assert [i["ref"] for i in recent["items"]] == ["apple:track:other"]


def test_home_hides_history_shelves_when_history_is_off(client):
    _habit(client, "apple:track:h")
    client.app.state.settings_store.set_history_enabled(False)
    assert [s["title"] for s in _shelves(client)] == ["Fake picks"]


def test_home_omits_empty_local_shelves(client):
    assert [s["title"] for s in _shelves(client)] == ["Fake picks"]
    client.app.state.history.add(_play("apple:track:old", time.time() - 100 * DAY))
    titles = [s["title"] for s in _shelves(client)]
    assert titles == ["Recently played", "Fake picks"]


def test_home_caps_12(client):
    now = time.time()
    for n in range(20):
        _habit(client, f"apple:track:{n}")
        client.app.state.history.add(_play(f"apple:track:r{n}", now - n))
    a, b, *_ = _shelves(client)
    assert len(a["items"]) == 12 and len(b["items"]) == 12


def test_home_survives_history_error(client, monkeypatch):
    def boom(*a, **k):
        raise sqlite3.OperationalError("locked")
    monkeypatch.setattr(client.app.state.history, "recent", boom)
    _habit(client, "apple:track:h")
    r = client.get("/api/v1/music/home")
    assert r.status_code == 200
    assert [s["title"] for s in r.json()["shelves"]] == ["Fake picks"]
