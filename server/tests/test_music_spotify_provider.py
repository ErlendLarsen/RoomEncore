"""Spotify through the user's own developer app, with the Sonos link as fallback (spec §7.8)."""
import base64
from urllib.parse import parse_qs, urlparse

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from roomencore.errors import InvalidRequest, PlaylistChanged, ProviderAuthExpired
from roomencore.music.accounts import AccountStore
from roomencore.music.connect import ProviderFactory
from roomencore.music.model import Capability
from roomencore.music.providers.smapi_provider import SmapiProvider
from roomencore.music.providers.spotify_web import pkce
from roomencore.music.providers.spotify_web.client import ACCOUNT
from roomencore.music.providers.spotify_web.provider import SpotifyWebProvider
from roomencore.music.ref_registry import Registry
from roomencore.music.sonos_accounts import ServiceAccount

T1 = "spotify:track:aaa"
PL = "spotify:playlist:p1"


class SonosAccs:
    def __init__(self, acc=None):
        self.acc = acc

    async def get(self, sid):
        return self.acc


class Api:
    def __init__(self):
        self.access = "fresh-access"
        self.grant_error = None
        self.calls = []
        self.forms = []
        self.snapshot = "s1"

    async def token(self, req):
        form = dict(await req.post())
        if self.grant_error:
            return web.json_response({"error": self.grant_error}, status=400)
        self.forms.append(form)
        out = {"access_token": self.access}
        if form.get("grant_type") == "authorization_code":
            out["refresh_token"] = "first-refresh"
        return web.json_response(out)

    async def api(self, req):
        body = await req.json() if req.can_read_body else None
        self.calls.append((req.method, req.path, dict(req.query), body))
        if req.headers.get("Authorization") != f"Bearer {self.access}":
            return web.Response(status=401)
        p, m = req.path, req.method
        if p == "/v1/search":
            return web.json_response({
                "tracks": {"items": [{"uri": T1, "name": "Song", "duration_ms": 215000,
                                      "artists": [{"name": "Band"}],
                                      "album": {"images": [{"url": "http://img/a"}]}}],
                           "next": None},
                "artists": {"items": [{"uri": "spotify:artist:ar", "name": "Band",
                                       "images": []}], "next": None}})
        if p == "/v1/me/player/recently-played":
            return web.json_response({"items": [{"track": {"uri": T1, "name": "Song",
                                                           "artists": [], "album": {}}}]})
        if p == "/v1/me":
            return web.json_response({"id": "me"})
        if p == "/v1/me/playlists" and m == "POST":
            return web.json_response({"uri": "spotify:playlist:new", "name": body["name"],
                                      "owner": {"id": "me"}, "images": []}, status=201)
        if p == "/v1/artists/ar/albums":
            group, offset = req.query["include_groups"], int(req.query["offset"])
            total, size = (3, 2) if group == "single" else (260, 50)
            return web.json_response({
                "items": [{"uri": f"spotify:album:{group}{n}", "name": f"{group}{n}"}
                          for n in range(offset, min(offset + size, total))],
                "next": "more" if offset + size < total else None})
        if p == "/v1/me/library":
            return web.Response(status=200)
        if p == "/v1/me/playlists":
            return web.json_response({"items": [
                {"uri": PL, "name": "Mine", "owner": {"id": "me"}, "collaborative": False,
                 "images": []},
                {"uri": "spotify:playlist:p2", "name": "Theirs", "owner": {"id": "x"},
                 "collaborative": False, "images": None},
                {"uri": "spotify:playlist:p3", "name": "Shared", "owner": {"id": "x"},
                 "collaborative": True, "images": []}], "next": None})
        if p == "/v1/playlists/p1" and m == "GET":
            return web.json_response({"snapshot_id": self.snapshot})
        if p == "/v1/playlists/p1/items":
            if m == "GET":
                return web.json_response({"items": [
                    {"item": {"uri": T1, "name": "A", "artists": [], "album": {}}},
                    {"item": {"uri": "spotify:track:bbb", "name": "B", "artists": [],
                              "album": {}}},
                    {"item": {"uri": T1, "name": "A", "artists": [], "album": {}}}],
                    "next": None})
            if body and "snapshot_id" in body and body["snapshot_id"] != self.snapshot:
                return web.Response(status=400)
            self.snapshot = self.snapshot + "+"
            return web.json_response({"snapshot_id": self.snapshot})
        return web.Response(status=404)


@pytest.fixture
async def api():
    a = Api()
    app = web.Application()
    app.router.add_post("/api/token", a.token)
    app.router.add_route("*", "/v1/{tail:.*}", a.api)
    server = TestServer(app)
    await server.start_server()
    a.url = str(server.make_url("")).rstrip("/")
    yield a
    await server.close()


@pytest.fixture
def accounts(tmp_path):
    acc = AccountStore(tmp_path / "accounts.json")
    acc.set(ACCOUNT, {"client_id": "cid", "refresh_token": "r", "access_token": "fresh-access"})
    return acc


def _prov(api, accounts, sonos=None, on_expired=None, now=None):
    extra = {"now": now} if now else {}
    return SpotifyWebProvider(accounts, SonosAccs(sonos), base_url=api.url,
                              token_url=api.url + "/api/token", on_expired=on_expired, **extra)


class Smapi:
    """Stands in for the shipped SmapiService: a linked account that finds T1."""

    def __init__(self, linked=True):
        self._linked = linked

    def linked(self):
        return self._linked

    async def search(self, q, kinds, limit, index=0):
        class M:
            id, uri, title, subtitle, art_url = T1, "", "Song", "Band", None
        return [M()]


def test_identity(api, accounts):
    p = _prov(api, accounts)
    assert (p.id, p.name) == ("spotify", "Spotify")
    assert p.capabilities == {Capability.SEARCH, Capability.LIBRARY, Capability.PLAYLIST_EDIT,
                              Capability.SAVE, Capability.RECENT}
    assert p.status() == "connected"


def test_without_account_not_connected(api, tmp_path):
    assert _prov(api, AccountStore(tmp_path / "a.json")).status() == "not_connected"


async def test_search_refs_equal_smapi_refs(api, accounts):
    web_res = await _prov(api, accounts).search("song", ["track", "artist"], 10)
    smapi_res = await SmapiProvider(Smapi(), SonosAccs()).search("song", ["track"], 10)
    assert [i.ref for i in web_res["track"].items] == [i.ref for i in smapi_res["track"].items]
    t = web_res["track"].items[0]
    assert (t.title, t.subtitle, t.duration_s, t.art_url) == ("Song", "Band", 215, "http://img/a")
    ar = web_res["artist"].items[0]
    assert ar.browsable and not ar.playable
    _, _, query, _ = api.calls[0]
    assert query["type"] == "track,artist" and query["limit"] == "10"


async def test_search_asks_for_at_most_ten(api, accounts):
    # Spotify refuses a bigger page from a developer app; the web app asks for 20
    await _prov(api, accounts).search("song", ["track"], 20)
    assert api.calls[0][2]["limit"] == "10"


async def test_search_ignores_shelf(api, accounts):
    assert await _prov(api, accounts).search("song", ["shelf"], 10) == {}
    assert api.calls == []


async def test_library_editable_when_owned_or_collaborative(api, accounts):
    items = (await _prov(api, accounts).library("playlists")).items
    assert [(i.ref, i.editable) for i in items] == [
        ("spotify:playlist:" + PL, True), ("spotify:playlist:spotify:playlist:p2", False),
        ("spotify:playlist:spotify:playlist:p3", True)]


async def test_children_entry_ids_carry_position_and_snapshot(api, accounts):
    page = await _prov(api, accounts).children("spotify:playlist:" + PL)
    assert [i.entry_id for i in page.items] == ["0@s1", "1@s1", "2@s1"]
    assert page.items[0].ref == "spotify:track:" + T1


async def test_reorder_sends_snapshot(api, accounts):
    await _prov(api, accounts).reorder_playlist("spotify:playlist:" + PL,
                                                ["1@s1", "0@s1", "2@s1"])
    puts = [c for c in api.calls if c[0] == "PUT"]
    assert puts[0][1] == "/v1/playlists/p1/items"
    assert puts[0][3] == {"range_start": 1, "insert_before": 0, "snapshot_id": "s1"}


async def test_reorder_around_a_hidden_row_keeps_it_in_place(api, accounts):
    # row 1 is a local/unavailable track children() hides, so visible ids are 0 and 2
    await _prov(api, accounts).reorder_playlist("spotify:playlist:" + PL, ["2@s1", "0@s1"])
    puts = [c[3] for c in api.calls if c[0] == "PUT"]
    order = [0, 1, 2]
    for p in puts:
        order.insert(p["insert_before"] - (p["insert_before"] > p["range_start"]),
                     order.pop(p["range_start"]))
    assert order == [2, 1, 0]


async def test_remove_sends_uris_without_snapshot(api, accounts):
    await _prov(api, accounts).remove_from_playlist("spotify:playlist:" + PL, ["1@s1"])
    method, path, _, body = api.calls[-1]
    assert (method, path) == ("DELETE", "/v1/playlists/p1/items")
    assert body == {"items": [{"uri": "spotify:track:bbb"}]}


async def test_remove_one_copy_of_a_repeated_track_is_refused(api, accounts):
    # Spotify drops every copy of a uri, so removing only row 0 of T1 (also row 2) can't be done
    with pytest.raises(PlaylistChanged):
        await _prov(api, accounts).remove_from_playlist("spotify:playlist:" + PL, ["0@s1"])
    assert not [c for c in api.calls if c[0] == "DELETE"]


async def test_create_posts_to_me_playlists(api, accounts):
    item = await _prov(api, accounts).create_playlist("New")
    method, path, _, body = api.calls[-1]
    assert (method, path, body) == ("POST", "/v1/me/playlists", {"name": "New", "public": False})
    assert item.editable


async def test_delete_unfollows_through_library(api, accounts):
    await _prov(api, accounts).delete_playlist("spotify:playlist:" + PL)
    method, path, query, _ = api.calls[-1]
    assert (method, path, query) == ("DELETE", "/v1/me/library", {"uris": PL})


async def test_save_and_unsave_use_library(api, accounts):
    await _prov(api, accounts).save("spotify:track:" + T1)
    await _prov(api, accounts).unsave("spotify:album:spotify:album:al")
    assert [(c[0], c[1], c[2]) for c in api.calls[-2:]] == [
        ("PUT", "/v1/me/library", {"uris": T1}),
        ("DELETE", "/v1/me/library", {"uris": "spotify:album:al"})]


async def test_stale_snapshot_is_playlist_changed(api, accounts):
    api.snapshot = "s2"
    with pytest.raises(PlaylistChanged):
        await _prov(api, accounts).reorder_playlist("spotify:playlist:" + PL, ["1@s1", "0@s1"])


async def test_add_posts_uris(api, accounts):
    assert await _prov(api, accounts).add_to_playlist(
        "spotify:playlist:" + PL, ["spotify:track:" + T1]) is None
    method, path, _, body = api.calls[-1]
    assert (method, path, body) == ("POST", "/v1/playlists/p1/items", {"uris": [T1]})


class Events:
    def __init__(self):
        self.seen = []

    def music_event(self, payload):
        self.seen.append(payload)


async def test_revoked_grant_with_sonos_link_falls_back_to_smapi(api, accounts):
    registry, events = Registry(), Events()
    smapi = SmapiProvider(Smapi(), SonosAccs())
    factory = ProviderFactory(accounts, registry, {}, events)
    web_p = _prov(api, accounts,
                  on_expired=lambda: factory.fall_back("spotify", smapi, "spotify_fallback"))
    registry.set_slot("spotify", web_p)
    api.access, api.grant_error = "other", "invalid_grant"
    with pytest.raises(ProviderAuthExpired):
        await web_p.search("x", ["track"], 5)
    assert registry.peek("spotify") is smapi
    assert events.seen == [{"type": "notice", "code": "spotify_fallback"}]
    assert web_p.status() == "needs_reconnect"


async def test_no_fallback_without_sonos_link(api, accounts):
    registry, events = Registry(), Events()
    factory = ProviderFactory(accounts, registry, {}, events)
    web_p = _prov(api, accounts, on_expired=lambda: factory.fall_back(
        "spotify", SmapiProvider(Smapi(linked=False), SonosAccs()), "spotify_fallback"))
    registry.set_slot("spotify", web_p)
    api.access, api.grant_error = "other", "invalid_grant"
    with pytest.raises(ProviderAuthExpired):
        await web_p.search("x", ["track"], 5)
    assert registry.peek("spotify") is web_p and events.seen == []


async def test_sonos_target_matches_table(api, accounts):
    p = _prov(api, accounts, sonos=ServiceAccount(9, 2, "SA_X"))
    t = await p.sonos_target("spotify:track:" + T1)
    assert t.uri == "x-sonos-spotify:spotify%3Atrack%3Aaaa?sid=9&flags=8232&sn=2"
    t = await p.sonos_target("spotify:playlist:" + PL)
    assert t.uri == "x-rincon-cpcontainer:1006206cspotify%3Aplaylist%3Ap1?sid=9&flags=8300&sn=2"
    unlinked = await _prov(api, accounts).sonos_target("spotify:album:spotify:album:z")
    assert unlinked.uri == "https://open.spotify.com/album/z"


def test_ref_for_uri(api, accounts):
    assert _prov(api, accounts).ref_for_uri(
        "x-sonos-spotify:spotify%3Atrack%3Aaaa?sid=9&flags=8232&sn=2") == "spotify:track:" + T1


def test_ref_for_sonosprog_uri(api, accounts):
    uri = "x-sonosprog-spotify:spotify%3atrack%3aX?sid=9&flags=8224&sn=2"
    assert _prov(api, accounts).ref_for_uri(uri) == "spotify:track:spotify:track:X"


async def test_releases_are_singles_then_albums_over_all_pages(api, accounts):
    singles, albums = await _prov(api, accounts).releases("spotify:artist:spotify:artist:ar")
    assert [i.title for i in singles] == ["single0", "single1", "single2"]
    assert len(albums) == 200
    assert albums[0].ref == "spotify:album:spotify:album:album0" and albums[0].browsable
    asked = [(c[2]["include_groups"], c[2]["offset"]) for c in api.calls]
    # a page shorter than asked for moves the offset by what came, so nothing is skipped
    assert asked[:2] == [("single", "0"), ("single", "2")]
    assert asked[2:] == [("album", str(n)) for n in range(0, 200, 50)]


async def test_connect_then_complete(api, tmp_path):
    acc = AccountStore(tmp_path / "a.json")
    p = _prov(api, acc)
    step = await p.connect({"client_id": "cid"})
    assert step["step"] == "paste_url" and step["url"].startswith("https://accounts.spotify")
    state = parse_qs(urlparse(step["url"]).query)["state"][0]
    done = await p.complete(
        {"redirect_url": f"http://127.0.0.1:8585/callback?code=c&state={state}"})
    assert done == {"step": "done"}
    assert acc.get(ACCOUNT)["refresh_token"] == "first-refresh"
    assert p.status() == "connected"


async def test_sonos_linked_follows_the_sonos_account(api, accounts):
    assert await _prov(api, accounts).sonos_linked() is False
    linked = _prov(api, accounts, sonos=ServiceAccount(9, 2, "SA_X"))
    assert await linked.sonos_linked() is True


async def test_home_names_the_service_on_recently_played(api, accounts):
    [shelf] = await _prov(api, accounts).home()
    assert (shelf.title, shelf.section) == ("Recently played on Spotify", "recent")
    assert shelf.items[0].title == "Song"


# -- relay sign-in ---------------------------------------------------------------------------
ORIGIN = "http://ha.local:8123"


def _q(url):
    return {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}


def _b64(s):
    return base64.urlsafe_b64encode(s.encode()).rstrip(b"=").decode()


async def _relay(api, tmp_path, now=None):
    acc = AccountStore(tmp_path / "a.json")
    p = _prov(api, acc, now=now)
    step = await p.connect({"client_id": "cid", "mode": "relay", "origin": ORIGIN})
    return p, acc, step, _q(step["url"])


def test_begin_defaults_to_the_paste_address():
    assert _q(pkce.begin("cid")[0])["redirect_uri"] == pkce.REDIRECT_URI


async def test_relay_connect_uses_relay_address_and_origin_in_state(api, tmp_path):
    _, _, step, q = await _relay(api, tmp_path)
    assert q["redirect_uri"] == pkce.RELAY_URI
    assert q["state"].endswith("." + _b64(ORIGIN))
    assert step["step"] == "paste_url"


async def test_paste_connect_keeps_the_paste_address(api, tmp_path):
    p = _prov(api, AccountStore(tmp_path / "a.json"))
    step = await p.connect({"client_id": "cid", "mode": "paste"})
    q = _q(step["url"])
    assert q["redirect_uri"] == pkce.REDIRECT_URI and "." not in q["state"]


async def test_complete_in_relay_mode_sends_the_relay_address(api, tmp_path):
    p, _, _, q = await _relay(api, tmp_path)
    await p.complete({"redirect_url": f"{pkce.RELAY_URI}?code=c&state={q['state']}"})
    assert api.forms[-1]["redirect_uri"] == pkce.RELAY_URI


async def test_finish_succeeds_once_then_fails_on_reuse(api, tmp_path):
    p, acc, _, q = await _relay(api, tmp_path)
    url = f"{ORIGIN}/spotify-callback?code=c&state={q['state']}"
    assert await p.finish(url) == {"step": "done"}
    assert api.forms[-1]["redirect_uri"] == pkce.RELAY_URI
    assert acc.get(ACCOUNT)["refresh_token"] == "first-refresh"
    with pytest.raises(InvalidRequest):
        await p.finish(url)


async def test_two_simultaneous_finishes_let_only_one_exchange_the_code(api, tmp_path):
    import asyncio
    p, _, _, q = await _relay(api, tmp_path)
    url = f"{ORIGIN}/spotify-callback?code=c&state={q['state']}"
    results = await asyncio.gather(p.finish(url), p.finish(url), return_exceptions=True)
    assert sorted(type(r).__name__ for r in results) == ["InvalidRequest", "dict"]
    assert len(api.forms) == 1


async def test_failed_exchange_keeps_the_attempt(api, tmp_path):
    p, _, _, q = await _relay(api, tmp_path)
    url = f"{ORIGIN}/spotify-callback?code=c&state={q['state']}"
    api.grant_error = "invalid_grant"
    with pytest.raises(InvalidRequest):
        await p.finish(url)
    api.grant_error = None
    assert await p.finish(url) == {"step": "done"}


async def test_finish_with_wrong_state_fails_and_keeps_the_attempt(api, tmp_path):
    p, _, _, q = await _relay(api, tmp_path)
    with pytest.raises(InvalidRequest):
        await p.finish(f"{ORIGIN}/spotify-callback?code=c&state=wrong")
    assert await p.finish(f"{ORIGIN}/spotify-callback?code=c&state={q['state']}") == {
        "step": "done"}


async def test_finish_without_an_attempt_fails(api, tmp_path):
    with pytest.raises(InvalidRequest):
        await _prov(api, AccountStore(tmp_path / "a.json")).finish("http://x/?code=c&state=s")


async def test_finish_after_ten_minutes_fails(api, tmp_path):
    clock = [1000.0]
    p, _, _, q = await _relay(api, tmp_path, now=lambda: clock[0])
    clock[0] += 601
    with pytest.raises(InvalidRequest):
        await p.finish(f"{ORIGIN}/spotify-callback?code=c&state={q['state']}")


@pytest.mark.parametrize("body", [{}, {"origin": "ftp://x"}, {"origin": ""}])
async def test_relay_needs_an_http_origin(api, tmp_path, body):
    p = _prov(api, AccountStore(tmp_path / "a.json"))
    with pytest.raises(InvalidRequest):
        await p.connect({"client_id": "cid", "mode": "relay", **body})


async def test_a_second_connect_replaces_the_first_attempt(api, tmp_path):
    p, _, _, first = await _relay(api, tmp_path)
    second = _q((await p.connect({"client_id": "cid", "mode": "relay", "origin": ORIGIN}))["url"])
    with pytest.raises(InvalidRequest):
        await p.finish(f"{ORIGIN}/spotify-callback?code=c&state={first['state']}")
    assert await p.finish(f"{ORIGIN}/spotify-callback?code=c&state={second['state']}") == {
        "step": "done"}


async def test_factory_finish_emits_accounts_changed(api, tmp_path):
    from roomencore.music.wiring import SpotifySlot
    acc = AccountStore(tmp_path / "a.json")
    events = []

    class Store:
        def music_event(self, e):
            events.append(e)

    reg = Registry()
    slot = SpotifySlot(_prov(api, acc), SmapiProvider(Smapi(False), SonosAccs()), lambda e: None)
    f = ProviderFactory(acc, reg, {"spotify": lambda a: slot}, Store())
    step = await f.connect("spotify", {"client_id": "cid", "mode": "relay", "origin": ORIGIN})
    state = _q(step["url"])["state"]
    done = await f.finish("spotify", {"redirect_url": f"{ORIGIN}/x?code=c&state={state}"})
    assert done == {"step": "done"} and events == [{"type": "music_accounts_changed"}]
