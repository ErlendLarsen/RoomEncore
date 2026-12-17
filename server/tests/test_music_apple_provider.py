"""Apple Music provider over the web-player API (spec §7.5, §7.8)."""
import json
from pathlib import Path

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from roomencore.errors import (
    InvalidRequest,
    NotFound,
    NotSupported,
    ProviderAuthExpired,
    ProviderNotConnected,
    ServiceError,
)
from roomencore.music.accounts import AccountStore
from roomencore.music.model import Capability
from roomencore.music.providers.apple import catalog
from roomencore.music.providers.apple.client import AppleClient
from roomencore.music.providers.apple.provider import AppleProvider
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.sonos_accounts import ServiceAccount

FIX = Path(__file__).parent / "fixtures" / "apple"
GOOD = "good-user-token"


def _fix(name):
    return json.loads((FIX / name).read_text())


def _res(type_, id_, name, **extra):
    return {"id": id_, "type": type_, "attributes": {"name": name}, **extra}


def _songs(q):
    rel = {"albums": {"data": [_res("albums", "20", "Blue"), _res("albums", "21", "Hits")]},
           "artists": {"data": [_res("artists", "30", "Joni")]},
           "station": {"data": [_res("stations", "ra.10", "Song Station")]}}
    wanted = q.get("include", "").split(",")
    return {"data": [_res("songs", "10", "River",
                          relationships={k: v for k, v in rel.items() if k in wanted})]}


def _releases(view, start, count, more):
    page = {"data": [_res("albums", f"{view}{n}", f"{view} {n}")
                     for n in range(start, start + count)]}
    if more:
        page["next"] = f"/v1/catalog/no/artists/30/view/{view}?offset={start + count}"
    return page


def _artist(q):
    views = {"top-songs": {"data": [_res("songs", str(n), f"Top {n}") for n in range(12)]},
             "singles": _releases("singles", 0, 2, True),
             "full-albums": _releases("full-albums", 0, 60, True)}
    return {"data": [_res("artists", "30", "Joni", views=views)]}


CATALOG = {
    "no/songs/10": _songs,
    "us/songs/10": _songs,
    "se/songs/10": _songs,
    "no/songs/11": lambda q: {"data": [_res("songs", "11", "Alone")]},
    "no/artists/30": _artist,
    "no/artists/30/view/singles": lambda q: _releases("singles", int(q["offset"]), 1, False),
    "no/artists/30/view/full-albums":
        lambda q: _releases("full-albums", int(q["offset"]), 60, True),
    "no/albums/20/tracks": lambda q: {"data": [_res("songs", "10", "River")]},
    "no/albums/20": lambda q: {"data": [_res("albums", "20", "Blue")]},
    "no/stations/ra.10": lambda q: {"data": [_res("stations", "ra.10", "Song Station")]},
}


class Dev:
    async def get(self):
        return "dev-token"

    async def refresh(self):
        return "dev-token"


class SonosAccs:
    def __init__(self, acc=None):
        self.acc = acc

    async def get(self, sid):
        return self.acc


class Api:
    def __init__(self):
        self.calls = []
        self.unauthorised = False

    async def handle(self, req: web.Request):
        body = await req.json() if req.can_read_body else None
        self.calls.append((req.method, req.path, dict(req.query), body))
        token = req.headers.get("Music-User-Token")
        anonymous = token is None and req.path.startswith("/v1/catalog/")
        if self.unauthorised or not (token == GOOD or anonymous):
            return web.Response(status=401)
        p = req.path
        if found := CATALOG.get(p.partition("/v1/catalog/")[2]):
            return web.json_response(found(dict(req.query)))
        if p == "/v1/me/storefront":
            return web.json_response(_fix("storefront.json"))
        if p == "/v1/catalog/no/search":
            return web.json_response(_fix("search.json"))
        if p == "/v1/me/library/search":
            return web.json_response(_fix("library_search.json"))
        if p == "/v1/me/library/playlists":
            return web.json_response(_fix("library_playlists.json"))
        if p == "/v1/me/library/playlists/p.Mine/tracks":
            if req.method == "GET":
                return web.json_response(_fix("playlist_tracks.json"))
            return web.Response(status=204)
        if p == "/v1/me/library/playlists/p.Empty/tracks" and req.method != "GET":
            return web.Response(status=204)  # Apple 404s GET tracks of an empty playlist
        return web.Response(status=404)


@pytest.fixture
async def api():
    a = Api()
    app = web.Application()
    app.router.add_route("*", "/{tail:.*}", a.handle)
    server = TestServer(app)
    await server.start_server()
    a.url = str(server.make_url(""))
    yield a
    await server.close()


@pytest.fixture
def accounts(tmp_path):
    return AccountStore(tmp_path / "accounts.json")


@pytest.fixture
def prov(api, accounts):
    accounts.set("apple", {"user_token": GOOD, "storefront": "no"})
    return AppleProvider(accounts, SonosAccs(),
                         lambda token: AppleClient(Dev(), token, api.url))


def test_identity(prov):
    assert prov.id == "apple" and prov.name == "Apple Music"
    assert prov.capabilities == set(Capability)
    assert prov.library_kinds == ["playlists", "albums", "artists", "songs", "stations"]


async def test_status_without_token_is_not_connected(api, tmp_path):
    p = AppleProvider(AccountStore(tmp_path / "a.json"), SonosAccs(),
                      lambda t: AppleClient(Dev(), t, api.url))
    assert p.status() == "not_connected"


async def test_search_groups_by_kind(prov):
    res = await prov.search("blue", ["track", "album", "artist", "playlist", "station"], 10)
    assert [i.ref for i in res["track"].items] == [
        "apple:track:i.Lib1", "apple:track:1440857781", "apple:track:1440857782"]
    assert [i.ref for i in res["playlist"].items] == ["apple:playlist:p.Mine",
                                                      "apple:playlist:pl.abc"]
    assert [i.title for i in res["album"].items] == ["Blue"]
    assert [i.kind for i in res["artist"].items] == ["artist"]
    assert res["artist"].items[0].browsable and not res["artist"].items[0].playable
    assert [i.ref for i in res["station"].items] == ["apple:station:ra.1"]
    song = res["track"].items[1]
    assert (song.subtitle, song.duration_s, song.provider) == ("Band", 215, "apple")


async def test_search_limits_each_kind(prov):
    res = await prov.search("blue", ["track"], 2)
    assert len(res["track"].items) == 2 and set(res) == {"track"}


async def test_search_pages_the_catalogue_by_offset_and_shows_your_library_once(api, prov):
    first = await prov.search("blue", ["track"], 2)
    # One of your own songs, then catalogue songs to fill the page; the cursor counts those.
    assert [i.ref for i in first["track"].items] == [
        "apple:track:i.Lib1", "apple:track:1440857781"]
    assert first["track"].next == "1"
    api.calls.clear()
    await prov.search("blue", ["track"], 2, first["track"].next)
    paths = [(c[1], c[2].get("offset")) for c in api.calls]
    assert ("/v1/catalog/no/search", "1") in paths
    assert all(p != "/v1/me/library/search" for p, _ in paths)


async def test_search_with_a_bad_cursor_is_refused(prov):
    with pytest.raises(InvalidRequest):
        await prov.search("blue", ["track"], 2, "abc")


async def test_search_ignores_shelf(api, prov):
    assert await prov.search("blue", ["shelf"], 10) == {}
    assert api.calls == []
    assert set(await prov.search("blue", ["shelf", "track"], 10)) == {"track"}


async def test_art_url_sized_300(prov):
    res = await prov.search("blue", ["track"], 10)
    assert res["track"].items[1].art_url == \
        "https://is1-ssl.mzstatic.com/image/thumb/a/300x300bb.jpg"
    assert res["track"].items[2].art_url is None


async def test_library_playlists_editable_from_can_edit(prov):
    items = (await prov.library("playlists")).items
    assert [(i.ref, i.editable, i.browsable) for i in items] == [
        ("apple:playlist:p.Mine", True, True), ("apple:playlist:p.Shared", False, True)]
    assert items[0].art_url.endswith("/300x300cc.jpg")


async def test_playlist_children_carry_library_song_entry_ids(prov):
    page = await prov.children("apple:playlist:p.Mine")
    assert [i.entry_id for i in page.items] == ["i.A", "i.B", "i.C"]
    # catalogue id when Apple gives one, so play uses the verified song uri
    assert [i.ref for i in page.items] == ["apple:track:111", "apple:track:222",
                                           "apple:track:i.C"]


async def test_empty_library_playlist_has_no_children(prov):
    # Live: a new playlist 404s on GET tracks until it has one, which blocked the first add.
    page = await prov.children("apple:playlist:p.Empty")
    assert (page.items, page.next) == ([], None)


async def test_missing_catalogue_playlist_still_404s(prov):
    with pytest.raises(NotFound):
        await prov.children("apple:playlist:pl.Gone")


async def test_reorder_puts_full_list_in_new_order(prov, api):
    await prov.reorder_playlist("apple:playlist:p.Mine", ["i.C", "i.A", "i.B"])
    method, path, _, body = api.calls[-1]
    assert (method, path) == ("PUT", "/v1/me/library/playlists/p.Mine/tracks")
    assert body == {"data": [{"id": "i.C", "type": "library-songs"},
                             {"id": "i.A", "type": "library-songs"},
                             {"id": "i.B", "type": "library-songs"}]}


async def test_add_posts_catalogue_songs_and_returns_none(prov, api):
    assert await prov.add_to_playlist("apple:playlist:p.Mine",
                                      ["apple:track:9", "apple:track:i.Z"]) is None
    method, path, _, body = api.calls[-1]
    assert (method, path) == ("POST", "/v1/me/library/playlists/p.Mine/tracks")
    assert body == {"data": [{"id": "9", "type": "songs"},
                             {"id": "i.Z", "type": "library-songs"}]}


async def test_add_at_a_position_is_refused_before_any_write(prov, api):
    before = len(api.calls)
    with pytest.raises(NotSupported):
        await prov.add_to_playlist("apple:playlist:p.Mine", ["apple:track:9"], 0)
    assert len(api.calls) == before


async def test_remove_deletes_each_entry(prov, api):
    await prov.remove_from_playlist("apple:playlist:p.Mine", ["i.B"])
    method, path, query, _ = api.calls[-1]
    assert (method, path) == ("DELETE", "/v1/me/library/playlists/p.Mine/tracks")
    assert query == {"ids[library-songs]": "i.B", "mode": "all"}


async def test_connect_rejected_token_is_400_with_exact_message(api, tmp_path):
    acc = AccountStore(tmp_path / "a.json")
    p = AppleProvider(acc, SonosAccs(), lambda t: AppleClient(Dev(), t, api.url))
    with pytest.raises(InvalidRequest) as e:
        await p.connect({"user_token": "wrong"})
    assert str(e.value) == "Apple Music didn't accept that token"
    assert acc.get("apple") == {} and p.status() == "not_connected"


async def test_connect_stores_token_and_storefront(api, tmp_path):
    acc = AccountStore(tmp_path / "a.json")
    p = AppleProvider(acc, SonosAccs(), lambda t: AppleClient(Dev(), t, api.url))
    out = await p.connect({"user_token": GOOD})
    assert out == {"step": "done", "storefront": "no"}
    assert acc.get("apple") == {"user_token": GOOD, "storefront": "no"}
    assert p.status() == "connected"


async def test_persistent_401_marks_needs_reconnect_only_here(prov, api):
    other = FakeProvider("spotify")
    api.unauthorised = True
    with pytest.raises(ProviderAuthExpired):
        await prov.library("playlists")
    assert prov.status() == "needs_reconnect"
    assert other.status() == "connected"
    api.unauthorised = False
    await prov.connect({"user_token": GOOD})
    assert prov.status() == "connected"


async def test_sonos_target_uses_linked_account(api, accounts):
    accounts.set("apple", {"user_token": GOOD, "storefront": "no"})
    p = AppleProvider(accounts, SonosAccs(ServiceAccount(204, 3, "SA_X")),
                      lambda t: AppleClient(Dev(), t, api.url))
    t = await p.sonos_target("apple:track:123")
    assert t.uri == "x-sonos-http:song%3A123.mp4?sid=204&flags=8232&sn=3"


async def test_sonos_target_without_link_is_share_link(prov):
    t = await prov.sonos_target("apple:album:55")
    assert t.uri == "https://music.apple.com/no/album/_/55"


def test_ref_for_uri(prov):
    assert prov.ref_for_uri("x-sonos-http:song%3A1.mp4?sid=204&flags=8232&sn=3") == \
        "apple:track:1"


async def test_sonos_linked_follows_the_sonos_account(prov):
    assert await prov.sonos_linked() is False
    prov._sonos = SonosAccs(ServiceAccount(204, 3, "SA_RINCON52231_X"))
    assert await prov.sonos_linked() is True


def _shelf_data(path):
    song = {"id": "1", "type": "songs", "attributes": {"name": "S", "artistName": "A"}}
    if path.endswith("/recommendations"):
        return {"data": [{"attributes": {"title": {"stringForDisplay": "Made for you"}},
                          "relationships": {"contents": {"data": [song]}}}]}
    return {"data": [song]}


async def test_home_fetches_shelves_in_parallel(prov, monkeypatch):
    import asyncio
    import time

    async def slow(method, path, **_):
        await asyncio.sleep(0.2)
        return _shelf_data(path)
    monkeypatch.setattr(prov, "_do", slow)
    t0 = time.monotonic()
    shelves = await prov.home()
    assert time.monotonic() - t0 < 0.4
    assert [s.title for s in shelves] == ["Your station", "Recently played on Apple Music",
                                         "Made for you"]


async def test_home_one_shelf_failing_keeps_others(prov, monkeypatch):
    async def flaky(method, path, **_):
        if "recent" in path:
            raise RuntimeError("boom")
        return _shelf_data(path)
    monkeypatch.setattr(prov, "_do", flaky)
    assert [s.title for s in await prov.home()] == ["Your station", "Made for you"]


# -- links, artist page and radio -------------------------------------------------------------
def anonymous(api, tmp_path, country="no", sonos=None):
    return AppleProvider(AccountStore(tmp_path / "a.json"), SonosAccs(sonos),
                         lambda t: AppleClient(Dev(), t, api.url), lambda: country)


async def test_links_are_the_first_album_and_artist(prov):
    found = await prov.links("apple:track:10")
    assert (found["album"].ref, found["artist"].ref) == ("apple:album:20", "apple:artist:30")


async def test_links_missing_are_none(prov):
    assert await prov.links("apple:track:11") == {"album": None, "artist": None}


@pytest.mark.parametrize("method,ref", [
    ("links", "apple:album:20"), ("links", "apple:track:i.Lib1"), ("radio", "apple:album:20"),
    ("radio", "apple:track:i.Lib1"), ("artist_sections", "apple:track:10"),
    ("artist_sections", "apple:artist:r.Lib"), ("links", "apple:track:10/../x"),
])
async def test_catalogue_lookups_refuse_other_refs(prov, api, method, ref):
    with pytest.raises(NotSupported):
        await getattr(prov, method)(ref)
    assert api.calls == []


async def test_artist_sections_follow_next_up_to_100(prov, api):
    head, top, sections = await prov.artist_sections("apple:artist:30")
    assert (head.ref, head.title) == ("apple:artist:30", "Joni")
    assert [i.title for i in top] == [f"Top {n}" for n in range(10)]
    assert [(title, len(items)) for title, items in sections] == [("Singles", 3), ("Albums", 100)]
    assert api.calls[0][2] == {"views": "top-songs,singles,full-albums"}
    assert len(api.calls) == 3  # the artist, one more page of singles, one of albums


async def test_radio_is_the_songs_station(prov):
    assert [(i.ref, i.kind) for i in await prov.radio("apple:track:10")] == [
        ("apple:station:ra.10", "station")]
    assert await prov.radio("apple:track:11") == []


async def test_signed_out_offers_only_links_and_reads_the_catalogue(api, tmp_path):
    p = anonymous(api, tmp_path)
    assert p.capabilities == {Capability.LINKS}
    assert (await p.links("apple:track:10"))["album"].ref == "apple:album:20"
    assert (await p.item("apple:album:20")).title == "Blue"
    assert [i.ref for i in (await p.children("apple:album:20")).items] == ["apple:track:10"]
    assert (await p.sonos_target("apple:track:10")).uri == \
        "https://music.apple.com/no/song/_/10"
    assert p.status() == "not_connected"


async def test_signed_out_station_plays_through_the_sonos_link(api, tmp_path):
    p = anonymous(api, tmp_path, sonos=ServiceAccount(204, 3, "SA_X"))
    t = await p.sonos_target("apple:station:ra.10")
    assert t.how == "set_uri" and "<dc:title>Song Station</dc:title>" in t.metadata


async def test_signed_out_library_calls_are_not_connected(api, tmp_path):
    p = anonymous(api, tmp_path)
    with pytest.raises(ProviderNotConnected):
        await p.library("playlists")
    with pytest.raises(ProviderNotConnected):
        await p.item("apple:track:i.Lib1")
    assert api.calls == []


async def test_signed_out_401_is_a_service_error(api, tmp_path):
    p = anonymous(api, tmp_path)
    api.unauthorised = True
    with pytest.raises(ServiceError):
        await p.links("apple:track:10")
    assert p.status() == "not_connected"


@pytest.mark.parametrize("country,account,path", [
    ("se", {}, "/v1/catalog/se/songs/10"),
    ("se", {"user_token": GOOD, "storefront": "no"}, "/v1/catalog/no/songs/10"),
])
async def test_storefront_is_the_accounts_else_the_country(api, tmp_path, country, account,
                                                           path):
    p = anonymous(api, tmp_path, country)
    if account:
        p._accounts.set("apple", account)
    await p.links("apple:track:10")
    assert api.calls[-1][1] == path


async def test_artist_sections_keep_what_loaded_when_a_later_page_fails():
    async def get(path, params=None):
        if params is None:
            raise ServiceError("Apple Music returned 429")
        single = {"id": "1", "type": "albums", "attributes": {"name": "One"}}
        return {"data": [{"id": "30", "type": "artists", "attributes": {"name": "Joni"},
                          "views": {"singles": {"data": [single], "next": "/v1/more"}}}]}

    _, _, sections = await catalog.artist_sections(get, "apple:artist:30")
    assert [(title, len(items)) for title, items in sections] == [("Singles", 1), ("Albums", 0)]
