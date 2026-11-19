import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.model import MediaItem
from roomencore.music.fake import FakeProvider
from roomencore.music.registry import Music
from roomencore.music.smapi import SmapiService
from roomencore.music.tokens import TokenFile
from tests.conftest import TOKEN
from tests.test_music_smapi import StandIn


def item(id, title, kind="track", service="Apple Music", subtitle="Artist"):
    return MediaItem(id=id, title=title, subtitle=subtitle, art_url=None, kind=kind,
                     service=service, uri=f"uri:{id}", metadata=None)


def test_search_returns_a_section_per_service(client):
    r = client.get("/api/v1/music/search", params={"q": "love"})
    assert r.status_code == 200
    sections = r.json()["sections"]
    assert [s["service"] for s in sections] == ["Apple Music", "Spotify"]
    assert sections[0]["items"][0]["title"] == "Love Song"


def test_search_kinds_filter(client):
    r = client.get("/api/v1/music/search", params={"q": "love", "kinds": "album"})
    items = r.json()["sections"][0]["items"]
    assert [i["kind"] for i in items] == ["album"]


@pytest.mark.parametrize("params", [
    {"q": "x", "kinds": "bogus"}, {"q": ""}, {"q": "x", "limit": 0}, {"q": "x", "limit": 51},
    {"q": "x" * 201}])
def test_search_validation(client, params):
    assert client.get("/api/v1/music/search", params=params).status_code == 422


def test_music_needs_token(client):
    r = client.get("/api/v1/music/search", params={"q": "x"}, headers={"Authorization": ""})
    assert r.status_code == 401


def test_album_route(client):
    r = client.get("/api/v1/music/albums/Apple%20Music/al1")
    assert r.status_code == 200
    body = r.json()
    assert body["album"]["id"] == "al1"
    assert [t["id"] for t in body["tracks"]] == ["t1"]


def test_album_unknown_is_404(client):
    assert client.get("/api/v1/music/albums/Apple%20Music/nope").status_code == 404
    assert client.get("/api/v1/music/albums/Nope/al1").status_code == 404


def test_services_list(client):
    r = client.get("/api/v1/music/services")
    assert r.json() == [{"name": "Apple Music", "kind": "catalogue", "linked": True},
                        {"name": "Spotify", "kind": "smapi", "linked": False}]


def test_link_round_trip(client):
    r = client.post("/api/v1/music/services/Spotify/link")
    assert r.status_code == 200 and r.json() == {"url": "https://link.example/code"}
    r = client.post("/api/v1/music/services/Spotify/link/complete")
    assert r.json() == {"linked": True}
    services = {s["name"]: s for s in client.get("/api/v1/music/services").json()}
    assert services["Spotify"]["linked"] is True


def test_link_unknown_service_404(client):
    assert client.post("/api/v1/music/services/Nope/link").status_code == 404
    assert client.post("/api/v1/music/services/Nope/link/complete").status_code == 404


def test_link_on_catalogue_is_400(client):
    assert client.post("/api/v1/music/services/Apple%20Music/link").status_code == 400
    assert client.post("/api/v1/music/services/Apple%20Music/link/complete").status_code == 400


def _client_with(tmp_path, fake, provider):
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), backend=fake,
                     music=Music([provider]))
    return TestClient(app, headers={"Authorization": f"Bearer {TOKEN}"})


def test_link_failure_maps_to_speaker_error_without_leaking(tmp_path, fake):
    spotify = FakeProvider("Spotify", [], linkable=True)

    async def boom():
        raise RuntimeError("SECRET code 1234")
    spotify.begin_link = boom
    with _client_with(tmp_path, fake, spotify) as c:
        r = c.post("/api/v1/music/services/Spotify/link")
    assert r.status_code == 502 and r.json()["error"] == "speaker_error"
    assert "SECRET" not in r.text and "1234" not in r.text


def test_secret_never_in_responses(tmp_path, fake):
    tokens = TokenFile(tmp_path / "music-tokens.json")
    tokens.save_token_pair(9, "hh", ("SECRET", "SECRET-KEY"))
    spotify = SmapiService("Spotify", lambda: object(), tokens, factory=StandIn)
    with _client_with(tmp_path, fake, spotify) as c:
        found = c.get("/api/v1/music/search", params={"q": "hello", "kinds": "track"})
        listed = c.get("/api/v1/music/services")
    assert found.json()["sections"][0]["items"], "search must return real items"
    assert listed.json()[0]["linked"] is True
    assert "SECRET" not in found.text and "SECRET" not in listed.text


def test_album_busy_is_503_json_and_other_errors_502(client, music):
    from roomencore.errors import ProviderBusy
    apple = music.provider("Apple Music")
    apple.fail_with(ProviderBusy("rate limited"))
    r = client.get("/api/v1/music/albums/Apple%20Music/al1")
    assert r.status_code == 503 and r.json()["error"] == "busy"
    apple.fail_with(RuntimeError("secret-detail"))
    r = client.get("/api/v1/music/albums/Apple%20Music/al1")
    assert r.status_code == 502 and "secret-detail" not in r.text
