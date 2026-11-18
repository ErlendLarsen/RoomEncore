from urllib.parse import quote

from roomencore.api import art
from tests.conftest import TOKEN


def _speaker_url(client, path="/getaa?s=1&u=x"):
    ip = next(iter(client.get("/api/v1/state").json()["rooms"].values()))["ip"]
    return f"http://{ip}:1400{path}"


def test_art_needs_the_token(client):
    url = quote(_speaker_url(client), safe="")
    assert client.get(f"/api/v1/art?u={url}&token=wrong", headers={}).status_code == 401


def test_art_only_proxies_known_speakers(client):
    url = quote("http://169.254.169.254:1400/latest", safe="")
    assert client.get(f"/api/v1/art?u={url}&token={TOKEN}").status_code == 400


def test_art_streams_speaker_artwork_with_a_cache_header(client, monkeypatch):
    seen = []
    monkeypatch.setattr(art, "fetch", lambda u: seen.append(u) or (b"JPEG", "image/jpeg"))
    url = _speaker_url(client)
    r = client.get(f"/api/v1/art?u={quote(url, safe='')}&token={TOKEN}", headers={})
    assert r.status_code == 200 and r.content == b"JPEG"
    assert r.headers["content-type"] == "image/jpeg"
    assert "max-age" in r.headers["cache-control"]
    assert seen == [url]
