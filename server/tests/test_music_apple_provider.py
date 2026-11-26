"""Apple Music provider over the web-player API (spec §7.5, §7.8)."""
import json
from pathlib import Path

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from roomencore.errors import InvalidRequest, NotFound, NotSupported, ProviderAuthExpired
from roomencore.music.accounts import AccountStore
from roomencore.music.model import Capability
from roomencore.music.providers.apple.client import AppleClient
from roomencore.music.providers.apple.provider import AppleProvider
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.sonos_accounts import ServiceAccount

FIX = Path(__file__).parent / "fixtures" / "apple"
GOOD = "good-user-token"


def _fix(name):
    return json.loads((FIX / name).read_text())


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
        if self.unauthorised or req.headers.get("Music-User-Token") != GOOD:
            return web.Response(status=401)
        p = req.path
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
