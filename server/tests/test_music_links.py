"""GET /music/items/{ref}/links and /music/artists/{ref} (View album, View artist)."""
import pytest

from roomencore.errors import NeedsLink, ProviderAuthExpired
from roomencore.model import MediaItem
from roomencore.music.model import Item
from roomencore.music.providers.base import ProviderBase
from roomencore.music.providers.fake import FakeProvider

from .test_music_wiring import StubSmapi, make

TRACK = "spotify:track:spotify:track:1"
ARTIST = "spotify:artist:spotify:artist:AR"
ALBUM = "spotify:album:spotify:album:AL"


def media(id_, kind="track", title="Song", subtitle="Adele", art=None):
    return MediaItem(id=id_, title=title, subtitle=subtitle, art_url=art, kind=kind,
                     service="Spotify", uri="", metadata=None)


class Svc(StubSmapi):
    def __init__(self):
        super().__init__(True)
        self.fail = None
        self.art = "http://a/adele.jpg"
        self.top = [media("spotify:track:1")]
        self.releases = [media("spotify:album:AL", "album", "25")]

    async def track_info(self, item_id):
        if self.fail:
            raise self.fail
        return {"artist_id": "spotify:artist:AR", "artist": "Adele",
                "album_id": "spotify:album:AL", "album": "25", "album_art_uri": None}

    async def browse(self, cid, index, count):
        if self.fail:
            raise self.fail
        found = self.top if cid.startswith("spotify:artistTopTracks:") else self.releases
        return found, len(found)

    async def search(self, q, kinds, limit):
        return [media("spotify:artist:AR", "artist", "Adele", None, self.art)]


def release(id_, title):
    return Item(ref=f"spotify:album:spotify:album:{id_}", kind="album", title=title,
                browsable=True, provider="spotify")


@pytest.fixture
def svc():
    return Svc()


@pytest.fixture
def server(tmp_path, fake, music, svc):
    c, app = make(tmp_path, fake, music, smapi=svc)
    with c:
        yield c, app


def sign_in_web(app, singles=(), albums=(), fail=None, art=None):
    """Connect the developer app, with its two lookups replaced (no network)."""
    app.state.accounts.set("spotify_web", {"refresh_token": "r", "client_id": "x"})
    web = app.state.registry.peek("spotify").web
    asked = []

    async def releases(ref):
        if fail:
            raise fail
        return list(singles), list(albums)

    async def item(ref):
        asked.append(ref)
        if fail:
            raise fail
        return Item(ref=ref, kind="artist", title="Adele", art_url=art, provider="spotify")

    web.releases, web.item = releases, item
    return asked


def sections(body):
    return [(s["title"], [i["title"] for i in s["items"]]) for s in body["sections"]]


def test_links_shape(server):
    c, _ = server
    r = c.get(f"/api/v1/music/items/{TRACK}/links")
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"album", "artist"}
    assert (body["album"]["ref"], body["album"]["title"]) == (ALBUM, "25")
    assert (body["artist"]["ref"], body["artist"]["title"]) == (ARTIST, "Adele")


def test_a_missing_link_is_null(server, svc):
    c, _ = server

    async def nothing(item_id):
        return dict.fromkeys(["artist_id", "artist", "album_id", "album", "album_art_uri"])

    svc.track_info = nothing
    assert c.get(f"/api/v1/music/items/{TRACK}/links").json() == {"album": None, "artist": None}


def test_artist_shape_without_the_developer_app(server):
    c, _ = server
    r = c.get(f"/api/v1/music/artists/{ARTIST}")
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"artist", "top", "sections"}
    assert (body["artist"]["ref"], body["artist"]["title"], body["artist"]["art_url"]) == (
        ARTIST, "Adele", "http://a/adele.jpg")
    assert [i["ref"] for i in body["top"]] == [TRACK]
    assert sections(body) == [("Albums and singles", ["25"])]


def test_singles_and_albums_with_the_developer_app(server):
    c, app = server
    asked = sign_in_web(app, [release("S", "Hello")], [release("A", "21")])
    body = c.get(f"/api/v1/music/artists/{ARTIST}").json()
    assert sections(body) == [("Singles", ["Hello"]), ("Albums", ["21"])]
    assert asked == []  # the Sonos link already had a picture


def test_an_empty_section_is_left_out(server):
    c, app = server
    sign_in_web(app, singles=[release("S", "Hello")])
    assert sections(c.get(f"/api/v1/music/artists/{ARTIST}").json()) == [("Singles", ["Hello"])]


@pytest.mark.parametrize("fail", [RuntimeError("down"), ProviderAuthExpired("gone")])
def test_failing_developer_app_falls_back_to_one_section(server, svc, fail):
    c, app = server
    svc.art = None
    sign_in_web(app, fail=fail)
    body = c.get(f"/api/v1/music/artists/{ARTIST}").json()
    assert sections(body) == [("Albums and singles", ["25"])]
    assert body["artist"]["art_url"] is None


def test_developer_app_with_no_releases_falls_back(server):
    c, app = server
    sign_in_web(app)
    body = c.get(f"/api/v1/music/artists/{ARTIST}").json()
    assert sections(body) == [("Albums and singles", ["25"])]


def test_no_releases_and_no_top_songs(server, svc):
    c, _ = server
    svc.top, svc.releases = [], []
    body = c.get(f"/api/v1/music/artists/{ARTIST}").json()
    assert (body["top"], body["sections"]) == ([], [])


def test_picture_from_the_developer_app_when_the_link_has_none(server, svc):
    c, app = server
    svc.art = None
    asked = sign_in_web(app, art="http://web/adele.jpg")
    body = c.get(f"/api/v1/music/artists/{ARTIST}").json()
    assert body["artist"]["art_url"] == "http://web/adele.jpg"
    assert asked == [ARTIST]


@pytest.mark.parametrize("path", [f"/api/v1/music/items/{TRACK}/links",
                                  f"/api/v1/music/artists/{ARTIST}"])
def test_expired_sonos_link(server, svc, path):
    c, _ = server
    svc.fail = NeedsLink("Spotify")
    r = c.get(path)
    assert (r.status_code, r.json()["error"]) == (409, "provider_auth_expired")


@pytest.mark.parametrize("path", ["/api/v1/music/items/apple:track:1/links",
                                  "/api/v1/music/artists/apple:artist:1"])
def test_apple_is_not_supported(server, path):
    c, app = server

    class Apple(ProviderBase):
        id, name = "apple", "Apple Music"

    app.state.registry.set_slot("apple", Apple())
    r = c.get(path)
    assert (r.status_code, r.json()["error"]) == (400, "not_supported")


def test_the_fake_provider_has_links_and_an_artist_page(server):
    c, app = server
    app.state.registry.add(FakeProvider())
    links = c.get("/api/v1/music/items/fake:track:t1/links").json()
    assert (links["album"]["ref"], links["artist"]["ref"]) == ("fake:album:a1", "fake:artist:ar1")
    body = c.get("/api/v1/music/artists/fake:artist:ar1").json()
    assert body["artist"]["title"] == "Fake Artist" and body["top"]
    assert sections(body) == [("Albums and singles", ["Album 1"])]
    assert c.get("/api/v1/music/items/fake:artist:ar1").json()["kind"] == "artist"
    assert c.get("/api/v1/music/artists/fake:artist:nope").status_code == 404
    assert c.get("/api/v1/music/items/fake:track:nope/links").status_code == 404


# --- Apple Music, signed out ---
def apple_item(kind, id_, title):
    return Item(ref=f"apple:{kind}:{id_}", kind=kind, title=title, provider="apple")


@pytest.fixture
def apple(server):
    c, app = server
    provider = app.state.registry.peek("apple")

    async def sections_(ref):  # no network: the parsing is tested with the provider
        return (apple_item("artist", "30", "Joni"), [apple_item("track", "10", "River")],
                [("Singles", []), ("Albums", [apple_item("album", "20", "Blue")])])

    provider.artist_sections = sections_
    return c


def test_apple_artist_page_signed_out(apple):
    r = apple.get("/api/v1/music/artists/apple:artist:30")
    assert r.status_code == 200
    body = r.json()
    assert (body["artist"]["title"], body["artist"]["art_url"]) == ("Joni", None)
    assert [i["ref"] for i in body["top"]] == ["apple:track:10"]
    assert sections(body) == [("Albums", ["Blue"])]


def test_apple_offers_only_links_signed_out(apple):
    listed = {p["id"]: p for p in apple.get("/api/v1/music/providers").json()}
    assert (listed["apple"]["status"], listed["apple"]["capabilities"]) == (
        "not_connected", ["links"])


@pytest.mark.parametrize("method,url", [
    ("put", "/api/v1/music/library/apple:album:20"),
    ("get", "/api/v1/music/apple/library/albums"),
    ("get", "/api/v1/music/apple/home"),
    ("get", "/api/v1/search/more?provider=apple&kind=track&q=x"),
])
def test_everything_else_stays_not_connected(apple, method, url):
    r = apple.request(method, url)
    assert (r.status_code, r.json()["error"]) == (409, "provider_not_connected")


def test_apple_sections_stay_in_the_home_layout_signed_out(apple):
    layout = {"sections": [{"kind": "recent", "provider": "apple"},
                           {"kind": "playlists", "provider": "apple"}]}
    assert apple.put("/api/v1/settings/home", json=layout).status_code == 200
