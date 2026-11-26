"""GET/PUT/DELETE /settings/home and /music/home following the stored layout."""
import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.music.model import Capability
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry

from .conftest import AUTH, TOKEN

URL = "/api/v1/settings/home"


@pytest.fixture
def app_client(tmp_path, fake, music):
    r = Registry()
    r.add(FakeProvider("fake", "Fake"))
    sonos = FakeProvider("sonos", "Sonos", caps={Capability.LIBRARY})
    sonos.library_kinds = ["playlist"]
    r.add(sonos)
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    with TestClient(app) as c:
        c.headers.update(AUTH)
        changed = []
        app.state.store.settings_changed = lambda: changed.append(1)
        c.changed = changed
        yield c


def test_default_layout_and_options(app_client):
    body = app_client.get(URL).json()
    assert body["custom"] is False
    assert body["sections"] == [{"kind": "suggestions", "provider": "roomencore"},
                                {"kind": "recent", "provider": "roomencore"},
                                {"kind": "recent", "provider": "fake"},
                                {"kind": "suggestions", "provider": "fake"}]
    assert {"kind": "playlists", "provider": "sonos", "provider_name": "Sonos",
            "status": "connected"} in body["options"]


def test_put_saves_and_home_follows(app_client):
    sections = [{"kind": "playlists", "provider": "sonos"},
                {"kind": "suggestions", "provider": "fake"}]
    r = app_client.put(URL, json={"sections": sections})
    assert r.status_code == 200 and r.json()["sections"] == sections and r.json()["custom"]
    assert app_client.changed == [1]
    shelves = app_client.get("/api/v1/music/home").json()["shelves"]
    assert [(s["title"], s["section"]) for s in shelves] == [
        ("Sonos playlists", "playlists"), ("Fake picks", "suggestions")]


def test_empty_layout_hides_everything(app_client):
    app_client.put(URL, json={"sections": []})
    assert app_client.get("/api/v1/music/home").json()["shelves"] == []


def test_delete_resets(app_client):
    app_client.put(URL, json={"sections": []})
    body = app_client.delete(URL).json()
    assert body["custom"] is False and len(body["sections"]) == 4
    assert app_client.changed == [1, 1]


@pytest.mark.parametrize("sections, status", [
    ([{"kind": "recent", "provider": "fake"}] * 2, 400),
    ([{"kind": "recent", "provider": "sonos"}], 400),
    ([{"kind": "recent", "provider": "gone"}], 400),
    ([{"kind": "albums", "provider": "fake"}], 422),
    ([{"kind": "recent", "provider": f"p{i}"} for i in range(21)], 422),
])
def test_put_rejects(app_client, sections, status):
    r = app_client.put(URL, json={"sections": sections})
    assert r.status_code == status
    assert app_client.get(URL).json()["custom"] is False


def test_stored_section_for_removed_provider_is_kept(app_client):
    app_client.put(URL, json={"sections": [{"kind": "playlists", "provider": "sonos"}]})
    app_client.app.state.registry.remove("sonos")
    assert app_client.get(URL).json()["sections"] == [{"kind": "playlists", "provider": "sonos"}]
    assert app_client.get("/api/v1/music/home").json()["shelves"] == []
