"""GET /music/{provider}/discover: reaches Spotify's SMAPI discover, never 500s."""
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.errors import NeedsLink
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.providers.smapi_provider import SmapiProvider
from roomencore.music.providers.spotify_web.provider import SpotifyWebProvider
from roomencore.music.ref_registry import Registry
from roomencore.music.wiring import SpotifySlot

from .conftest import AUTH, TOKEN
from .test_music_smapi_discover import Svc


class Accts:
    async def get(self, sid):
        return None


def client(tmp_path, fake, music, *providers):
    r = Registry()
    for p in providers:
        r.add(p)
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    c = TestClient(app)
    c.headers.update(AUTH)
    return c


def slot(svc):
    web = SpotifyWebProvider.__new__(SpotifyWebProvider)
    web.status = lambda: "not_connected"
    web._on_expired = None
    return SpotifySlot(web, SmapiProvider(svc, Accts()), lambda n: None)


def test_spotify_discover_reaches_smapi(tmp_path, fake, music):
    with client(tmp_path, fake, music, slot(Svc())) as c:
        body = c.get("/api/v1/music/spotify/discover").json()
    titles = [s["title"] for s in body["shelves"]]
    assert titles[0] == "Made for you" and "Charts" in titles
    assert {s["section"] for s in body["shelves"]} == {"discover"}
    assert body["shelves"][0]["provider"] == "spotify"


def test_discover_uses_smapi_even_when_web_connected(tmp_path, fake, music):
    sl = slot(Svc())
    sl.web.status = lambda: "connected"
    with client(tmp_path, fake, music, sl) as c:
        body = c.get("/api/v1/music/spotify/discover").json()
    assert body["shelves"][0]["title"] == "Made for you"


def test_provider_without_discover_is_empty(tmp_path, fake, music):
    with client(tmp_path, fake, music, FakeProvider("fake")) as c:
        assert c.get("/api/v1/music/fake/discover").json() == {"shelves": []}


def test_unknown_provider_like_home(tmp_path, fake, music):
    with client(tmp_path, fake, music) as c:
        assert c.get("/api/v1/music/nope/discover").status_code == \
            c.get("/api/v1/music/nope/home").status_code == 409


def test_expired_link_is_409(tmp_path, fake, music):
    svc = Svc()
    svc.fail["root"] = NeedsLink("x")
    with client(tmp_path, fake, music, slot(svc)) as c:
        r = c.get("/api/v1/music/spotify/discover")
        assert r.status_code == 409 and r.json()["error"] == "provider_auth_expired"
        again = c.get("/api/v1/music/spotify/discover")  # now needs_reconnect
        assert again.status_code == 409


def test_root_failure_gives_empty_shelves(tmp_path, fake, music):
    svc = Svc()
    svc.fail["root"] = RuntimeError("boom")
    with client(tmp_path, fake, music, slot(svc)) as c:
        assert c.get("/api/v1/music/spotify/discover").json() == {"shelves": []}


async def test_discover_root_failure_returns_empty():
    svc = Svc()
    svc.fail["root"] = RuntimeError("boom")
    assert await SmapiProvider(svc, Accts()).discover() == []


def web_on(sl):
    sl.web.status = lambda: "connected"
    return sl


def test_shelf_children_use_smapi_when_web_connected(tmp_path, fake, music):
    with client(tmp_path, fake, music, web_on(slot(Svc()))) as c:
        r = c.get("/api/v1/music/items/spotify:shelf:spotify:category:rock/children")
    assert r.status_code == 200
    assert [i["title"] for i in r.json()["items"]] == ["T spotify:playlist:ROCK1"]


def test_web_connected_smapi_unlinked_is_empty(tmp_path, fake, music):
    svc = Svc()
    svc.linked = lambda: False
    with client(tmp_path, fake, music, web_on(slot(svc))) as c:
        assert c.get("/api/v1/music/spotify/discover").json() == {"shelves": []}


def test_smapi_needs_reconnect_via_slot_is_409(tmp_path, fake, music):
    sl = slot(Svc())
    sl.smapi._expired = True
    with client(tmp_path, fake, music, web_on(sl)) as c:
        r = c.get("/api/v1/music/spotify/discover")
    assert r.status_code == 409 and r.json()["error"] == "provider_auth_expired"
