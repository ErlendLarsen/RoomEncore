import asyncio
import time
from urllib.parse import quote

from roomencore.api import art
from tests.conftest import TOKEN


def _speaker_url(client, path="/getaa?s=1&u=x"):
    ip = next(iter(client.get("/api/v1/state").json()["speakers"].values()))["ip"]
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


def test_art_is_cached_so_a_second_request_skips_the_speaker(client, monkeypatch):
    seen = []
    monkeypatch.setattr(art, "fetch", lambda u: seen.append(u) or (b"JPEG", "image/jpeg"))
    url = quote(_speaker_url(client, "/getaa?s=1&u=cached"), safe="")
    for _ in range(2):
        assert client.get(f"/api/v1/art?u={url}&token={TOKEN}").content == b"JPEG"
    assert len(seen) == 1


def test_a_failed_fetch_is_not_cached(client, monkeypatch):
    calls = []

    def flaky(u):
        calls.append(u)
        if len(calls) == 1:
            raise art.requests.ConnectionError("down")
        return b"JPEG", "image/jpeg"

    monkeypatch.setattr(art, "fetch", flaky)
    url = quote(_speaker_url(client, "/getaa?s=1&u=flaky"), safe="")
    assert client.get(f"/api/v1/art?u={url}&token={TOKEN}").status_code == 502
    assert client.get(f"/api/v1/art?u={url}&token={TOKEN}").status_code == 200


def test_cache_shares_one_fetch_between_simultaneous_requests():
    calls = []

    def slow(u):
        calls.append(u)
        time.sleep(0.05)
        return b"JPEG", "image/jpeg"

    async def both():
        cache = art.ArtCache()
        return await asyncio.gather(cache.get("http://a", slow), cache.get("http://a", slow))

    assert asyncio.run(both()) == [(b"JPEG", "image/jpeg")] * 2
    assert calls == ["http://a"]


def test_cache_drops_the_oldest_beyond_its_limit():
    async def run():
        cache = art.ArtCache(limit=2)
        for u in ("a", "b", "c"):
            await cache.get(u, lambda u: (u.encode(), "image/jpeg"))
        return list(cache)

    assert asyncio.run(run()) == ["b", "c"]
