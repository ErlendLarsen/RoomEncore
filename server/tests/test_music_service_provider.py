from types import SimpleNamespace

import pytest
from soco.exceptions import MusicServiceAuthException, MusicServiceException

from roomencore.errors import (
    NotFound,
    NotSupported,
    ProviderAuthExpired,
    ProviderNotConnected,
    ServiceError,
)
from roomencore.music.providers.service_provider import CACHE_MAX, ServiceProvider
from roomencore.music.ref_registry import Registry
from roomencore.music.search import search_all
from roomencore.music.service_items import ServiceInfo
from roomencore.music.smapi import SmapiService
from roomencore.music.tokens import TokenFile


def raw(id_, title, item_type, **extra):
    return SimpleNamespace(metadata={"id": id_, "title": title, "item_type": item_type, **extra})


class Result(list):
    def __init__(self, items, total_matches=None):
        super().__init__(items)
        self.total_matches = total_matches


class Svc:
    service_id = "277"

    def __init__(self):
        self.calls = []
        self.fail = None
        self.categories = ["stations", "shows"]
        self.broken = set()
        self.pages = {"root": lambda index, count: Result(
            [raw("cat:channels", "Channels", "container")] if index == 0 else [])}
        self.found = {"stations": [raw("live:p3", "P3", "stream", mime_type="audio/aac")],
                      "shows": [raw("show:1", "A show", "container")]}
        self.media = {"live:p3": {"title": "P3", "mimeType": "audio/aac", "itemType": "stream",
                                  "streamMetadata": {"logo": "http://art/p3.png"}}}

    def _check(self, call):
        self.calls.append(call)
        if self.fail:
            raise self.fail

    @property
    def available_search_categories(self):
        self._check(("categories",))
        return self.categories

    def search(self, category, term="", index=0, count=100):
        self._check(("search", category))
        if category in self.broken:
            raise MusicServiceException("boom")
        return Result(self.found[category])

    def get_metadata(self, item="root", index=0, count=100):
        self._check(("meta", item, index, count))
        return self.pages[item](index, count)

    def get_media_metadata(self, item_id):
        self._check(("media", item_id))
        if item_id not in self.media:
            raise MusicServiceException("Item not found")
        return self.media[item_id]

    def begin_authentication(self):
        return "https://link.example/abc"

    def complete_authentication(self):
        self.store.save_token_pair("277", "hh", ("tok", "key"))


class Accounts:
    def __init__(self):
        self.lookups = 0

    async def get(self, sid):
        self.lookups += 1
        return None


def build(tmp_path, auth="Anonymous", svc=None, linked=False, factory=None, id_=277):
    svc = svc or Svc()
    svc.store = tokens = TokenFile(tmp_path / "tokens.json")
    if linked:
        tokens.save_token_pair(str(id_), "hh", ("t", "k"))
    info = ServiceInfo(id=id_, name="Radio", auth=auth)
    smapi = SmapiService(info.name, lambda: object(), tokens,
                         factory=factory or (lambda *a, **kw: svc), anonymous=info.anonymous)
    provider = ServiceProvider(info, smapi, Accounts())
    provider.fake = svc
    return provider


@pytest.fixture
def provider(tmp_path):
    return build(tmp_path)


@pytest.fixture
def linked_provider(tmp_path):
    p = build(tmp_path, auth="DeviceLink", linked=True)
    p.fake.fail = MusicServiceAuthException("expired")
    return p


async def test_anonymous_browses_without_token(provider):
    page = await provider.library("browse")
    assert [i.title for i in page.items] == ["Channels"]
    assert provider.fake.calls == [("meta", "root", 0, 50)]
    assert (provider.id, provider.service_id, provider.library_kinds) == ("s277", 277, ["browse"])
    assert provider.status() == "connected"


async def test_library_rejects_other_kinds_and_bad_cursor(provider):
    with pytest.raises(NotSupported):
        await provider.library("tracks")
    with pytest.raises(Exception, match="bad cursor"):
        await provider.library("browse", "x")


def numbered(total, give, total_matches=None, ignore_index=False):
    def page(index, count):
        start = 0 if ignore_index else index
        return Result([raw(f"t{i}", f"T{i}", "track") for i in range(total)][start:start + give],
                      total_matches)
    return page


async def walk(provider, ref):
    titles, cursor = [], None
    for _ in range(20):
        page = await provider.children(ref, cursor)
        titles += [i.title for i in page.items]
        cursor = page.next
        if cursor is None:
            return titles
    raise AssertionError("paging never ended")


@pytest.mark.parametrize("total_matches", [None, 7])
async def test_short_pages_are_followed_to_the_end(provider, total_matches):
    provider.fake.pages["c"] = numbered(7, 3, total_matches)
    assert await walk(provider, "s277:shelf:c") == [f"T{i}" for i in range(7)]


@pytest.mark.parametrize("give", [3, 80])
async def test_a_service_ignoring_the_index_does_not_loop(provider, give):
    provider.fake.pages["c"] = numbered(give, give, ignore_index=True)
    assert await walk(provider, "s277:playlist:c") == [f"T{i}" for i in range(give)]


async def test_target_after_restart_reads_metadata(provider):
    t = await provider.sonos_target("s277:station:live:p3")
    assert t.how == "set_uri" and "P3" in t.metadata


async def test_seen_items_need_no_lookup(provider):
    await provider.search("x", ["station"], 10)
    provider.fake.calls.clear()
    assert "P3" in (await provider.sonos_target("s277:station:live:p3")).metadata
    assert (await provider.item("s277:station:live:p3")).title == "P3"
    assert provider.fake.calls == []


async def test_item_after_restart(provider):
    item = await provider.item("s277:station:live:p3")
    assert (item.title, item.art_url, item.playable) == ("P3", "https://art/p3.png", True)
    head = await provider.item("s277:album:a:1")
    assert (head.title, head.browsable, head.playable) == ("", True, True)
    assert provider.fake.calls == [("media", "live:p3")]


async def test_containers_need_no_lookup_and_share_one_account_lookup(provider):
    targets = await provider.sonos_targets(["s277:album:a", "s277:playlist:b"])
    assert [t.how for t in targets] == ["enqueue", "enqueue"]
    assert provider.fake.calls == [] and provider.accounts.lookups == 1


async def test_unknown_item_is_a_service_error(provider):
    with pytest.raises(ServiceError):
        await provider.sonos_target("s277:track:gone")
    provider.fake.media["empty"] = None
    with pytest.raises(NotFound):
        await provider.item("s277:track:empty")


async def test_cache_is_bounded(provider):
    provider.fake.pages["c"] = lambda i, n: Result(
        [raw(f"t{k}", "T", "track") for k in range(CACHE_MAX + 10)])
    await provider.children("s277:shelf:c")
    assert len(provider._seen) == CACHE_MAX


async def test_search_puts_folders_under_playlists(provider):
    pages = await provider.search("x", ["station", "playlist"], 10)
    assert [i.kind for i in pages["playlist"].items] == ["shelf"]
    assert [i.title for i in pages["station"].items] == ["P3"]


async def test_search_returns_only_requested_sections_up_to_limit(provider):
    provider.fake.found["stations"] = [raw(f"s{i}", "S", "stream") for i in range(5)]
    pages = await provider.search("x", ["station"], 2)
    assert list(pages) == ["station"] and len(pages["station"].items) == 2


async def test_one_failing_category_keeps_the_others(provider):
    provider.fake.broken = {"shows"}
    pages = await provider.search("x", ["station", "playlist"], 10)
    assert len(pages["station"].items) == 1 and pages["playlist"].items == []


async def test_every_category_failing_is_an_error(provider):
    provider.fake.broken = {"shows", "stations"}
    with pytest.raises(ServiceError):
        await provider.search("x", ["station"], 10)


async def test_junk_results_are_skipped(provider):
    provider.fake.pages["root"] = lambda i, n: Result(
        [object(), raw("a", "A", "stream", stream_metadata=5, mime_type=None),
         raw("ok", "Ok", "container")])
    assert "Ok" in [i.title for i in (await provider.library("browse")).items]


@pytest.mark.parametrize("call", [
    lambda p: p.library("browse"),
    lambda p: p.search("x", ["station"], 5),
])
async def test_auth_fault_needs_reconnect(linked_provider, call):
    with pytest.raises(ProviderAuthExpired):
        await call(linked_provider)
    assert linked_provider.status() == "needs_reconnect"
    with pytest.raises(ProviderAuthExpired):
        await linked_provider.library("browse")


async def test_never_linked_is_not_connected(tmp_path):
    p = build(tmp_path, auth="DeviceLink")
    assert p.status() == "not_connected"
    with pytest.raises(ProviderNotConnected):
        await p.library("browse")
    assert p.status() == "not_connected" and p.fake.calls == []


async def test_connect_complete_disconnect(tmp_path):
    p = build(tmp_path, auth="AppLink")
    assert await p.connect({}) == {"step": "open_url", "url": "https://link.example/abc"}
    assert await p.complete({}) == {"step": "done"} and p.status() == "connected"
    await p.disconnect()
    assert p.status() == "not_connected"


async def test_anonymous_connect_is_done(provider):
    assert await provider.connect({}) == {"step": "done"}
    assert await provider.complete({}) == {"step": "done"}
    await provider.disconnect()
    assert provider.status() == "connected"


def broken_factory(*args, **kwargs):
    raise MusicServiceException("service is down")


async def test_broken_service_does_not_break_status_or_search(tmp_path):
    down = build(tmp_path, factory=broken_factory)
    assert down.status() == "connected"
    with pytest.raises(ServiceError):
        await down.library("browse")
    registry = Registry()
    registry.add(down)
    registry.add(build(tmp_path, id_=300))
    groups = (await search_all(registry, "x", ["station"]))["groups"]
    assert {g["provider"]: g["status"] for g in groups} == {"s277": "error", "s300": "ok"}


def test_ref_for_uri_recognises_play_from_outside(provider):
    uri = "x-sonosapi-stream:live%3ap3?sid=277&flags=8224&sn=3"
    assert provider.ref_for_uri(uri) == "s277:station:live:p3"
    assert provider.ref_for_uri(uri.replace("277", "9")) is None
