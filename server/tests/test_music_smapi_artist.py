"""Albums and artists through the Sonos-linked Spotify (SMAPI)."""
import pytest

from roomencore.errors import NeedsLink, NotSupported, ProviderAuthExpired, SpeakerError
from roomencore.model import MediaItem
from roomencore.music.providers.smapi_provider import SmapiProvider

TRACK = "spotify:track:spotify:track:1"
ARTIST = "spotify:artist:spotify:artist:AR"
ALBUM = "spotify:album:spotify:album:AL"


def media(id_, kind="track", title="Song", subtitle="Adele - 25", art=None):
    return MediaItem(id=id_, title=title, subtitle=subtitle, art_url=art, kind=kind,
                     service="Spotify", uri="", metadata=None)


def albums(start, n):
    return [media(f"spotify:album:A{i}", "album", f"R{i}", "Adele")
            for i in range(start, start + n)]


class Svc:
    def __init__(self):
        self.fail = None
        self.info = {"artist_id": "spotify:artist:AR", "artist": "Adele",
                     "album_id": "spotify:album:AL", "album": "25",
                     "album_art_uri": "http://a/25.jpg"}
        self.top = [media("spotify:track:1")]
        self.pages = {0: (albums(0, 1), 1)}
        self.found = [media("spotify:artist:AR", "artist", "Adele", None, "http://a/adele.jpg")]
        self.calls = []

    def linked(self):
        return True

    async def track_info(self, item_id):
        self.calls.append(("info", item_id))
        if self.fail:
            raise self.fail
        return self.info

    async def browse(self, item_id, index, count):
        self.calls.append(("browse", item_id, index, count))
        if self.fail:
            raise self.fail
        if item_id.startswith("spotify:artistTopTracks:"):
            return self.top, len(self.top)
        return self.pages.get(index, ([], 0))

    async def search(self, q, kinds, limit):
        self.calls.append(("search", q, kinds, limit))
        return self.found

    async def album(self, album_id):
        if self.fail:
            raise self.fail
        return media(album_id, "album", "25", "Adele", "http://a/25.jpg"), self.top


@pytest.fixture
def svc():
    return Svc()


def provider(svc):
    return SmapiProvider(svc, None)


async def test_links_from_track(svc):
    links = await provider(svc).links(TRACK)
    album, artist = links["album"], links["artist"]
    assert (album.ref, album.title, album.subtitle, album.art_url) == (
        ALBUM, "25", "Adele", "http://a/25.jpg")
    assert album.browsable and album.playable
    assert (artist.ref, artist.title) == (ARTIST, "Adele")
    assert artist.browsable and not artist.playable
    assert svc.calls == [("info", "spotify:track:1")]


async def test_links_without_ids_are_none(svc):
    svc.info = dict.fromkeys(svc.info)
    assert await provider(svc).links(TRACK) == {"album": None, "artist": None}


async def test_links_rejects_album_ref(svc):
    with pytest.raises(NotSupported):
        await provider(svc).links(ALBUM)
    assert svc.calls == []


async def test_artist_top_and_releases_paged(svc):
    svc.pages = {0: (albums(0, 50), 50), 50: (albums(50, 50), 50), 100: (albums(100, 10), 10)}
    head, top, releases = await provider(svc).artist(ARTIST)
    assert (head.ref, head.kind, head.title) == (ARTIST, "artist", "Adele")
    assert head.art_url == "http://a/adele.jpg"
    assert head.browsable and not head.playable
    assert [i.ref for i in top] == [TRACK]
    assert [i.title for i in releases] == [f"R{i}" for i in range(110)]
    assert all(i.browsable for i in releases)
    assert svc.calls == [
        ("browse", "spotify:artistTopTracks:AR", 0, 10),
        ("browse", "spotify:artist:AR", 0, 50),
        ("browse", "spotify:artist:AR", 50, 50),
        ("browse", "spotify:artist:AR", 100, 50),
        ("search", "Adele", ["artist"], 10)]


async def test_artist_release_cap(svc):
    svc.pages = {i: (albums(i, 50), 50) for i in range(0, 1000, 50)}
    _, _, releases = await provider(svc).artist(ARTIST)
    assert len(releases) == 200
    assert max(c[2] for c in svc.calls if c[1] == "spotify:artist:AR") == 150


async def test_artist_pages_without_albums_end(svc):
    svc.pages = {i: ([], 50) for i in range(0, 100_000, 50)}
    _, _, releases = await provider(svc).artist(ARTIST)
    assert releases == [] and len(svc.calls) < 30


async def test_artist_image_only_from_matching_id(svc):
    svc.found = [media("spotify:artist:OTHER", "artist", "Adele", None, "http://a/other.jpg")]
    head, _, _ = await provider(svc).artist(ARTIST)
    assert head.art_url is None


async def test_artist_name_from_top_song_without_releases(svc):
    svc.pages = {}
    head, _, releases = await provider(svc).artist(ARTIST)
    assert head.title == "Adele" and releases == []


async def test_artist_name_is_the_most_common_release_subtitle(svc):
    guest = media("spotify:album:G", "album", "Duet", "Someone Else")
    svc.pages = {0: ([guest, *albums(0, 2)], 3)}
    head, _, _ = await provider(svc).artist(ARTIST)
    assert head.title == "Adele"


@pytest.mark.parametrize("error", [RuntimeError("boom"), SpeakerError("gone")])
async def test_failing_picture_search_gives_no_image(svc, error):
    async def search(q, kinds, limit):
        raise error
    svc.search = search
    head, top, releases = await provider(svc).artist(ARTIST)
    assert head.art_url is None and top and releases


async def test_expired_link_in_the_picture_search_still_surfaces(svc):
    async def search(q, kinds, limit):
        raise NeedsLink("Spotify")
    svc.search = search
    with pytest.raises(ProviderAuthExpired):
        await provider(svc).artist(ARTIST)


async def test_artist_empty(svc):
    svc.top, svc.pages = [], {}
    head, top, releases = await provider(svc).artist(ARTIST)
    assert (head.ref, head.title, head.art_url) == (ARTIST, "", None)
    assert top == [] and releases == []
    assert not [c for c in svc.calls if c[0] == "search"]


async def test_artist_rejects_other_kinds(svc):
    with pytest.raises(NotSupported):
        await provider(svc).artist(ALBUM)


async def test_item_album_and_artist(svc):
    p = provider(svc)
    album = await p.item(ALBUM)
    assert (album.ref, album.kind, album.title, album.subtitle, album.art_url) == (
        ALBUM, "album", "25", "Adele", "http://a/25.jpg")
    assert album.browsable
    assert (await p.item(ARTIST)).art_url == "http://a/adele.jpg"
    with pytest.raises(NotSupported):
        await p.item(TRACK)


async def test_album_children_pages(svc):
    svc.pages = {0: ([media("spotify:track:1")], 50), 50: ([media("spotify:track:2")], 1)}
    p = provider(svc)
    first = await p.children(ALBUM)
    assert [i.ref for i in first.items] == [TRACK] and first.next == "50"
    second = await p.children(ALBUM, first.next)
    assert [i.ref for i in second.items] == ["spotify:track:spotify:track:2"]
    assert second.next is None
    assert svc.calls[0] == ("browse", "spotify:album:AL", 0, 50)


@pytest.mark.parametrize(("method", "ref"), [
    ("links", TRACK), ("artist", ARTIST), ("item", ALBUM)])
async def test_needs_link_becomes_auth_expired(svc, method, ref):
    svc.fail = NeedsLink("relink")
    p = provider(svc)
    with pytest.raises(ProviderAuthExpired):
        await getattr(p, method)(ref)
    assert p.status() == "needs_reconnect"
