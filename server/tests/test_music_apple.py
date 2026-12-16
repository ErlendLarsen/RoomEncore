import pytest

from roomencore.music.apple import AppleCatalog
from roomencore.music.provider import ProviderBusy

SONG = {
    "wrapperType": "track", "kind": "song", "trackId": 1440, "trackName": "Hello",
    "artistName": "Adele", "collectionName": "25",
    "trackViewUrl": "https://music.apple.com/us/album/hello/1440?i=1441&uo=4",
    "artworkUrl100": "https://is1.mzstatic.com/image/100x100bb.jpg",
}
ALBUM = {
    "wrapperType": "collection", "collectionType": "Album", "collectionId": 77,
    "collectionName": "25", "artistName": "Adele",
    "collectionViewUrl": "https://music.apple.com/us/album/25/77?uo=4",
    "artworkUrl100": "https://is1.mzstatic.com/image/100x100bb.jpg",
}


class Fetch:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.calls = []

    async def __call__(self, url, params):
        self.calls.append((url, params))
        return self.responses.pop(0) if len(self.responses) > 1 else self.responses[0]


class Clock:
    t = 0.0

    def __call__(self):
        return self.t


def ok(*results):
    return 200, {"resultCount": len(results), "results": list(results)}


async def test_search_maps_songs_to_share_link_tracks():
    f = Fetch(ok(SONG))
    items = await AppleCatalog("us", fetch=f).search("hello", ["track"], 5)
    (it,) = items
    assert (it.id, it.title, it.subtitle, it.kind, it.service) == (
        "1440", "Hello", "Adele · 25", "track", "Apple Music")
    assert it.uri == "https://music.apple.com/us/album/hello/1440?i=1441"
    assert "uo=" not in it.uri
    assert it.metadata is None
    assert it.art_url.endswith("600x600bb.jpg")
    url, params = f.calls[0]
    assert url == "https://itunes.apple.com/search"
    assert params == {"term": "hello", "country": "us", "limit": 5,
                      "media": "music", "entity": "song"}


async def test_search_maps_albums_and_skips_playlists():
    f = Fetch(ok(ALBUM))
    cat = AppleCatalog("gb", fetch=f)
    (it,) = await cat.search("25", ["album"], 5)
    assert (it.id, it.title, it.subtitle, it.kind) == ("77", "25", "Adele", "album")
    assert it.uri == "https://music.apple.com/us/album/25/77"
    assert f.calls[0][1]["entity"] == "album"
    assert await cat.search("25", ["playlist"], 5) == []
    assert len(f.calls) == 1


async def test_same_query_within_ttl_is_served_from_cache():
    f, clock = Fetch(ok(SONG)), Clock()
    cat = AppleCatalog("us", fetch=f, now=clock)
    await cat.search("hello", ["track"], 5)
    await cat.search("hello", ["track"], 5)
    assert len(f.calls) == 1
    clock.t = 601
    await cat.search("hello", ["track"], 5)
    assert len(f.calls) == 2


async def test_rate_limited_serves_stale_cache():
    f, clock = Fetch(ok(SONG), (429, {})), Clock()
    cat = AppleCatalog("us", fetch=f, now=clock)
    first = await cat.search("hello", ["track"], 5)
    clock.t = 601
    assert await cat.search("hello", ["track"], 5) == first


async def test_rate_limited_without_cache_raises_busy():
    with pytest.raises(ProviderBusy):
        await AppleCatalog("us", fetch=Fetch((403, {}))).search("x", ["track"], 5)


async def test_album_returns_album_and_ordered_tracks():
    def t(n, disc, no):
        return {**SONG, "trackId": n, "trackName": f"T{n}", "discNumber": disc, "trackNumber": no}
    f = Fetch(ok(ALBUM, t(3, 2, 1), t(2, 1, 2), t(1, 1, 1)))
    head, tracks = await AppleCatalog("us", fetch=f).album("77")
    assert head.id == "77" and head.kind == "album"
    assert [x.id for x in tracks] == ["1", "2", "3"]
    assert f.calls[0] == ("https://itunes.apple.com/lookup",
                          {"id": "77", "entity": "song", "country": "us"})


async def test_kinds_are_fetched_concurrently():
    import asyncio
    import time

    async def slow(url, params):
        await asyncio.sleep(0.05)
        return ok(SONG) if params["entity"] == "song" else ok(ALBUM)

    start = time.monotonic()
    items = await AppleCatalog("us", fetch=slow).search("x", ["track", "album"], 5)
    assert time.monotonic() - start < 0.09
    assert [i.kind for i in items] == ["track", "album"]


async def test_mutating_result_does_not_change_cache():
    cat = AppleCatalog("us", fetch=Fetch(ok(SONG)))
    first = await cat.search("hello", ["track"], 5)
    first.clear()
    assert len(await cat.search("hello", ["track"], 5)) == 1


async def test_album_within_ttl_is_served_from_cache():
    f, clock = Fetch(ok(ALBUM, SONG)), Clock()
    cat = AppleCatalog("us", fetch=f, now=clock)
    first = await cat.album("77")
    clock.t = 10
    assert await cat.album("77") == first
    assert len(f.calls) == 1


async def test_album_rate_limited_serves_stale_then_busy_without_cache():
    f, clock = Fetch(ok(ALBUM, SONG), (429, {})), Clock()
    cat = AppleCatalog("us", fetch=f, now=clock)
    first = await cat.album("77")
    clock.t = 601
    assert await cat.album("77") == first
    with pytest.raises(ProviderBusy):
        await AppleCatalog("us", fetch=Fetch((403, {}))).album("1")


async def test_a_new_country_applies_at_once_and_skips_the_old_cache():
    f, country = Fetch(ok(SONG)), ["us"]
    cat = AppleCatalog(lambda: country[0], fetch=f)
    await cat.search("hello", ["track"], 5)
    country[0] = "no"
    await cat.search("hello", ["track"], 5)
    assert [p["country"] for _, p in f.calls] == ["us", "no"]


async def test_a_new_country_skips_the_cached_album():
    f, country = Fetch(ok(ALBUM, SONG)), ["us"]
    cat = AppleCatalog(lambda: country[0], fetch=f)
    await cat.album("77")
    country[0] = "no"
    await cat.album("77")
    assert [p["country"] for _, p in f.calls] == ["us", "no"]
