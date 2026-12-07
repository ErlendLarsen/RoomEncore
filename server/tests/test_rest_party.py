"""Host party routes: start/update/end, approve/reject/remove, block, rotate code."""
import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry

from .conftest import AUTH, TOKEN

URL = "/api/v1/party"
BODY = {"group_id": "RINCON_A", "service": "fake"}


@pytest.fixture
def app(tmp_path, fake, music):
    r = Registry()
    r.add(FakeProvider("fake", "Fake"))
    r.add(FakeProvider("mute", "Mute", caps=set()))
    return create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)


@pytest.fixture
def client(app):
    with TestClient(app) as c:
        c.headers.update(AUTH)
        c.events = []
        app.state.store.party_changed = lambda: c.events.append(1)
        yield c


@pytest.fixture
def party(client):
    return client.put(URL, json=BODY).json()


def make_request(client, app, guest, n=1, status="pending", queue=False):
    uri = f"x-fake:t{n}"
    if queue:
        client.portal.call(app.state.backend.enqueue, "RINCON_A", uri, None, "end")
    return app.state.party.add_request(guest.id, f"fake:track:t{n}", f"Track {n}", "A", None,
                                       uri, status)


def queue_uris(client, app):
    items, _ = client.portal.call(app.state.backend.get_queue, "RINCON_A", 0, 100)
    return [i.track.uri for i in items]


def test_no_party(client):
    assert client.get(URL).json() == {"active": False}


def test_start_party_defaults(client):
    r = client.put(URL, json=BODY)
    assert r.status_code == 200
    body = r.json()
    assert body["active"] is True
    assert (body["group_id"], body["service"], body["approval"]) == ("RINCON_A", "fake", True)
    assert (body["max_waiting"], body["max_total"]) == (3, None)
    assert body["join_path"] == f"/party#c={body['code']}"
    assert body["join_url"] == f"http://testserver/party#c={body['code']}"
    assert body["guests"] == [] and body["requests"] == []
    assert client.get(URL).json() == body
    assert client.events == [1]


def test_join_url_uses_public_url(client, party):
    client.put("/api/v1/settings/public-url", json={"url": "https://m.example.com/"})
    assert client.get(URL).json()["join_url"] == f"https://m.example.com/party#c={party['code']}"


@pytest.mark.parametrize("host", ["localhost", "127.0.0.1", "[::1]"])
def test_join_url_swaps_loopback_for_lan_address(client, party, monkeypatch, host):
    monkeypatch.setattr("roomencore.settings.public_url.lan_ip", lambda: "192.168.1.5")
    body = client.get(URL, headers={"host": f"{host}:8584"}).json()
    assert body["join_url"] == f"http://192.168.1.5:8584/party#c={party['code']}"


def test_join_url_keeps_loopback_without_a_lan_address(client, party, monkeypatch):
    monkeypatch.setattr("roomencore.settings.public_url.lan_ip", lambda: None)
    body = client.get(URL, headers={"host": "localhost:8584"}).json()
    assert body["join_url"] == f"http://localhost:8584/party#c={party['code']}"


def test_start_with_settings(client):
    body = client.put(URL, json={**BODY, "approval": False, "max_waiting": 5,
                                 "max_total": 20}).json()
    assert (body["approval"], body["max_waiting"], body["max_total"]) == (False, 5, 20)


def test_update_keeps_guests_and_code(client, app, party):
    guest, _ = app.state.party.add_guest("Ann")
    body = client.put(URL, json={**BODY, "group_id": "RINCON_B", "max_waiting": 7}).json()
    assert body["group_id"] == "RINCON_B" and body["max_waiting"] == 7
    assert body["code"] == party["code"] and body["approval"] is True
    assert [g["id"] for g in body["guests"]] == [guest.id]


def test_update_can_clear_max_total(client):
    client.put(URL, json={**BODY, "max_total": 9})
    assert client.put(URL, json={**BODY, "max_total": None}).json()["max_total"] is None
    assert client.put(URL, json=BODY).json()["max_total"] is None  # omitted: unchanged (still None)
    client.put(URL, json={**BODY, "max_total": 9})
    assert client.put(URL, json=BODY).json()["max_total"] == 9


def test_unknown_group_is_404(client):
    r = client.put(URL, json={**BODY, "group_id": "nope"})
    assert r.status_code == 404 and r.json()["error"] == "not_found"


@pytest.mark.parametrize("service", ["nope", "mute"])
def test_service_must_exist_and_search(client, service):
    r = client.put(URL, json={**BODY, "service": service})
    assert r.status_code == 400 and r.json()["error"] == "invalid_request"
    assert client.get(URL).json() == {"active": False}


@pytest.mark.parametrize("field,value", [("max_waiting", 0), ("max_waiting", 21),
                                         ("max_total", 0), ("max_total", 201)])
def test_limit_ranges(client, field, value):
    assert client.put(URL, json={**BODY, field: value}).status_code == 422


def test_delete_ends_party(client, app, party):
    app.state.party.add_guest("Ann")
    client.events.clear()
    assert client.delete(URL).status_code == 204
    assert client.get(URL).json() == {"active": False}
    assert app.state.party.guests() == [] and client.events == [1]
    assert client.delete(URL).status_code == 204


def test_rotate_code(client, app, party):
    guest, token = app.state.party.add_guest("Ann")
    body = client.post(f"{URL}/code").json()
    assert body["code"] != party["code"] and body["active"] is True
    assert app.state.party.guest_by_token(token) == guest


def test_routes_without_party_are_404(client):
    assert client.post(f"{URL}/code").status_code == 404
    assert client.post(f"{URL}/requests/1/approve").status_code == 404
    assert client.put(f"{URL}/guests/1", json={"blocked": True}).status_code == 404


def test_approve_queues_at_end(client, app, party):
    guest, _ = app.state.party.add_guest("Ann")
    client.portal.call(app.state.backend.enqueue, "RINCON_A", "x-other:1", None, "play_now")
    req = make_request(client, app, guest, 1)
    client.events.clear()
    r = client.post(f"{URL}/requests/{req.id}/approve")
    assert r.status_code == 200 and r.json()["status"] == "queued"
    assert queue_uris(client, app) == ["x-other:1", "x-fake:t1"]
    assert client.events == [1]
    assert client.get(URL).json()["requests"][0]["status"] == "queued"


def test_approve_only_pending(client, app, party):
    guest, _ = app.state.party.add_guest("Ann")
    req = make_request(client, app, guest, status="queued")
    r = client.post(f"{URL}/requests/{req.id}/approve")
    assert r.status_code == 409 and r.json()["error"] == "conflict"
    assert client.post(f"{URL}/requests/999/approve").status_code == 404


def test_reject(client, app, party):
    guest, _ = app.state.party.add_guest("Ann")
    req = make_request(client, app, guest)
    assert client.post(f"{URL}/requests/{req.id}/reject").status_code == 204
    assert app.state.party.request(req.id).status == "rejected"
    assert client.post(f"{URL}/requests/{req.id}/reject").status_code == 409


def test_remove_deletes_from_queue_after_current(client, app, party):
    guest, _ = app.state.party.add_guest("Ann")
    client.portal.call(app.state.backend.enqueue, "RINCON_A", "x-fake:t1", None, "play_now")
    played = make_request(client, app, guest, 1, "queued")  # same uri as the current track
    waiting = make_request(client, app, guest, 2, "queued", queue=True)
    client.events.clear()
    assert client.delete(f"{URL}/requests/{waiting.id}").status_code == 204
    assert queue_uris(client, app) == ["x-fake:t1"]
    assert app.state.party.request(waiting.id).status == "removed" and client.events == [1]
    assert client.delete(f"{URL}/requests/{played.id}").status_code == 204
    assert queue_uris(client, app) == ["x-fake:t1"]  # the playing track is not removed
    assert app.state.party.request(played.id).status == "removed"
    assert client.delete(f"{URL}/requests/999").status_code == 404


def test_remove_pending_request(client, app, party):
    guest, _ = app.state.party.add_guest("Ann")
    req = make_request(client, app, guest)
    assert client.delete(f"{URL}/requests/{req.id}").status_code == 204
    assert app.state.party.request(req.id).status == "removed"


def test_block_and_unblock(client, app, party):
    guest, _ = app.state.party.add_guest("Ann")
    req = make_request(client, app, guest)
    client.events.clear()
    r = client.put(f"{URL}/guests/{guest.id}", json={"blocked": True})
    assert r.status_code == 200 and r.json()["blocked"] is True
    assert app.state.party.request(req.id).status == "rejected" and client.events == [1]
    assert client.get(URL).json()["guests"][0]["blocked"] is True
    r = client.put(f"{URL}/guests/{guest.id}", json={"blocked": False})
    assert r.json()["blocked"] is False
    assert client.put(f"{URL}/guests/999", json={"blocked": True}).status_code == 404


def test_host_routes_need_the_api_token(client, app, party):
    _, token = app.state.party.add_guest("Ann")
    for headers in ({"Authorization": ""}, {"Authorization": f"Bearer {token}"}):
        assert client.get(URL, headers=headers).status_code == 401
        assert client.put(URL, json=BODY, headers=headers).status_code == 401
        assert client.delete(URL, headers=headers).status_code == 401


def test_update_with_null_approval_or_max_waiting_keeps_them(client):
    client.put(URL, json={**BODY, "approval": False, "max_waiting": 5})
    r = client.put(URL, json={**BODY, "approval": None, "max_waiting": None})
    assert r.status_code == 200
    assert (r.json()["approval"], r.json()["max_waiting"]) == (False, 5)
