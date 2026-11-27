import time
from dataclasses import replace

import pytest

from roomencore.history.store import Play
from roomencore.media import sections as media_sections
from roomencore.model import MediaItem


def _fav(n):
    return MediaItem(id=f"f{n}", title=f"Fav {n}", subtitle="Sub", art_url="http://a",
                     kind="track", service="Apple Music", uri=f"x-sonos://{n}", metadata="<m/>")


@pytest.fixture(autouse=True)
def favourites(fake):
    fake.favorites = [_fav(1), _fav(2), _fav(3)]


def _play(ref="apple:track:a", speakers=("RINCON_A",)):
    return Play(at=1_700_000_000, ref=ref, kind="track", title="T", provider="apple",
                group_id="RINCON_A", speakers=tuple(speakers), origin="roomencore",
                subtitle="Artist", art_url="http://art")


DAY = 86400


def _seed_habit(client, ref="apple:track:h"):
    now = time.time()
    for d in (1, 2):
        client.app.state.history.add(replace(_play(ref), at=now - d * DAY))


def _ids(client, query=""):
    r = client.get(f"/api/v1/media{query}")
    assert r.status_code == 200
    return [s["id"] for s in r.json()["sections"]]


def test_default_sections(client):
    body = client.get("/api/v1/media").json()
    assert [s["id"] for s in body["sections"]] == ["favorites", "playlists", "recent"]
    assert [s["title"] for s in body["sections"]] == ["Favourites", "Playlists", "Recently played"]


def test_unknown_section_422(client):
    assert client.get("/api/v1/media?sections=favorites,bogus").status_code == 422


def test_limit_bounds(client):
    for n in (0, 51):
        assert client.get(f"/api/v1/media?limit={n}").status_code == 422


def test_limit_truncates(client):
    body = client.get("/api/v1/media?sections=favorites&limit=1").json()
    assert len(body["sections"][0]["items"]) == 1


def test_order_and_dedupe(client):
    assert _ids(client, "?sections=recent,favorites,recent") == ["recent", "favorites"]


def test_blank_parts_ignored(client):
    assert _ids(client, "?sections=favorites,,recent") == ["favorites", "recent"]
    assert _ids(client, "?sections=") == ["favorites", "playlists", "recent"]


def test_suggestions_title(client):
    _seed_habit(client)
    s = client.get("/api/v1/media?sections=suggestions").json()["sections"][0]
    assert s["title"] == "Usually played now"


def test_unknown_speaker_filters(client):
    _seed_habit(client)
    q = "?sections=recent,suggestions"
    for s in client.get(f"/api/v1/media{q}").json()["sections"]:
        assert s["items"], s["id"]
    for s in client.get(f"/api/v1/media{q}&speaker_id=RINCON_A").json()["sections"]:
        assert s["items"], s["id"]
    body = client.get(f"/api/v1/media{q}&speaker_id=nope").json()
    for s in body["sections"]:
        assert s["items"] == [] and "error" not in s


def test_section_failure_isolated(client, monkeypatch):
    async def boom(state, limit, speaker_id):
        raise RuntimeError("secret detail")

    monkeypatch.setitem(media_sections.BUILDERS, "favorites", boom)
    body = client.get("/api/v1/media?sections=favorites,playlists").json()
    fav, pl = body["sections"]
    assert fav["id"] == "favorites" and fav["items"] == [] and fav["error"] == "unavailable"
    assert pl["id"] == "playlists" and "error" not in pl


def test_section_timeout(client, monkeypatch):
    import asyncio

    async def slow(state, limit, speaker_id):
        await asyncio.sleep(10)

    monkeypatch.setattr(media_sections, "TIMEOUT", 0.01)
    monkeypatch.setitem(media_sections.BUILDERS, "favorites", slow)
    fav = client.get("/api/v1/media?sections=favorites").json()["sections"][0]
    assert fav["items"] == [] and fav["error"] == "unavailable"


def test_item_shape(client):
    client.app.state.history.add(_play())
    body = client.get("/api/v1/media?sections=favorites,recent").json()
    fav = body["sections"][0]["items"][0]
    for key in ("title", "subtitle", "art_url", "kind", "queueable", "uri", "metadata"):
        assert key in fav
    assert "ref" in fav or "raw_ref" in fav
    rec = body["sections"][1]["items"][0]
    assert rec["ref"] == "apple:track:a" and rec["provider"] == "apple"
    for key in ("played_at", "speakers", "score", "uri"):
        assert key not in rec
