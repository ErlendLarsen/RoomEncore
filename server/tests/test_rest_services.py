"""Adding and removing Sonos music services (fake catalogue, fake speakers)."""
import asyncio
import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.errors import SpeakerError
from roomencore.model import MediaItem
from roomencore.music.accounts import AccountStore
from roomencore.music.catalog import ServiceShelf, SonosCatalogue
from roomencore.music.fake import FakeCatalogue
from roomencore.music.ref_registry import Registry
from roomencore.music.service_items import ServiceInfo
from roomencore.music.sonos_accounts import SonosAccounts
from roomencore.music.tokens import TokenFile
from roomencore.sonos.fake import FakeBackend

TOKEN = "test-token"
AUTH = {"Authorization": f"Bearer {TOKEN}"}
CATALOG = "/api/v1/music/catalog"


def _app(tmp_path, backend, infos=None):
    accounts = SonosAccounts(backend, tmp_path / "sonos-accounts.json")
    catalogue = FakeCatalogue(TokenFile(tmp_path / "music-tokens.json"), accounts, infos)
    registry = Registry()
    shelf = ServiceShelf(catalogue, AccountStore(tmp_path / "music-accounts.json"), registry)
    return create_app(Settings(data_dir=tmp_path, token=TOKEN), backend=backend,
                      registry=registry, shelf=shelf, sonos_accounts=accounts)


@pytest.fixture
def backend():
    return FakeBackend([("RINCON_A", "Living Room")])


@pytest.fixture
def client(tmp_path, backend):
    with TestClient(_app(tmp_path, backend), headers=AUTH) as c:
        yield c


def _providers(client):
    return {p["id"]: p for p in client.get("/api/v1/music/providers").json()}


def _favourite(sid):
    return MediaItem(id="f", title="Saved", subtitle=None, art_url=None, kind="favorite",
                     service="Sonos", uri=f"x-sonosapi-stream:x?sid={sid}&sn=1", metadata=None)


def test_catalogue_lists_by_name(client):
    assert client.get(CATALOG).json() == [
        {"id": 902, "name": "Demo Podcasts", "login": False, "added": False, "suggested": False},
        {"id": 901, "name": "Demo Radio", "login": False, "added": False, "suggested": False},
        {"id": 903, "name": "Demo Streams", "login": True, "added": False, "suggested": False}]


def test_services_seen_in_favourites_come_first(client, backend):
    backend.favorites = [_favourite(903)]
    rows = client.get(CATALOG).json()
    assert [r["id"] for r in rows] == [903, 902, 901] and rows[0]["suggested"]


def test_listing_works_without_a_speaker(client, backend):
    async def offline():
        raise SpeakerError("no speaker available")
    backend.get_favorites = offline
    rows = client.get(CATALOG).json()
    assert len(rows) == 3 and not any(r["suggested"] for r in rows)


def test_spotify_apple_and_other_sign_ins_are_never_offered(tmp_path, backend):
    infos = [ServiceInfo(9, "Spotify", "AppLink"), ServiceInfo(204, "Apple Music", "AppLink"),
             ServiceInfo(5, "Old", "UserId"), ServiceInfo(7, "Linked", "DeviceLink")]
    with TestClient(_app(tmp_path, backend, infos), headers=AUTH) as c:
        assert [r["id"] for r in c.get(CATALOG).json()] == [7]
        assert c.post(f"{CATALOG}/9").status_code == 404
        assert c.post(f"{CATALOG}/5").status_code == 404


def test_add_shows_the_provider(client):
    res = client.post(f"{CATALOG}/901")
    assert res.status_code == 201
    row = res.json()
    assert row == {"id": "s901", "name": "Demo Radio", "status": "connected",
                   "capabilities": ["library", "search"], "library_kinds": ["browse"],
                   "sonos_account": None, "service_id": 901}
    assert _providers(client)["s901"] == row
    assert client.post(f"{CATALOG}/901").status_code == 201
    assert [r["added"] for r in client.get(CATALOG).json()] == [False, True, False]
    page = client.get("/api/v1/music/s901/library/browse").json()
    assert page["items"]


def test_sign_in(client):
    assert client.post(f"{CATALOG}/903").json()["status"] == "not_connected"
    step = client.post("/api/v1/music/accounts/s903/connect", json={}).json()
    assert step["step"] == "open_url" and step["url"]
    assert client.post("/api/v1/music/accounts/s903/complete", json={}).json() == {"step": "done"}
    assert _providers(client)["s903"]["status"] == "connected"
    assert client.delete("/api/v1/music/accounts/s903").status_code == 204
    assert _providers(client)["s903"]["status"] == "not_connected"


def test_added_services_survive_a_restart(tmp_path, backend):
    with TestClient(_app(tmp_path, backend), headers=AUTH) as c:
        c.post(f"{CATALOG}/901")
    stored = json.loads((tmp_path / "music-accounts.json").read_text())["services"]
    assert stored == {"901": {"name": "Demo Radio", "auth": "Anonymous"}}
    with TestClient(_app(tmp_path, backend, infos=[]), headers=AUTH) as c:  # no catalogue needed
        assert _providers(c)["s901"]["status"] == "connected"


def test_remove_forgets_the_service_and_its_sign_in(tmp_path, client):
    client.post(f"{CATALOG}/903")
    client.post("/api/v1/music/accounts/s903/connect", json={})
    client.post("/api/v1/music/accounts/s903/complete", json={})
    assert client.delete(f"{CATALOG}/903").status_code == 204
    assert "s903" not in _providers(client)
    assert json.loads((tmp_path / "music-tokens.json").read_text()) == {}
    res = client.get("/api/v1/music/items/s903:station:x")
    assert res.status_code == 409 and res.json()["error"] == "provider_not_connected"
    assert client.post(f"{CATALOG}/903").json()["status"] == "not_connected"


def test_unknown_ids(client):
    assert client.post(f"{CATALOG}/1234").status_code == 404
    assert client.delete(f"{CATALOG}/1234").status_code == 404
    assert client.delete(f"{CATALOG}/901").status_code == 404  # never added


def test_a_party_cannot_use_an_added_service(client):
    client.post(f"{CATALOG}/901")
    group = next(iter(client.get("/api/v1/state").json()["groups"]))
    res = client.put("/api/v1/party", json={"group_id": group, "service": "s901"})
    assert res.status_code == 400 and res.json()["error"] == "invalid_request"


def _speaker(xml, reads=None):
    """A speaker answering ListAvailableServices."""
    def list_services():
        if reads is not None:
            reads.append(1)
        return {"AvailableServiceDescriptorList": xml}
    return SimpleNamespace(musicServices=SimpleNamespace(ListAvailableServices=list_services))


SERVICES = """<Services>
  <Service Id="277" Name="Radio"><Policy Auth="Anonymous"/></Service>
  <Service Id="x" Name="Bad id"><Policy Auth="Anonymous"/></Service>
  <Service Id="5" Name="No policy"/>
  <Service Id="6"><Policy Auth="Anonymous"/></Service>
</Services>"""


def _sonos_catalogue(tmp_path, backend, device):
    return SonosCatalogue(device, TokenFile(tmp_path / "t.json"),
                          SonosAccounts(backend, tmp_path / "a.json"))


def test_sonos_catalogue_reads_the_configured_speaker(tmp_path, backend):
    reads = []
    speaker = _speaker(SERVICES, reads)
    catalogue = _sonos_catalogue(tmp_path, backend, lambda: speaker)
    assert catalogue.all() == [ServiceInfo(277, "Radio", "Anonymous")]
    catalogue.all()
    assert len(reads) == 1
    assert catalogue.provider(catalogue.all()[0]).id == "s277"
    tokens = TokenFile(tmp_path / "t.json")
    tokens.save_token_pair("277", "house", ("a", "b"))
    catalogue.forget(277)
    assert not tokens.has_service("277")


@pytest.mark.parametrize("device", [None, _speaker("not xml")])
def test_sonos_catalogue_without_a_readable_speaker(tmp_path, backend, device):
    with pytest.raises(SpeakerError, match="could not read the service list"):
        _sonos_catalogue(tmp_path, backend, lambda: device).all()


@pytest.mark.parametrize(("method", "path"), [("get", CATALOG), ("post", f"{CATALOG}/1")])
def test_an_empty_catalogue_is_never_read_on_the_event_loop(tmp_path, backend, method, path):
    on_loop = []

    def list_services():
        try:
            asyncio.get_running_loop()
            on_loop.append(True)
        except RuntimeError:
            on_loop.append(False)
        return {"AvailableServiceDescriptorList": "<Services/>"}

    speaker = SimpleNamespace(musicServices=SimpleNamespace(ListAvailableServices=list_services))
    catalogue = _sonos_catalogue(tmp_path, backend, lambda: speaker)
    shelf = ServiceShelf(catalogue, AccountStore(tmp_path / "music-accounts.json"), Registry())
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), backend=backend, shelf=shelf,
                     sonos_accounts=SonosAccounts(backend, tmp_path / "s.json"))
    with TestClient(app, headers=AUTH) as c:
        getattr(c, method)(path)
    assert on_loop and not any(on_loop)
