"""Spotify Discover shelves over SMAPI browse."""
import pytest

from roomencore.errors import NeedsLink, ProviderAuthExpired
from roomencore.model import MediaItem
from roomencore.music.providers.smapi_provider import SmapiProvider


def pl(id_, title=None):
    return MediaItem(id=id_, title=title or "T " + id_, subtitle="S", art_url="http://a/1.jpg",
                     kind="playlist", service="Spotify", uri="", metadata=None)


class Svc:
    def __init__(self):
        self.tree = {
            "root": [("featured_pls", "Popular playlists"), ("charts", "Charts"),
                     ("new_releases", "New releases"),
                     ("genres_and_moods", "Genres & Moods"),
                     ("yourmusic_root", "Your Music")],
            "genres_and_moods": [("spotify:category:disc", "Discover"),
                                 ("spotify:category:rock", "Rock")],
            "yourmusic_root": [("playlists", "Playlists"), ("albums", "Albums")],
        }
        self.pages = {
            "spotify:category:disc": [pl("spotify:playlist:37i9dQZEVXcDW", "Discover Weekly")],
            "spotify:category:rock": [pl("spotify:playlist:ROCK1")],
            "featured_pls": [pl("spotify:playlist:F1")],
            "charts": [pl("spotify:playlist:C1")],
            "new_releases": [pl("spotify:playlist:N1")],
            "playlists": [pl("spotify:playlist:37i9dQZF1E35"), pl("spotify:playlist:MINE"),
                          pl("spotify:user:bob:playlist:37i9dQZF1E36")],
        }
        self.fail = {}
        self.calls = []

    def linked(self):
        return True

    async def containers(self, cid):
        if cid in self.fail:
            raise self.fail[cid]
        return self.tree.get(cid, [])

    async def browse(self, cid, index, count):
        self.calls.append((cid, index, count))
        if cid in self.fail:
            raise self.fail[cid]
        items = self.pages.get(cid, [])
        return items[index:index + count], len(items[index:index + count])


class Accs:
    async def get(self, sid):
        return None


@pytest.fixture
def svc():
    return Svc()


async def test_shelves_in_order_with_titles(svc):
    shelves = await SmapiProvider(svc, Accs()).discover()
    assert [s.title for s in shelves] == [
        "Made for you", "Your mixes", "Popular playlists", "Charts", "New releases",
        "Genres and moods"]
    assert {s.section for s in shelves} == {"discover"}
    assert shelves[0].items[0].title == "Discover Weekly"
    assert all(s.provider == "spotify" for s in shelves)
    assert ("featured_pls", 0, 20) in svc.calls


async def test_your_mixes_keeps_only_spotify_made(svc):
    mixes = (await SmapiProvider(svc, Accs()).discover())[1]
    assert [i.ref.split(":", 2)[2] for i in mixes.items] == [
        "spotify:playlist:37i9dQZF1E35", "spotify:playlist:37i9dQZF1E36"]


async def test_genres_are_shelf_items(svc):
    genres = (await SmapiProvider(svc, Accs()).discover())[-1]
    assert [(i.kind, i.title, i.ref, i.browsable, i.playable) for i in genres.items] == [
        ("shelf", "Rock", "spotify:shelf:spotify:category:rock", True, False)]


async def test_failing_or_missing_containers_are_skipped(svc):
    svc.fail["charts"] = RuntimeError("boom")
    del svc.tree["yourmusic_root"]
    titles = [s.title for s in await SmapiProvider(svc, Accs()).discover()]
    assert titles == ["Made for you", "Popular playlists", "New releases", "Genres and moods"]


async def test_empty_shelves_omitted(svc):
    svc.pages["new_releases"] = []
    titles = [s.title for s in await SmapiProvider(svc, Accs()).discover()]
    assert "New releases" not in titles


async def test_needs_link_propagates_as_auth_expired(svc):
    svc.fail["featured_pls"] = NeedsLink("x")
    p = SmapiProvider(svc, Accs())
    with pytest.raises(ProviderAuthExpired):
        await p.discover()
    assert p.status() == "needs_reconnect"


async def test_children_of_a_category_are_its_playlists(svc):
    page = await SmapiProvider(svc, Accs()).children("spotify:shelf:spotify:category:rock")
    assert [i.ref for i in page.items] == ["spotify:playlist:spotify:playlist:ROCK1"]
    assert page.next is None
    assert ("spotify:category:rock", 0, 50) in svc.calls


async def test_home_suggests_the_personal_shelves(svc):
    shelves = await SmapiProvider(svc, Accs()).home()
    assert [(s.title, s.section) for s in shelves] == [
        ("Made for you", "suggestions"), ("Your mixes", "suggestions")]
