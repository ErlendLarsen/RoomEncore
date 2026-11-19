import time

import pytest

from roomencore.errors import NeedsLink, NotFound, error_code
from roomencore.model import MediaItem
from roomencore.music.fake import FakeProvider
from roomencore.music.registry import Music


def item(id, title, kind="track", service="x", subtitle=None):
    return MediaItem(id=id, title=title, subtitle=subtitle, art_url=None, kind=kind,
                     service=service, uri=f"uri:{id}", metadata=None)


async def test_search_groups_results_by_provider_in_order():
    a = FakeProvider("Apple Music", [item("1", "Hello", service="Apple Music"),
                                     item("2", "Hello LP", kind="album")])
    s = FakeProvider("Spotify", [item("3", "hello again", service="Spotify")])
    out = await Music([a, s]).search("HELLO", ["track"], 10)
    assert [x["service"] for x in out] == ["Apple Music", "Spotify"]
    assert [i.id for i in out[0]["items"]] == ["1"]
    assert [i.id for i in out[1]["items"]] == ["3"]


async def test_failing_provider_returns_error_section_and_others_still_answer():
    bad = FakeProvider("Apple Music", [])
    bad.fail_with(RuntimeError("boom"))
    good = FakeProvider("Spotify", [item("3", "Hello")])
    out = await Music([bad, good]).search("hello", ["track"], 10)
    assert out[0] == {"service": "Apple Music", "items": [], "error": "unavailable"}
    assert len(out[1]["items"]) == 1 and "error" not in out[1]


async def test_slow_provider_times_out():
    slow = FakeProvider("Apple Music", [item("1", "Hello")])
    slow.delay_s = 1
    t0 = time.monotonic()
    out = await Music([slow], timeout_s=0.05).search("hello", ["track"], 10)
    assert out[0]["error"] == "timeout"
    assert time.monotonic() - t0 < 0.5


async def test_needs_link_maps_to_relink():
    p = FakeProvider("Spotify", [])
    p.fail_with(NeedsLink())
    out = await Music([p]).search("x", ["track"], 10)
    assert out[0]["error"] == "relink"
    assert error_code(NeedsLink()) == (409, "needs_link")


async def test_unknown_provider_album_is_not_found():
    music = Music([FakeProvider("Apple Music", [])])
    with pytest.raises(NotFound):
        music.provider("Nope")


async def test_add_remove_and_album():
    alb = item("al", "Album", kind="album")
    p = FakeProvider("Apple Music", [alb], {"al": [item("t1", "One")]})
    music = Music([])
    music.add(p)
    head, tracks = await music.provider("Apple Music").album("al")
    assert head == alb and [t.id for t in tracks] == ["t1"]
    music.remove("Apple Music")
    with pytest.raises(NotFound):
        music.provider("Apple Music")


async def test_provider_busy_maps_to_busy_code():
    from roomencore.music.provider import ProviderBusy
    p = FakeProvider("Apple Music", [])
    p.fail_with(ProviderBusy())
    out = await Music([p]).search("x", ["track"], 5)
    assert out == [{"service": "Apple Music", "items": [], "error": "busy"}]


def test_each_service_gets_eight_seconds_inside_the_integration_limit():
    # The Home Assistant integration gives a whole request 10 s; a service gets most of it.
    assert Music([])._timeout_s == 8.0
