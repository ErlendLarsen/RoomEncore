"""The public finish route: the relay sign-in's last step, authorised by its state."""
import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.music.providers.spotify_web import pkce
from roomencore.music.providers.spotify_web.provider import SpotifyWebProvider

from .conftest import AUTH, TOKEN

FINISH = "/api/v1/music/spotify/finish"
ORIGIN = "https://roomencore.local"


class NoSonos:
    async def get(self, sid):
        return None


@pytest.fixture
def client(tmp_path, fake, music, monkeypatch):
    async def exchange(session, client_id, code, verifier, token_url=None, redirect_uri=None):
        return {"access_token": "a", "refresh_token": "r"}

    monkeypatch.setattr(pkce, "exchange", exchange)
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music,
                     build={"spotify": lambda acc: SpotifyWebProvider(acc, NoSonos())})
    with TestClient(app) as c:  # no auth header by default
        yield c


def start(client) -> str:
    r = client.post("/api/v1/music/accounts/spotify/connect", headers=AUTH, json={
        "client_id": "cid", "mode": "relay", "origin": ORIGIN})
    assert r.status_code == 200
    return pkce.parse_qs(pkce.urlparse(r.json()["url"]).query)["state"][0]


def connected(client) -> bool:
    rows = client.get("/api/v1/music/providers", headers=AUTH).json()
    return {p["id"]: p["status"] for p in rows}["spotify"] == "connected"


def test_finish_needs_no_token_and_connects(client):
    state = start(client)
    r = client.post(FINISH, json={"redirect_url": f"{ORIGIN}/x?code=c&state={state}"})
    assert r.status_code == 200 and r.json() == {"step": "done"}
    assert connected(client)


def test_wrong_state_is_refused_and_keeps_the_attempt(client):
    state = start(client)
    r = client.post(FINISH, json={"redirect_url": f"{ORIGIN}/x?code=SECRETCODE&state=wrong"})
    assert r.status_code == 400 and r.json()["error"] == "invalid_request"
    assert "SECRETCODE" not in r.text and not connected(client)
    ok = client.post(FINISH, json={"redirect_url": f"{ORIGIN}/x?code=c&state={state}"})
    assert ok.status_code == 200 and connected(client)


def test_finish_without_an_attempt_is_refused(client):
    r = client.post(FINISH, json={"redirect_url": f"{ORIGIN}/x?code=c&state=s"})
    assert r.status_code == 400 and r.json()["error"] == "invalid_request"


def test_a_bad_body_is_refused_without_echo(client):
    r = client.post(FINISH, json=["SECRETCODE"])
    assert r.status_code == 400 and "SECRETCODE" not in r.text


def test_other_music_routes_still_need_a_token(client):
    assert client.get("/api/v1/music/providers").status_code == 401
    assert client.post("/api/v1/music/accounts/spotify/complete", json={}).status_code == 401
