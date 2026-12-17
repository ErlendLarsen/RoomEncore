import time
from types import SimpleNamespace

import pytest
from soco.exceptions import MusicServiceAuthException, MusicServiceException

from roomencore.errors import (
    InvalidRequest,
    NotFound,
    NotSupported,
    ProviderAuthExpired,
    ProviderNotConnected,
    ServiceError,
)
from roomencore.music import pins
from roomencore.music.providers import service_provider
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
        return Result(self.found[category][:count])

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
    assert provider.fake.calls == [("meta", "root", 0, 50), ("meta", "root", 1, 50)]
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


async def test_search_puts_folders_under_shelf(provider):
    provider.fake.pages["show:1"] = lambda i, n: Result([])
    pages = await provider.search("x", ["station", "shelf", "playlist"], 10)
    assert [i.kind for i in pages["shelf"].items] == ["shelf"]
    assert pages["playlist"].items == []
    assert [i.title for i in pages["station"].items] == ["P3"]


async def test_search_ranks_by_title_before_the_limit(provider):
    titles = ["Other", "My News Hour", "news daily", "NEWS", "Old news", "Newsroom"]
    provider.fake.categories = ["stations"]
    provider.fake.found["stations"] = [raw(f"s{n}", t, "stream") for n, t in enumerate(titles)]
    pages = await provider.search("News", ["station"], 5)
    assert [i.title for i in pages["station"].items] == [
        "NEWS", "news daily", "Newsroom", "My News Hour", "Old news"]


def folders(provider, count):
    provider.fake.categories = ["shows"]
    provider.fake.found["shows"] = [raw(f"cat:{n}", f"Folder {n}", "container")
                                    for n in range(count)]
    for n in range(count):
        provider.fake.pages[f"cat:{n}"] = lambda i, c, n=n: Result(
            [raw(f"e{n}", f"Episode {n}", "track")])


async def test_a_few_folders_are_replaced_by_their_contents(provider):
    folders(provider, 3)
    pages = await provider.search("x", ["shelf", "track"], 10)
    assert pages["shelf"].items == []
    assert [i.title for i in pages["track"].items] == ["Episode 0", "Episode 1", "Episode 2"]


async def test_many_folders_or_mixed_results_are_kept(provider):
    folders(provider, 4)
    assert len((await provider.search("x", ["shelf"], 10))["shelf"].items) == 4
    folders(provider, 1)
    provider.fake.found["shows"].append(raw("live", "Live", "stream"))
    assert len((await provider.search("x", ["shelf"], 10))["shelf"].items) == 1
    assert not [c for c in provider.fake.calls if c[0] == "meta"]


async def test_an_empty_or_failing_folder_is_kept(provider):
    folders(provider, 2)
    provider.fake.pages["cat:0"] = lambda i, c: Result([])
    del provider.fake.pages["cat:1"]  # KeyError: a service error
    pages = await provider.search("x", ["shelf", "track"], 10)
    assert [i.title for i in pages["shelf"].items] == ["Folder 0", "Folder 1"]
    assert pages["track"].items == []


def slow(page):
    def run(index, count):
        time.sleep(0.3)
        return page(index, count)
    return run


async def test_a_slow_folder_is_kept(provider, monkeypatch):
    monkeypatch.setattr(service_provider, "FOLDER_WAIT_S", 0.05)
    folders(provider, 2)
    provider.fake.pages["cat:0"] = slow(provider.fake.pages["cat:0"])
    pages = await provider.search("x", ["shelf", "track"], 10)
    assert [i.title for i in pages["shelf"].items] == ["Folder 0"]
    assert [i.title for i in pages["track"].items] == ["Episode 1"]


async def test_folders_stay_closed_when_only_shelves_are_asked_for(provider):
    folders(provider, 2)
    pages = await provider.search("x", ["shelf"], 10)
    assert [i.title for i in pages["shelf"].items] == ["Folder 0", "Folder 1"]
    assert not [c for c in provider.fake.calls if c[0] == "meta"]


async def test_no_cursor_when_the_peek_is_slow(provider, monkeypatch):
    monkeypatch.setattr(service_provider, "PEEK_WAIT_S", 0.05)
    page = numbered(7, 3)
    provider.fake.pages["c"] = lambda i, n: slow(page)(i, n) if i else page(i, n)
    result = await provider.children("s277:shelf:c")
    assert len(result.items) == 3 and result.next is None


async def test_peek_ignores_items_from_earlier_pages(provider):
    served = {0: ["a", "b"], 2: ["c"], 3: ["a"]}
    provider.fake.pages["c"] = lambda i, n: Result([raw(x, x, "track") for x in served[i]])
    first = await provider.children("s277:shelf:c")
    second = await provider.children("s277:shelf:c", first.next)
    assert (first.next, second.next) == ("2", None)


def calls_to(provider, container):
    return [c[2] for c in provider.fake.calls if c[:2] == ("meta", container)]


async def test_no_cursor_when_the_next_page_has_nothing_new(provider):
    provider.fake.pages["c"] = numbered(3, 3)
    assert (await provider.children("s277:shelf:c")).next is None
    assert calls_to(provider, "c") == [0, 3]
    provider.fake.pages["d"] = lambda i, n: Result([raw("a", "A", "track")])  # ignores index
    assert (await provider.children("s277:shelf:d")).next is None


async def test_no_cursor_when_the_peek_fails(provider):
    def page(index, count):
        if index:
            raise MusicServiceException("boom")
        return Result([raw("a", "A", "track")])
    provider.fake.pages["c"] = page
    result = await provider.children("s277:shelf:c")
    assert [i.title for i in result.items] == ["A"] and result.next is None


@pytest.mark.parametrize(("give", "total"), [(50, None), (3, 7)])
async def test_full_pages_and_totals_need_no_peek(provider, give, total):
    provider.fake.pages["c"] = numbered(70, give, total)
    assert (await provider.children("s277:shelf:c")).next == str(give)
    assert calls_to(provider, "c") == [0]


async def test_search_returns_only_requested_sections_up_to_limit(provider):
    provider.fake.found["stations"] = [raw(f"s{i}", "S", "stream") for i in range(5)]
    pages = await provider.search("x", ["station"], 2)
    assert list(pages) == ["station"] and len(pages["station"].items) == 2


async def test_search_pages_through_the_ranked_results(provider):
    provider.fake.found["stations"] = [raw(f"s{i}", f"S{i}", "stream") for i in range(5)]
    first = (await provider.search("x", ["station"], 2))["station"]
    second = (await provider.search("x", ["station"], 2, first.next))["station"]
    last = (await provider.search("x", ["station"], 2, second.next))["station"]
    titles = [i.title for p in (first, second, last) for i in p.items]
    assert sorted(titles) == [f"S{i}" for i in range(5)]
    assert (first.next, second.next, last.next) == ("2", "4", None)


async def test_search_with_a_bad_cursor_is_refused(provider):
    with pytest.raises(InvalidRequest):
        await provider.search("x", ["station"], 2, "abc")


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


async def test_a_pinned_container_keeps_its_title_after_a_restart(provider):
    registry = Registry()
    registry.add(provider)
    ref = f"{provider.id}:album:night"
    pins.present([{"ref": ref, "kind": "album", "title": "Night Album", "playable": True,
                   "browsable": True, "provider": provider.id}], registry)
    assert (await provider.item(ref)).title == "Night Album"
    assert "Night Album" in (await provider.sonos_target(ref)).metadata
