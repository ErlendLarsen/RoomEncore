"""The Sonos-linked Spotify library, browsed over SMAPI (8a.3c)."""
import pytest

from roomencore.errors import NeedsLink, ProviderAuthExpired
from roomencore.model import MediaItem
from roomencore.music.providers.smapi_provider import SmapiProvider


def media(id_, kind):
    return MediaItem(id=id_, title="T " + id_, subtitle="Sub", art_url="http://a/1.jpg",
                     kind=kind, service="Spotify", uri="", metadata=None)


class Lib:
    def __init__(self):
        self.tree = {"root": [("root:browse", "Browse"), ("root:lib", "Your Library")],
                     "root:lib": [("lib:pl", "Playlists"), ("lib:al", "Albums"),
                                  ("lib:liked", "Liked Songs")]}
        self.pages = {"lib:pl": [media("spotify:user:bob:playlist:P1", "playlist"),
                                 media("spotify:playlist:P2", "playlist")],
                      "lib:al": [media("spotify:album:A1", "album")],
                      "lib:liked": [media("spotify:track:T1", "track"), media("opaque", "track")]}
        self.fail = None
        self.calls = []

    def linked(self):
        return True

    async def containers(self, cid):
        self.calls.append(("containers", cid))
        if self.fail:
            raise self.fail
        return self.tree.get(cid, [])

    async def browse(self, cid, index, count):
        self.calls.append(("browse", cid, index, count))
        if self.fail:
            raise self.fail
        items = self.pages.get(cid, [])
        return items[index:index + count], len(items[index:index + count])


class Accs:
    async def get(self, sid):
        return None


@pytest.fixture
def lib():
    return Lib()


async def test_playlists_come_from_the_discovered_container_with_spotify_refs(lib):
    page = await SmapiProvider(lib, Accs()).library("playlists")
    assert [i.ref for i in page.items] == ["spotify:playlist:spotify:playlist:P1",
                                           "spotify:playlist:spotify:playlist:P2"]
    assert page.items[0].kind == "playlist" and page.next is None
    assert ("browse", "lib:pl", 0, 50) in lib.calls


async def test_liked_songs_are_the_tracks_kind_and_opaque_ids_are_skipped(lib):
    page = await SmapiProvider(lib, Accs()).library("tracks")
    assert [i.ref for i in page.items] == ["spotify:track:spotify:track:T1"]


async def test_a_full_page_gives_a_cursor(lib):
    lib.pages["lib:al"] = [media(f"spotify:album:A{n}", "album") for n in range(60)]
    p = SmapiProvider(lib, Accs())
    first = await p.library("albums")
    assert len(first.items) == 50 and first.next == "50"
    second = await p.library("albums", first.next)
    assert len(second.items) == 10 and second.next is None


async def test_discovery_is_cached_once_found(lib):
    p = SmapiProvider(lib, Accs())
    await p.library("albums")
    await p.library("playlists")
    asked = [c[1] for c in lib.calls if c[0] == "containers"]
    assert asked == ["root", "root:lib"]


async def test_a_kind_with_no_container_is_an_empty_page(lib):
    lib.tree = {"root": [("x", "Browse")]}
    p = SmapiProvider(lib, Accs())
    assert (await p.library("albums")).items == []
    await p.library("albums")  # nothing found: asked again next time
    assert [c[1] for c in lib.calls if c[0] == "containers"] == ["root", "root"]


async def test_expired_link_is_auth_expired_and_needs_reconnect(lib):
    lib.fail = NeedsLink("Spotify")
    p = SmapiProvider(lib, Accs())
    with pytest.raises(ProviderAuthExpired):
        await p.library("playlists")
    assert p.status() == "needs_reconnect"
    lib.fail = None
    await p.library("playlists")
    assert p.status() == "connected"


@pytest.mark.parametrize(("text", "uri"), [
    ("spotify:track:T1", "spotify:track:T1"),
    ("spotify:user:bob:playlist:P1", "spotify:playlist:P1"),
    ("x-rincon-cpcontainer:1006206cspotify%3auser%3abob%3aplaylist%3aP1", "spotify:playlist:P1"),
    ("opaque", None),
])
def test_spotify_uri_in_normalises_user_playlists(text, uri):
    from roomencore.music.providers.spotify_sonos import spotify_uri_in
    assert spotify_uri_in(text) == uri


async def test_a_bad_cursor_is_invalid(lib):
    from roomencore.errors import InvalidRequest
    with pytest.raises(InvalidRequest):
        await SmapiProvider(lib, Accs()).library("albums", "x")
