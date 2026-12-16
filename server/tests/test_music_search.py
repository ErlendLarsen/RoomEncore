"""Unified search: fan-out, per-provider timeout, cache, and the /api/v1/search routes."""
import json
import time

import pytest
from fastapi.testclient import TestClient

from roomencore.api.music_v2 import SEARCH_KINDS
from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.music.model import Capability
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry
from roomencore.music.search import SearchCache, search_all

from .conftest import AUTH, TOKEN


def reg(*providers) -> Registry:
    r = Registry()
    for p in providers:
        r.add(p)
    return r


async def test_slow_provider_times_out_fast_one_answers():
    slow, fast = FakeProvider("apple", delay_s=5), FakeProvider("spotify")
    t0 = time.monotonic()
    out = await search_all(reg(slow, fast), "track", ["track"], timeout_s=0.3)
    assert time.monotonic() - t0 < 3
    groups = {g["provider"]: g for g in out["groups"]}
    assert groups["apple"]["status"] == "timeout"
    assert groups["apple"]["sections"] == {}
    assert groups["spotify"]["status"] == "ok"
    assert groups["spotify"]["sections"]["track"][0]["title"] == "Track 1"


async def test_failing_provider_gives_error_group_without_exception_text():
    bad = FakeProvider("apple", fail=RuntimeError("boom user_token=supersecretvalue"))
    out = await search_all(reg(bad), "track", ["track"])
    [g] = out["groups"]
    assert g["status"] == "error"
    assert "supersecret" not in json.dumps(out)
    assert "boom" not in json.dumps(out)


async def test_needs_reconnect_provider_is_not_called():
    p = FakeProvider("apple")
    p.set_status("needs_reconnect")
    out = await search_all(reg(p), "track", ["track"])
    assert out["groups"][0]["status"] == "needs_reconnect"
    assert p.calls["search"] == 0


async def test_provider_without_search_is_skipped():
    p = FakeProvider("apple", caps={Capability.LIBRARY})
    out = await search_all(reg(p, FakeProvider("spotify")), "track", ["track"])
    assert [g["provider"] for g in out["groups"]] == ["spotify"]


async def test_group_order_follows_registry():
    out = await search_all(reg(FakeProvider("fake"), FakeProvider("spotify"),
                               FakeProvider("apple")), "track", ["track"])
    assert [g["provider"] for g in out["groups"]] == ["apple", "spotify", "fake"]


async def test_next_cursor_per_kind():
    out = await search_all(reg(FakeProvider("apple")), "track", ["track", "album"], limit=2)
    g = out["groups"][0]
    assert len(g["sections"]["track"]) == 2
    assert g["next"] == {"track": "2"}


async def test_cache_hits_within_ttl_and_expires_after():
    now = [0.0]
    cache = SearchCache(ttl_s=60, clock=lambda: now[0])
    p = FakeProvider("apple")
    r = reg(p)
    await search_all(r, "track", ["track"], cache=cache)
    await search_all(r, "track", ["track"], cache=cache)
    assert p.calls["search"] == 1
    now[0] = 61
    await search_all(r, "track", ["track"], cache=cache)
    assert p.calls["search"] == 2


async def test_cache_skips_failed_groups():
    cache = SearchCache()
    p = FakeProvider("apple", fail=RuntimeError("x"))
    r = reg(p)
    await search_all(r, "track", ["track"], cache=cache)
    await search_all(r, "track", ["track"], cache=cache)
    assert p.calls["search"] == 2


def test_cache_evicts_oldest_beyond_max_entries():
    cache = SearchCache(max_entries=2)
    for k in ("a", "b", "c"):
        cache.put(k, {"k": k})
    assert cache.get("a") is None
    assert cache.get("c") == {"k": "c"}


@pytest.fixture
def v2(tmp_path, fake, music):
    r = reg(FakeProvider("apple"), FakeProvider("spotify"))
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    app.state.accounts.set("apple", {"user_token": "apple-user-token-123456"})
    with TestClient(app) as c:
        c.headers.update(AUTH)
        yield c


def test_search_route_groups_and_hides_secrets(v2):
    r = v2.get("/api/v1/search", params={"q": "track", "kinds": "track,album", "limit": 3})
    assert r.status_code == 200
    body = r.json()
    assert [g["provider"] for g in body["groups"]] == ["apple", "spotify"]
    assert len(body["groups"][0]["sections"]["track"]) == 3
    assert "apple-user-token-123456" not in r.text


def test_search_route_filters_providers(v2):
    r = v2.get("/api/v1/search", params={"q": "track", "providers": "spotify"})
    assert [g["provider"] for g in r.json()["groups"]] == ["spotify"]


def test_search_route_rejects_unknown_kind(v2):
    r = v2.get("/api/v1/search", params={"q": "track", "kinds": "banana"})
    assert r.status_code == 400


def test_search_more_pages(v2):
    r = v2.get("/api/v1/search/more",
               params={"provider": "apple", "kind": "track", "q": "track", "cursor": "2"})
    assert r.status_code == 200
    body = r.json()
    assert body["items"][0]["title"] == "Track 3"


def test_search_more_unknown_provider_is_409(v2):
    r = v2.get("/api/v1/search/more", params={"provider": "nope", "kind": "track", "q": "x"})
    assert r.status_code == 409
    assert r.json()["error"] == "provider_not_connected"


def test_search_requires_token(v2):
    v2.headers.pop("Authorization")
    assert v2.get("/api/v1/search", params={"q": "x"}).status_code == 401


async def test_sections_come_in_a_fixed_order():
    kinds = ["playlist", "artist", "album", "track", "shelf", "station"]
    out = await search_all(reg(FakeProvider("apple")), "a", kinds)
    assert list(out["groups"][0]["sections"]) == [
        "station", "shelf", "track", "album", "artist", "playlist"]


async def test_fake_provider_has_no_shelves():
    pages = await FakeProvider("fake").search("a", ["shelf"], 10)
    assert pages["shelf"].items == []


def test_shelf_is_searched_by_default():
    assert "shelf" in SEARCH_KINDS
