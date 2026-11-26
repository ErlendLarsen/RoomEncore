"""Providers, library, item, children and home routes (spec §7.7)."""
import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.music.home import build_home
from roomencore.music.model import Shelf
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry

from .conftest import AUTH, TOKEN


class EmptyHome(FakeProvider):
    async def home(self):
        return [Shelf("Nothing here", self.id, []), Shelf("Picks", self.id,
                                                          [self._album("a1")])]


def reg(*providers) -> Registry:
    r = Registry()
    for p in providers:
        r.add(p)
    return r


@pytest.fixture
def v2(tmp_path, fake, music):
    r = reg(FakeProvider("fake", page_size=2))
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    app.state.accounts.set("fake", {"user_token": "fake-user-token-123456"})
    with TestClient(app) as c:
        c.headers.update(AUTH)
        yield c


def test_providers_list_shape_without_secrets(v2):
    r = v2.get("/api/v1/music/providers")
    assert r.status_code == 200
    [p] = r.json()
    assert p["id"] == "fake" and p["name"] == "Fake" and p["status"] == "connected"
    assert "search" in p["capabilities"]
    assert p["library_kinds"] == ["playlist", "album", "track"]
    assert "fake-user-token-123456" not in r.text


def test_library_pages_with_cursor(v2):
    first = v2.get("/api/v1/music/fake/library/track").json()
    assert [i["title"] for i in first["items"]] == ["Track 1", "Track 2"]
    assert first["next"] == "2"
    second = v2.get("/api/v1/music/fake/library/track", params={"cursor": "2"}).json()
    assert second["items"][0]["title"] == "Track 3"


def test_item_and_children(v2):
    item = v2.get("/api/v1/music/items/fake:playlist:p1").json()
    assert item["title"] == "Playlist 1" and item["editable"] is True
    kids = v2.get("/api/v1/music/items/fake:playlist:p1/children").json()
    assert [i["entry_id"] for i in kids["items"]] == ["e1", "e2"]
    assert kids["next"] == "2"


def test_unknown_provider_is_409(v2):
    r = v2.get("/api/v1/music/nope/library/track")
    assert r.status_code == 409
    assert r.json()["error"] == "provider_not_connected"
    assert v2.get("/api/v1/music/items/nope:album:x").status_code == 409


def test_bad_ref_is_400(v2):
    assert v2.get("/api/v1/music/items/garbage").status_code == 400
    assert v2.get("/api/v1/music/items/fake:banana:x/children").status_code == 400


def test_home_route(v2):
    body = v2.get("/api/v1/music/home").json()
    assert body["shelves"][0]["title"] == "Fake picks"
    assert body["shelves"][0]["items"][0]["ref"] == "fake:album:a1"


def test_old_services_route_still_works(v2):
    assert v2.get("/api/v1/music/services").status_code == 200


async def test_home_drops_empty_and_slow_and_failing_shelves():
    r = reg(EmptyHome("apple"), FakeProvider("spotify", delay_s=5),
            FakeProvider("fake", fail=RuntimeError("secret")))
    shelves = await build_home(r, None, [], timeout_s=0.2)
    assert [s.title for s in shelves] == ["Picks"]


async def test_home_skips_disconnected_and_unsupported():
    off = FakeProvider("apple")
    off.set_status("needs_reconnect")
    shelves = await build_home(reg(off, FakeProvider("spotify", caps=set())), None, [])
    assert shelves == []
    assert off.calls["home"] == 0


class Unlinked(FakeProvider):
    async def sonos_linked(self):
        return False


class Broken(FakeProvider):
    async def sonos_linked(self):
        raise RuntimeError("speaker offline")


def test_providers_report_whether_sonos_can_play_from_the_account(tmp_path, fake, music):
    r = reg(FakeProvider("fake"), Unlinked("apple"), Broken("spotify"))
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    with TestClient(app) as c:
        c.headers.update(AUTH)
        got = {p["id"]: p["sonos_account"] for p in c.get("/api/v1/music/providers").json()}
    assert got == {"fake": None, "apple": False, "spotify": None}


def test_provider_home_is_that_service_only(v2):
    body = v2.get("/api/v1/music/fake/home").json()
    assert [s["provider"] for s in body["shelves"]] == ["fake"] * len(body["shelves"])
    assert body["shelves"][0]["title"] == "Fake picks"
    assert body["shelves"][0]["items"][0]["ref"] == "fake:album:a1"


def test_provider_home_unknown_is_409(v2):
    r = v2.get("/api/v1/music/nope/home")
    assert r.status_code == 409 and r.json()["error"] == "provider_not_connected"
