"""Home sections: what each provider offers, the default layout and rendering in order."""
import pytest

from roomencore.errors import InvalidRequest
from roomencore.music.home import build_home
from roomencore.music.home_layout import (
    LOCAL,
    Section,
    default_layout,
    options,
    validate,
)
from roomencore.music.model import Capability, Shelf
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry


class Both(FakeProvider):
    async def home(self):
        await self._hit("home")
        return [Shelf("Station", self.id, [self._station("s1")]),
                Shelf("Recently played", self.id, [self._album("a1")], section="recent"),
                Shelf("For you", self.id, [self._playlist("p1")])]


def reg(*providers) -> Registry:
    r = Registry()
    for p in providers:
        r.add(p)
    return r


def sonos() -> FakeProvider:
    p = FakeProvider("sonos", "Sonos", caps={Capability.LIBRARY})
    p.library_kinds = ["favourites", "playlists"]
    return p


def test_options_follow_capabilities():
    spotify = FakeProvider("spotify", "Spotify", caps={Capability.SEARCH, Capability.RECENT})
    got = {(o["kind"], o["provider"]) for o in options(reg(spotify, sonos()))}
    assert got == {("recent", LOCAL), ("suggestions", LOCAL), ("pins", LOCAL),
                   ("recent", "spotify"), ("pins", "spotify"),
                   ("playlists", "sonos"), ("favourites", "sonos")}


def test_option_carries_name_and_status():
    off = FakeProvider("apple", "Apple Music", caps={Capability.RECENT})
    off.set_status("not_connected")
    [_, _, _, opt, _] = options(reg(off))
    assert opt == {"kind": "recent", "provider": "apple", "provider_name": "Apple Music",
                   "status": "not_connected"}


def test_default_is_history_then_each_provider_recent_then_suggestions():
    spotify = FakeProvider("spotify", caps={Capability.RECENT})
    apple = FakeProvider("apple")
    assert default_layout(reg(spotify, apple, sonos()), {}) == [
        Section("suggestions", LOCAL), Section("recent", LOCAL), Section("recent", "apple"),
        Section("suggestions", "apple"), Section("recent", "spotify")]


def test_validate_rejects_duplicates_and_unoffered():
    r = reg(FakeProvider("spotify", caps={Capability.RECENT}))
    validate([Section("recent", "spotify"), Section("recent", LOCAL)], r)
    with pytest.raises(InvalidRequest, match="twice"):
        validate([Section("recent", LOCAL), Section("recent", LOCAL)], r)
    with pytest.raises(InvalidRequest, match="spotify"):
        validate([Section("suggestions", "spotify")], r)
    with pytest.raises(InvalidRequest, match="nope"):
        validate([Section("recent", "nope")], r)


async def test_build_follows_layout_and_calls_home_once():
    apple = Both("apple")
    local = [Shelf("Usually played now", LOCAL, [apple._album("a1")]),
             Shelf("Recently played", LOCAL, [apple._album("a1")], section="recent")]
    shelves = await build_home(reg(apple), [Section("recent", "apple"), Section("recent", LOCAL),
                                            Section("suggestions", "apple")], local)
    assert [(s.title, s.provider, s.section) for s in shelves] == [
        ("Recently played", "apple", "recent"), ("Recently played", LOCAL, "recent"),
        ("Station", "apple", "suggestions"), ("For you", "apple", "suggestions")]
    assert apple.calls["home"] == 1


async def test_build_library_sections():
    s = sonos()
    s.library_kinds = ["playlist"]
    [shelf] = await build_home(reg(s), [Section("playlists", "sonos")], [])
    assert (shelf.title, shelf.section) == ("Sonos playlists", "playlists")
    assert shelf.items[0].ref == "sonos:playlist:p1"


async def test_build_skips_missing_disconnected_and_failing():
    off = Both("apple")
    off.set_status("needs_reconnect")
    bad = FakeProvider("spotify", fail=RuntimeError("x"))
    layout = [Section("recent", "apple"), Section("playlists", "spotify"),
              Section("recent", "gone")]
    shelves = await build_home(reg(off, bad), layout, [])
    assert shelves == [] and off.calls["home"] == 0


async def test_build_without_layout_uses_default():
    shelves = await build_home(reg(Both("apple")), None, [])
    assert [s.title for s in shelves] == ["Recently played", "Station", "For you"]


def test_stored_layout_parses_and_drops_malformed():
    from roomencore.music.home_layout import stored_layout
    assert stored_layout(None) is None
    assert stored_layout([{"kind": "recent", "provider": "apple"}, {"kind": "x", "provider": "a"},
                          "junk", {"kind": "recent"}]) == [Section("recent", "apple")]
