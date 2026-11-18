import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.model import MediaItem
from roomencore.music.fake import FakeProvider
from roomencore.music.registry import Music
from tests.conftest import TOKEN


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
    spotify = FakeProvider("Spotify", [item("t1", "Love", service="Spotify")], linkable=True)
    spotify.token = "SECRET"
    with _client_with(tmp_path, fake, spotify) as c:
        assert "SECRET" not in c.get("/api/v1/music/search", params={"q": "love"}).text
        assert "SECRET" not in c.get("/api/v1/music/services").text
