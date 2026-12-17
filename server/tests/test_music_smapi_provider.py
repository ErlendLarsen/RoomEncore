"""Spotify through the Sonos-linked account (SMAPI) as a music provider (spec §7.6)."""
import pytest

from roomencore.errors import InvalidRequest, NeedsLink, ProviderAuthExpired
from roomencore.model import MediaItem
from roomencore.music.model import Capability, PlayTarget
from roomencore.music.providers.smapi_provider import SmapiProvider
from roomencore.music.providers.spotify_sonos import (
    SPOTIFY_SID,
    spotify_ref_for_uri,
    spotify_target,
)
from roomencore.music.sonos_accounts import ServiceAccount

DESC = "SA_RINCON2311_X_#Svc2311-0-Token"
ACC = ServiceAccount(9, 2, DESC)


def media(id_, kind="track", uri=""):
    return MediaItem(id=id_, title="Hello", subtitle="Adele - 25", art_url="http://a/1.jpg",
                     kind=kind, service="Spotify", uri=uri, metadata=None)


class Svc:
    def __init__(self):
        self.link = False
        self.fail = None
        self.results = [media("spotify:track:1"), media("spotify:album:2", "album"),
                        media("spotify:playlist:3", "playlist")]
        self.calls = []
        self.indexes = []

    def linked(self):
        return self.link

    async def begin_link(self):
        return "https://link.example/abc"

    async def complete_link(self):
        self.link = True

    async def unlink(self):
        self.link = False

    async def search(self, q, kinds, limit, index=0):
        self.calls.append((q, list(kinds), limit))
        self.indexes.append(index)
        if self.fail:
            raise self.fail
        return [m for m in self.results if m.kind in kinds][index:index + limit * len(kinds)]


class Accs:
    def __init__(self, acc=None):
        self.acc = acc

    async def get(self, sid):
        return self.acc


@pytest.fixture
def svc():
    s = Svc()
    s.link = True
    return s


def test_identity(svc):
    p = SmapiProvider(svc, Accs())
    assert (p.id, p.name) == ("spotify", "Spotify")
    assert p.capabilities == {Capability.SEARCH, Capability.LIBRARY, Capability.RECOMMENDATIONS,
                              Capability.LINKS}
    assert p.library_kinds == ["playlists", "albums", "tracks"]
    assert SPOTIFY_SID == 9


async def test_search_gives_spotify_refs_grouped_by_kind(svc):
    res = await SmapiProvider(svc, Accs()).search("hello", ["track", "album", "playlist"], 5)
    assert [i.ref for i in res["track"].items] == ["spotify:track:spotify:track:1"]
    assert [i.ref for i in res["album"].items] == ["spotify:album:spotify:album:2"]
    assert not res["playlist"].items[0].browsable  # no children() here
    assert res["album"].items[0].browsable
    assert not res["track"].items[0].browsable
    t = res["track"].items[0]
    assert (t.title, t.subtitle, t.art_url, t.provider) == (
        "Hello", "Adele - 25", "http://a/1.jpg", "spotify")
    assert svc.calls == [("hello", ["track", "album", "playlist"], 5)]


async def test_search_pages_with_a_cursor_and_stops_on_a_short_page(svc):
    svc.results = [media(f"spotify:track:{i}") for i in range(5)]
    p = SmapiProvider(svc, Accs())
    first = (await p.search("x", ["track"], 2))["track"]
    assert len(first.items) == 2 and first.next == "2"
    second = (await p.search("x", ["track"], 2, first.next))["track"]
    assert svc.indexes == [0, 2] and second.next == "4"
    last = (await p.search("x", ["track"], 2, second.next))["track"]
    assert len(last.items) == 1 and last.next is None


async def test_search_with_a_bad_cursor_is_refused(svc):
    with pytest.raises(InvalidRequest):
        await SmapiProvider(svc, Accs()).search("x", ["track"], 2, "abc")


async def test_search_skips_kinds_smapi_cannot_search(svc):
    res = await SmapiProvider(svc, Accs()).search("x", ["track", "artist"], 5)
    assert set(res) == {"track"} and svc.calls[0][1] == ["track"]


async def test_spotify_uri_recovered_from_sonos_uri_when_id_is_opaque(svc):
    svc.results = [media("0fffffffopaque", uri="x-sonos-spotify:spotify%3Atrack%3AXy?sid=9")]
    res = await SmapiProvider(svc, Accs()).search("x", ["track"], 5)
    assert res["track"].items[0].ref == "spotify:track:spotify:track:Xy"


async def test_needs_link_is_auth_expired_and_needs_reconnect(svc):
    p = SmapiProvider(svc, Accs())
    svc.fail = NeedsLink("relink")
    with pytest.raises(ProviderAuthExpired):
        await p.search("x", ["track"], 5)
    assert p.status() == "needs_reconnect"
    svc.fail = None
    assert await p.complete({}) == {"step": "done"}
    assert p.status() == "connected"


async def test_unlinked_is_not_connected_and_connect_opens_link():
    s = Svc()
    p = SmapiProvider(s, Accs())
    assert p.status() == "not_connected"
    assert await p.connect({}) == {"step": "open_url", "url": "https://link.example/abc"}
    assert await p.complete({}) == {"step": "done"} and p.status() == "connected"


async def test_sonos_target_uses_linked_account(svc):
    t = await SmapiProvider(svc, Accs(ACC)).sonos_target("spotify:track:spotify:track:1")
    assert t.uri == "x-sonos-spotify:spotify%3Atrack%3A1?sid=9&flags=8232&sn=2"


async def test_sonos_target_without_account_is_share_link(svc):
    t = await SmapiProvider(svc, Accs()).sonos_target("spotify:album:spotify:album:2")
    assert t == PlayTarget(uri="https://open.spotify.com/album/2", metadata=None)


def test_ref_for_uri(svc):
    assert SmapiProvider(svc, Accs()).ref_for_uri(
        "x-sonos-spotify:spotify%3Atrack%3A1?sid=9&flags=8232&sn=2") == \
        "spotify:track:spotify:track:1"


def _check(t, uri, item_id, cls):
    assert t.uri == uri and t.how == "enqueue"
    assert f'<item id="{item_id}" parentID="-1" restricted="true">' in t.metadata
    assert f"<upnp:class>{cls}</upnp:class>" in t.metadata and f">{DESC}</desc>" in t.metadata


def test_track_target():
    _check(spotify_target("spotify:track:1", "S", ACC),
           "x-sonos-spotify:spotify%3Atrack%3A1?sid=9&flags=8232&sn=2",
           "00032020spotify%3Atrack%3A1", "object.item.audioItem.musicTrack")


def test_album_target():
    key = "1004206cspotify%3Aalbum%3A2"
    _check(spotify_target("spotify:album:2", "A", ACC),
           f"x-rincon-cpcontainer:{key}?sid=9&flags=8300&sn=2", key,
           "object.container.album.musicAlbum")


def test_playlist_target():
    key = "1006206cspotify%3Aplaylist%3A3"
    _check(spotify_target("spotify:playlist:3", "P", ACC),
           f"x-rincon-cpcontainer:{key}?sid=9&flags=8300&sn=2", key,
           "object.container.playlistContainer")


def test_title_escaped():
    assert "<dc:title>A &amp; B</dc:title>" in spotify_target("spotify:track:1", "A & B",
                                                             ACC).metadata


@pytest.mark.parametrize("uri", ["spotify:track:1", "spotify:album:2", "spotify:playlist:3"])
def test_round_trip(uri):
    kind = uri.split(":")[1]
    assert spotify_ref_for_uri(spotify_target(uri, "t", ACC).uri) == f"spotify:{kind}:{uri}"


def test_other_uris_are_none():
    assert spotify_ref_for_uri("x-sonos-http:song%3A1.mp4?sid=204&sn=3") is None
    assert spotify_ref_for_uri("x-sonos-spotify:spotify%3Atrack%3A1?sid=12&sn=1") is None
    assert spotify_ref_for_uri("x-file-cifs://x") is None


async def test_disconnect_unlinks_so_status_is_not_connected(svc):
    p = SmapiProvider(svc, Accs())
    await p.disconnect()
    assert p.status() == "not_connected"
