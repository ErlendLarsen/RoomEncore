"""Guest routes: party status, search and song requests."""
import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry

from .conftest import AUTH, TOKEN

G = "/api/v1/guest"


@pytest.fixture
def app(tmp_path, fake, music):
    r = Registry()
    r.add(FakeProvider("fake", "Fake"))
    r.add(FakeProvider("other", "Other"))
    return create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)


@pytest.fixture
def client(app):
    with TestClient(app) as c:
        c.events = []
        app.state.store.party_changed = lambda: c.events.append(1)
        yield c


def start(client, **settings):
    body = {"group_id": "RINCON_A", "service": "fake", **settings}
    return client.put("/api/v1/party", json=body, headers=AUTH).json()


@pytest.fixture
def guest(client):
    party = start(client)
    body = client.post("/api/v1/party/join", json={"code": party["code"], "name": "Ann"}).json()
    client.guest_id = body["guest"]["id"]
    return {"Authorization": f"Bearer {body['token']}"}


def queue_uris(client, app):
    items, _ = client.portal.call(app.state.backend.get_queue, "RINCON_A", 0, 100)
    return [i.track.uri for i in items]


def request(client, guest, n):
    return client.post(f"{G}/requests", json={"ref": f"fake:track:t{n}"}, headers=guest)


def test_party_status(client, guest):
    body = client.get(f"{G}/party", headers=guest).json()
    assert body == {"speaker": "Living Room", "service": "fake", "approval": True,
                    "limits": {"max_waiting": 3, "max_total": None}, "now_playing": None,
                    "mine": [], "waiting": 0, "total": 0}


def test_guest_token_dies_with_the_party(client, guest):
    client.delete("/api/v1/party", headers=AUTH)
    assert client.get(f"{G}/party", headers=guest).status_code == 401  # tokens died with it


def test_now_playing(client, app, guest):
    client.portal.call(app.state.backend.enqueue, "RINCON_A", "x-fake:seed", None, "play_now")
    body = client.get(f"{G}/party", headers=guest).json()
    assert body["now_playing"]["title"]


def test_search_tracks_of_party_service(client, guest):
    body = client.get(f"{G}/search", params={"q": "Track 2"}, headers=guest).json()
    assert body["items"] == [{"ref": "fake:track:t2", "title": "Track 2",
                              "artist": "Fake Artist", "album": None, "art": None}]


def test_search_pages_with_a_cursor(client, guest):
    seen, cursor = [], None
    for _ in range(20):
        params = {"q": "Track", "limit": 1, **({"cursor": cursor} if cursor else {})}
        body = client.get(f"{G}/search", params=params, headers=guest).json()
        seen += [i["ref"] for i in body["items"]]
        cursor = body["next"]
        if cursor is None:
            break
    assert len(seen) > 1 and len(seen) == len(set(seen))
    assert cursor is None


def test_search_limit_capped(client, guest):
    assert client.get(f"{G}/search", params={"q": "Track", "limit": 2},
                      headers=guest).json()["items"].__len__() == 2
    assert client.get(f"{G}/search", params={"q": "Track", "limit": 26},
                      headers=guest).status_code == 422


def test_request_needs_approval(client, app, guest):
    r = request(client, guest, 1)
    assert r.status_code == 201
    body = r.json()
    assert body["status"] == "pending" and body["title"] == "Track 1"
    assert queue_uris(client, app) == []
    mine = client.get(f"{G}/party", headers=guest).json()
    assert (mine["waiting"], mine["total"], len(mine["mine"])) == (1, 1, 1)
    assert client.events[-1] == 1


def test_request_auto_queues_without_approval(client, app, guest):
    client.put("/api/v1/party", json={"group_id": "RINCON_A", "service": "fake",
                                      "approval": False}, headers=AUTH)
    r = request(client, guest, 1)
    assert r.status_code == 201 and r.json()["status"] == "queued"
    assert queue_uris(client, app) == [r.json()["uri"]]


def test_waiting_limit_then_freed_when_song_plays(client, app, guest):
    client.put("/api/v1/party", json={"group_id": "RINCON_A", "service": "fake",
                                      "approval": False, "max_waiting": 2}, headers=AUTH)
    assert request(client, guest, 1).status_code == 201
    assert request(client, guest, 2).status_code == 201
    r = request(client, guest, 3)
    assert r.status_code == 422 and r.json()["error"] == "limit_waiting"
    client.portal.call(app.state.backend.queue_play, "RINCON_A", 0)
    assert request(client, guest, 3).status_code == 201


def test_total_limit(client, app, guest):
    client.put("/api/v1/party", json={"group_id": "RINCON_A", "service": "fake",
                                      "approval": False, "max_total": 1}, headers=AUTH)
    assert request(client, guest, 1).status_code == 201
    r = request(client, guest, 2)
    assert r.status_code == 422 and r.json()["error"] == "limit_total"


def test_blocked_guest_403(client, app, guest):
    app.state.party.set_blocked(client.guest_id, True)
    for r in (client.get(f"{G}/party", headers=guest), request(client, guest, 1)):
        assert r.status_code == 403 and r.json()["error"] == "blocked"


def test_guest_token_not_valid_on_host_routes(client, guest):
    assert client.get("/api/v1/state", headers=guest).status_code == 401
    assert client.get("/api/v1/party", headers=guest).status_code == 401


def test_api_token_not_valid_on_guest_routes(client, guest):
    assert client.get(f"{G}/party", headers=AUTH).status_code == 401
    assert client.post(f"{G}/requests", json={"ref": "fake:track:t1"},
                       headers=AUTH).status_code == 401


def test_wrong_service_ref_is_400(client, guest):
    r = client.post(f"{G}/requests", json={"ref": "other:track:t1"}, headers=guest)
    assert r.status_code == 400 and r.json()["error"] == "invalid_request"


def test_non_track_ref_is_400(client, guest):
    r = client.post(f"{G}/requests", json={"ref": "fake:album:a1"}, headers=guest)
    assert r.status_code == 400 and r.json()["error"] == "invalid_request"


def test_parallel_requests_cannot_pass_the_limit(client, app, guest, monkeypatch):
    import asyncio

    import httpx

    client.put("/api/v1/party", json={"group_id": "RINCON_A", "service": "fake",
                                      "approval": False, "max_waiting": 2}, headers=AUTH)
    provider = app.state.registry.peek("fake")
    real_item = provider.item

    async def slow_item(ref):
        await asyncio.sleep(0.01)
        return await real_item(ref)

    monkeypatch.setattr(provider, "item", slow_item)

    async def burst():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
            rs = await asyncio.gather(*(c.post(f"{G}/requests", headers=guest,
                                               json={"ref": f"fake:track:t{n}"})
                                        for n in range(1, 6)))
        return [r.status_code for r in rs]

    codes = client.portal.call(burst)
    assert codes.count(201) == 2 and len(queue_uris(client, app)) == 2


def test_guest_blocked_mid_request_adds_nothing(client, app, guest, monkeypatch):
    provider = app.state.registry.peek("fake")
    real_target = provider.sonos_target

    async def block_then_target(ref):
        app.state.party.set_blocked(client.guest_id, True)
        return await real_target(ref)

    monkeypatch.setattr(provider, "sonos_target", block_then_target)
    r = request(client, guest, 1)
    assert r.status_code == 403
    assert app.state.party.guest_requests(client.guest_id) == []
