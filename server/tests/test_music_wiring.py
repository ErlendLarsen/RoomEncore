"""The shipped server's provider set: Apple, Spotify (web API or Sonos link) and Sonos."""
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.music.ref_registry import Registry
from roomencore.music.wiring import real_build

from .conftest import AUTH, TOKEN


class StubSmapi:
    """Stands in for SmapiService: linked or not, nothing else."""

    def __init__(self, linked: bool) -> None:
        self._linked = linked

    def linked(self) -> bool:
        return self._linked


def make(tmp_path, fake, music, linked=False, events=None):
    registry = Registry()
    sent = events if events is not None else []
    build = real_build(fake, tmp_path, registry, StubSmapi(linked), sent.append)
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music,
                     registry=registry, build=build)
    return TestClient(app, headers=AUTH), app


def statuses(c) -> dict:
    return {p["id"]: p["status"] for p in c.get("/api/v1/music/providers").json()}


def test_lists_apple_spotify_and_sonos(tmp_path, fake, music):
    c, _ = make(tmp_path, fake, music)
    with c:
        assert statuses(c) == {"apple": "not_connected", "spotify": "not_connected",
                               "sonos": "connected"}


def test_spotify_is_connected_through_the_sonos_link(tmp_path, fake, music):
    c, _ = make(tmp_path, fake, music, linked=True)
    with c:
        assert statuses(c)["spotify"] == "connected"
        caps = {p["id"]: p["capabilities"] for p in c.get("/api/v1/music/providers").json()}
        assert caps["spotify"] == ["search"]


def test_spotify_uses_the_web_api_once_signed_in(tmp_path, fake, music):
    c, app = make(tmp_path, fake, music, linked=True)
    with c:
        app.state.accounts.set("spotify_web", {"refresh_token": "r", "client_id": "x"})
        caps = {p["id"]: p["capabilities"] for p in c.get("/api/v1/music/providers").json()}
        assert "library" in caps["spotify"]


def test_client_id_starts_the_web_sign_in_even_with_the_sonos_link(tmp_path, fake, music):
    c, _ = make(tmp_path, fake, music, linked=True)
    with c:
        r = c.post("/api/v1/music/accounts/spotify/connect", json={"client_id": "abc"})
        assert r.status_code == 200 and r.json()["step"] == "paste_url"


def test_expired_web_sign_in_falls_back_to_the_sonos_link_with_a_notice(tmp_path, fake, music):
    events: list = []
    c, app = make(tmp_path, fake, music, linked=True, events=events)
    with c:
        app.state.accounts.set("spotify_web", {"refresh_token": "r", "client_id": "x"})
        slot = app.state.registry.peek("spotify")
        slot.web._expired = True
        slot.web._on_expired()
        assert statuses(c)["spotify"] == "connected"
        caps = {p["id"]: p["capabilities"] for p in c.get("/api/v1/music/providers").json()}
        assert caps["spotify"] == ["search"]
        assert events == [{"type": "notice", "code": "spotify_fallback"}]
