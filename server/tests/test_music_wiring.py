"""The shipped server's provider set: Apple, Spotify (web API or Sonos link) and Sonos."""
import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.model import MediaItem
from roomencore.music.model import Item, Page, Shelf
from roomencore.music.providers.spotify_web.client import ACCOUNT
from roomencore.music.ref_registry import Registry
from roomencore.music.sonos_accounts import SonosAccounts
from roomencore.music.wiring import real_build

from .conftest import AUTH, TOKEN


class StubSmapi:
    """Stands in for SmapiService: linked or not, and a one-playlist library."""

    def __init__(self, linked: bool) -> None:
        self._linked = linked

    def linked(self) -> bool:
        return self._linked

    async def containers(self, cid):
        return [("lib:pl", "Playlists")] if cid == "root" else []

    async def browse(self, cid, index, count):
        mix = MediaItem(id="spotify:playlist:P1", title="Mix", subtitle=None, art_url=None,
                        kind="playlist", service="Spotify", uri="", metadata=None)
        return ([mix], 1) if cid == "lib:pl" else ([], 0)


def make(tmp_path, fake, music, linked=False, events=None, smapi=None):
    registry = Registry()
    sent = events if events is not None else []
    build = real_build(fake, SonosAccounts(fake, tmp_path / "a.json"), registry,
                       smapi or StubSmapi(linked), sent.append)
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
        assert caps["spotify"] == ["library", "links", "recommendations", "search"]


def test_the_sonos_link_has_a_spotify_library(tmp_path, fake, music):
    c, _ = make(tmp_path, fake, music, linked=True)
    with c:
        [sp] = [p for p in c.get("/api/v1/music/providers").json() if p["id"] == "spotify"]
        assert sp["library_kinds"] == ["playlists", "albums", "tracks"]
        r = c.get("/api/v1/music/spotify/library/playlists")
        assert r.status_code == 200
        [item] = r.json()["items"]
        assert (item["ref"], item["title"], item["kind"]) == (
            "spotify:playlist:spotify:playlist:P1", "Mix", "playlist")
        assert r.json()["next"] is None
        assert c.get("/api/v1/music/spotify/library/albums").json() == {"items": [], "next": None}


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
        assert caps["spotify"] == ["library", "links", "recommendations", "search"]
        assert events == [{"type": "notice", "code": "spotify_fallback"}]


@pytest.mark.parametrize("web", [False, True])
def test_home_shows_spotify_suggestions_from_the_sonos_link(tmp_path, fake, music, web):
    c, app = make(tmp_path, fake, music, linked=True)
    with c:
        slot = app.state.registry.peek("spotify")
        shelf = Shelf("Made for you", "spotify",
                      [Item(ref="spotify:playlist:x", kind="playlist", title="Discover Weekly",
                            provider="spotify")], "suggestions")

        async def mine():
            return [shelf]

        async def broken():
            raise RuntimeError("web down")

        slot.smapi.home, slot.web.home = mine, broken
        if web:
            app.state.accounts.set("spotify_web", {"refresh_token": "r", "client_id": "x"})
        titles = [s["title"] for s in c.get("/api/v1/music/home").json()["shelves"]]
        assert titles == ["Made for you"]


def _spy(provider, log, name):
    async def item(ref):
        log.append((name, "item", ref))
        return Item(ref=ref, kind="album", title=name, provider="spotify")

    async def children(ref, cursor=None):
        log.append((name, "children", ref))
        return Page([])

    provider.item, provider.children = item, children


@pytest.mark.parametrize("linked", [True, False])
def test_albums_and_artists_come_from_the_sonos_link_when_connected(tmp_path, fake, music, linked):
    c, app = make(tmp_path, fake, music, linked=linked)
    with c:
        app.state.accounts.set("spotify_web", {"refresh_token": "r", "client_id": "x"})
        slot = app.state.registry.peek("spotify")
        log: list = []
        _spy(slot.smapi, log, "smapi")
        _spy(slot.web, log, "web")
        for kind in ("album", "artist", "playlist"):
            c.get(f"/api/v1/music/items/spotify:{kind}:x")
            c.get(f"/api/v1/music/items/spotify:{kind}:x/children")
        who = "smapi" if linked else "web"
        assert [p for p, _, _ in log] == [who] * 4 + ["web"] * 2
        caps = {p["id"]: p["capabilities"] for p in c.get("/api/v1/music/providers").json()}
        assert ("links" in caps["spotify"]) is linked


def test_an_expired_sonos_link_has_no_links_capability(tmp_path, fake, music):
    c, app = make(tmp_path, fake, music, linked=True)
    with c:
        app.state.registry.peek("spotify").smapi._expired = True
        caps = {p["id"]: p["capabilities"] for p in c.get("/api/v1/music/providers").json()}
        assert "links" not in caps["spotify"]


def test_providers_report_own_app_for_spotify_only(tmp_path, fake, music):
    c, _ = make(tmp_path, fake, music, linked=True)
    with c:
        got = {p["id"]: p.get("own_app") for p in c.get("/api/v1/music/providers").json()}
        assert got["spotify"] is False and got["apple"] is None and got["sonos"] is None
        app_slot = c.app.state.registry.peek("spotify")
        app_slot.web._accounts.set(ACCOUNT, {"client_id": "c", "refresh_token": "r"})
        got = {p["id"]: p.get("own_app") for p in c.get("/api/v1/music/providers").json()}
        assert got["spotify"] is True
        app_slot.web._expired = True
        got = {p["id"]: p.get("own_app") for p in c.get("/api/v1/music/providers").json()}
        assert got["spotify"] is False
