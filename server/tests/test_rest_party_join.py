from typing import Annotated

import pytest
from fastapi import Depends
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.music.providers.fake import FakeProvider
from roomencore.party.guest_auth import require_guest
from roomencore.party.model import Guest
from roomencore.party.ratelimit import SlidingLimiter

from .conftest import AUTH, TOKEN

JOIN = "/api/v1/party/join"


@pytest.fixture
def app(tmp_path, fake, music):
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), backend=fake, music=music)

    @app.get("/api/v1/guest-probe")
    async def probe(guest: Annotated[Guest, Depends(require_guest)]) -> dict:
        return {"id": guest.id, "name": guest.name}

    return app


@pytest.fixture
def anon(app):
    with TestClient(app) as c:
        yield c


def start(app, **kw):
    return app.state.party.start("RINCON_A", "spotify", **{"approval": True, "max_waiting": 3,
                                                           "max_total": None, **kw})


def test_join_returns_token_and_guest(app, anon):
    party = start(app)
    r = anon.post(JOIN, json={"code": party.code, "name": "  Ann  "})
    assert r.status_code == 200
    body = r.json()
    assert body["guest"]["name"] == "Ann" and body["token"]
    assert set(body["guest"]) == {"id", "name"}
    assert app.state.party.guest_by_token(body["token"]).name == "Ann"


def test_join_needs_no_api_token(app, anon):
    assert "authorization" not in anon.headers
    start(app)
    assert anon.post(JOIN, json={"code": "x", "name": "Ann"}).status_code == 404


def test_join_without_party_is_404(anon):
    r = anon.post(JOIN, json={"code": "x", "name": "Ann"})
    assert r.status_code == 404 and r.json()["error"] == "not_found"


def test_join_wrong_code_is_404(app, anon):
    start(app)
    assert anon.post(JOIN, json={"code": "nope", "name": "Ann"}).status_code == 404


@pytest.mark.parametrize("name", ["", "   ", "x" * 31])
def test_join_bad_name_is_400(app, anon, name):
    party = start(app)
    r = anon.post(JOIN, json={"code": party.code, "name": name})
    assert r.status_code == 400 and r.json()["error"] == "invalid_request"


def test_join_rate_limited_per_client(app, anon):
    party = start(app)
    for _ in range(10):
        assert anon.post(JOIN, json={"code": party.code, "name": "Ann"}).status_code == 200
    r = anon.post(JOIN, json={"code": party.code, "name": "Ann"})
    assert r.status_code == 429 and r.json()["error"] == "rate_limited"


def test_join_emits_party_changed(app, anon):
    party = start(app)
    events = []
    app.state.store.party_changed = lambda: events.append(1)
    anon.post(JOIN, json={"code": party.code, "name": "Ann"})
    assert events == [1]


def test_guest_token_works_on_guest_dependency_only(app, anon):
    party = start(app)
    token = anon.post(JOIN, json={"code": party.code, "name": "Ann"}).json()["token"]
    guest = {"Authorization": f"Bearer {token}"}
    assert anon.get("/api/v1/guest-probe", headers=guest).json()["name"] == "Ann"
    assert anon.get("/api/v1/state", headers=guest).status_code == 401


def test_api_token_is_not_a_guest_token(app, anon):
    start(app)
    assert anon.get("/api/v1/guest-probe", headers=AUTH).status_code == 401
    assert anon.get("/api/v1/guest-probe").status_code == 401


def test_blocked_guest_gets_403(app, anon):
    party = start(app)
    body = anon.post(JOIN, json={"code": party.code, "name": "Ann"}).json()
    app.state.party.set_blocked(body["guest"]["id"], True)
    r = anon.get("/api/v1/guest-probe", headers={"Authorization": f"Bearer {body['token']}"})
    assert r.status_code == 403 and r.json()["error"] == "blocked"


def test_new_party_invalidates_old_tokens(app, anon):
    party = start(app)
    token = anon.post(JOIN, json={"code": party.code, "name": "Ann"}).json()["token"]
    start(app)
    r = anon.get("/api/v1/guest-probe", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 401


def test_limiter_window_slides():
    now = [0.0]
    limiter = SlidingLimiter(2, 60, clock=lambda: now[0])
    assert limiter.hit("a") and limiter.hit("a") and not limiter.hit("a")
    assert limiter.hit("b")
    now[0] = 61
    assert limiter.hit("a")


@pytest.mark.parametrize("name", ["Ann\nBob", "\x00", "a‮b", "   "])
def test_join_rejects_control_characters(app, anon, name):
    party = start(app)
    r = anon.post(JOIN, json={"code": party.code, "name": name})
    assert r.status_code == 400 and r.json()["error"] == "invalid_request"


def test_limiter_forgets_idle_keys():
    now = [0.0]
    limiter = SlidingLimiter(2, 60, clock=lambda: now[0])
    for i in range(5000):
        limiter.hit(f"ip{i}")
    now[0] = 61
    limiter.hit("late")
    assert len(limiter._hits) < 100


def test_limiter_full_peeks_without_counting():
    now = [0.0]
    limiter = SlidingLimiter(1, 60, clock=lambda: now[0])
    assert not limiter.full("a")
    assert limiter.hit("a")
    assert limiter.full("a") and limiter.full("a")
    now[0] = 61
    assert not limiter.full("a")


def test_requests_stop_when_the_partys_service_is_signed_out(app, anon):
    class SignedOut(FakeProvider):
        works_signed_out = True

        def status(self):
            return "not_connected"

    app.state.registry.set_slot("apple", SignedOut("apple"))
    party = app.state.party.start("RINCON_A", "apple", approval=True, max_waiting=3,
                                  max_total=None)
    token = anon.post(JOIN, json={"code": party.code, "name": "Ann"}).json()["token"]
    r = anon.post("/api/v1/guest/requests", json={"ref": "apple:track:t1"},
                  headers={"Authorization": f"Bearer {token}"})
    assert (r.status_code, r.json()["error"]) == (409, "provider_not_connected")
