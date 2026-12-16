import stat
import threading
import time

import pytest
from soco.exceptions import MusicServiceAuthException
from soco.music_services.data_structures import get_class

from roomencore.errors import InvalidRequest, NeedsLink, SpeakerError
from roomencore.music.smapi import SmapiService
from roomencore.music.tokens import TokenFile


class Svc:
    """Just enough of MusicService for SoCo to build items."""
    desc = "SA_RINCON2311_X_#Svc2311-0-Token"

    def sonos_uri_from_id(self, item_id):
        return f"x-sonos-spotify:{item_id}?sid=9&flags=8232&sn=1"


def track():
    return get_class("MediaMetadataTrack").from_music_service(Svc(), {
        "id": "spotify:track:1", "itemType": "track", "title": "Hello",
        "trackMetadata": {"artist": "Adele", "album": "25",
                          "albumArtURI": "http://art/1.jpg"}})


class StandIn:
    instances = []

    def __init__(self, name, token_store=None, device=None):
        self.store = token_store
        self.service_id = 9
        self.link_code = None
        self.calls = []
        self.fail = None
        StandIn.instances.append(self)

    def begin_authentication(self):
        self.link_code = "abc"
        return "https://link.example/abc"

    def complete_authentication(self):
        if not self.link_code:
            raise MusicServiceAuthException("link_code not provided or cached")
        self.store.save_token_pair(9, "hh", ("tok", "key"))

    def search(self, category, term="", index=0, count=100):
        self.calls.append((category, term, count))
        if self.fail:
            raise self.fail
        return [track()]

    metadata = None

    def get_metadata(self, item="root", index=0, count=100):
        self.calls.append(("meta", item))
        return StandIn.metadata or [track()]


@pytest.fixture
def make(tmp_path):
    StandIn.instances = []
    tokens = TokenFile(tmp_path / "tokens.json")

    def build(device=lambda: object()):
        return SmapiService("Spotify", device, tokens, factory=StandIn), tokens
    return build


async def test_search_maps_items_with_uri_and_didl(make):
    svc, tokens = make()
    tokens.save_token_pair(9, "hh", ("t", "k"))
    [item] = await svc.search("hello", ["track"], 5)
    assert (item.id, item.title, item.subtitle) == ("spotify:track:1", "Hello", "Adele - 25")
    assert item.art_url == "http://art/1.jpg" and item.kind == "track"
    assert item.uri.startswith("x-sonos-spotify:") and "<DIDL-Lite" in item.metadata
    assert StandIn.instances[0].calls == [("tracks", "hello", 5)]


async def test_search_without_token_needs_link_and_never_calls_soco(make):
    svc, _ = make()
    with pytest.raises(NeedsLink):
        await svc.search("x", ["track"], 5)
    assert StandIn.instances[0].calls == []


async def test_auth_fault_becomes_needs_link(make):
    svc, tokens = make()
    tokens.save_token_pair(9, "hh", ("t", "k"))
    await svc.search("x", ["track"], 1)
    StandIn.instances[0].fail = MusicServiceAuthException("TokenRefreshRequired")
    with pytest.raises(NeedsLink):
        await svc.search("x", ["track"], 1)


async def test_link_flow_saves_token_and_reports_linked(make, tmp_path):
    svc, _ = make()
    assert not svc.linked()
    assert await svc.begin_link() == "https://link.example/abc"
    await svc.complete_link()
    assert svc.linked()
    assert stat.S_IMODE((tmp_path / "tokens.json").stat().st_mode) == 0o600
    assert len(StandIn.instances) == 1


async def test_complete_without_begin_is_invalid(make):
    svc, _ = make()
    with pytest.raises(InvalidRequest):
        await svc.complete_link()


async def test_no_device_is_speaker_error(make):
    svc, _ = make(device=lambda: None)
    with pytest.raises(SpeakerError):
        await svc.begin_link()
    assert not svc.linked()


async def test_album_lists_tracks(make):
    svc, tokens = make()
    tokens.save_token_pair(9, "hh", ("t", "k"))
    head, tracks = await svc.album("spotify:album:1")
    assert head.kind == "album" and head.title == "25" and len(tracks) == 1


def album_track(**tm):
    return get_class("MediaMetadataTrack").from_music_service(Svc(), {
        "id": "spotify:track:9", "itemType": "track", "title": "Opener", "trackMetadata": tm})


async def test_album_header_from_track_metadata(make):
    svc, tokens = make()
    tokens.save_token_pair(9, "hh", ("t", "k"))
    StandIn.metadata = [album_track(artist="Brian - Eno", album="Ambient - 1")]
    head, _ = await svc.album("a")
    assert (head.title, head.subtitle) == ("Ambient - 1", "Brian - Eno")
    StandIn.metadata = [album_track(artist="Adele")]
    head, _ = await svc.album("a")
    assert (head.title, head.subtitle) == ("Opener", "Adele")
    StandIn.metadata = None


def test_service_creation_is_thread_safe(tmp_path):
    import threading
    import time

    class Slow(StandIn):
        def __init__(self, *a, **k):
            time.sleep(0.05)
            super().__init__(*a, **k)

    StandIn.instances = []
    svc = SmapiService("Spotify", lambda: object(), TokenFile(tmp_path / "t.json"), factory=Slow)
    got = []
    ts = [threading.Thread(target=lambda: got.append(svc._service())) for _ in range(2)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert got[0] is got[1] and len(StandIn.instances) == 1


def test_linked_false_when_construction_fails(tmp_path):
    from requests import ConnectionError as ReqError
    from soco.exceptions import MusicServiceException

    for exc in (MusicServiceException("x"), ReqError("down"), OSError("net")):
        def boom(*a, exc=exc, **k):
            raise exc
        svc = SmapiService("Spotify", lambda: object(), TokenFile(tmp_path / "t.json"),
                           factory=boom)
        assert svc.linked() is False


async def test_search_skips_failing_category_but_auth_still_raises(make):
    from soco.exceptions import MusicServiceException
    svc, tokens = make()
    tokens.save_token_pair(9, "hh", ("t", "k"))
    await svc.search("x", ["track"], 1)
    inst = StandIn.instances[0]
    real = inst.search

    def flaky(category, term="", index=0, count=100):
        if category == "albums":
            raise MusicServiceException("boom")
        return real(category, term, index, count)
    inst.search = flaky
    items = await svc.search("x", ["album", "track"], 1)
    assert [i.kind for i in items] == ["track"]

    def expired(*a, **k):
        raise MusicServiceException("fault", "Client.AuthTokenExpired")
    inst.search = expired
    with pytest.raises(NeedsLink):
        await svc.search("x", ["track"], 1)


def test_corrupt_token_file_warns_without_contents(tmp_path, caplog):
    p = tmp_path / "t.json"
    p.write_text("{secret-token-garbage")
    with caplog.at_level("WARNING"):
        assert TokenFile(p).has_service(9) is False
    assert caplog.records and "secret-token" not in caplog.text


async def test_auth_fault_drops_token_so_service_shows_unlinked(make):
    svc, tokens = make()
    tokens.save_token_pair(9, "hh", ("t", "k"))
    await svc.search("x", ["track"], 1)
    assert svc.linked()
    StandIn.instances[0].fail = MusicServiceAuthException("TokenRefreshRequired")
    with pytest.raises(NeedsLink):
        await svc.search("x", ["track"], 1)
    assert not svc.linked()


async def test_search_asks_for_each_kind_at_once(make):
    # One SOAP round trip per kind; one after another, "All" took longer than the per-service limit.
    svc, tokens = make()
    tokens.save_token_pair(9, "hh", ("t", "k"))
    await svc.search("warm", ["track"], 1)
    inst = StandIn.instances[0]
    both = threading.Barrier(3, timeout=2)

    def slow(category, term="", index=0, count=100):
        both.wait()  # only passes when all three kinds are in flight together
        time.sleep(0.01)
        return [track()]
    inst.search = slow
    items = await svc.search("x", ["track", "album", "playlist"], 1)
    assert len(items) == 3


async def test_playlists_use_the_container_id_sonos_accepts(make):
    # SoCo's generic 0fffffff prefix made the speaker answer UPnP 804 on enqueue.
    svc, tokens = make()
    tokens.save_token_pair(9, "hh", ("t", "k"))
    mix = get_class("MediaCollectionPlaylist").from_music_service(Svc(), {
        "id": "spotify:playlist:37i9", "itemType": "playlist", "title": "Rock & Roll",
        "albumArtURI": "http://art/p.jpg"})
    await svc.search("warm", ["track"], 1)
    StandIn.instances[0].search = lambda *a, **k: [mix]
    [item] = await svc.search("rock", ["playlist"], 1)
    assert item.id == "spotify:playlist:37i9" and item.kind == "playlist"
    assert item.uri == "x-rincon-cpcontainer:1006206cspotify%3aplaylist%3a37i9"
    assert 'id="1006206cspotify%3aplaylist%3a37i9"' in item.metadata
    assert "object.container.playlistContainer" in item.metadata
    assert "Rock &amp; Roll" in item.metadata
    assert ">SA_RINCON2311_X_#Svc2311-0-Token</desc>" in item.metadata


async def test_unlink_drops_token_so_service_shows_unlinked(make):
    svc, tokens = make()
    await svc.begin_link()
    await svc.complete_link()
    assert svc.linked()
    await svc.unlink()
    assert not svc.linked()


def container(cid, title):
    return get_class("MediaCollectionContainer").from_music_service(Svc(), {
        "id": cid, "itemType": "container", "title": title})


def playlist(pid, title):
    return get_class("MediaCollectionPlaylist").from_music_service(Svc(), {
        "id": pid, "itemType": "playlist", "title": title})


class Pager(StandIn):
    def get_metadata(self, item="root", index=0, count=100):
        self.calls.append(("meta", item, index, count))
        return StandIn.metadata or [track()]


async def test_browse_maps_known_kinds_and_reports_the_raw_count(make, tmp_path):
    StandIn.metadata = [container("lib:x", "Folder"), playlist("spotify:playlist:P1", "Mix"),
                        track()]
    try:
        tokens = TokenFile(tmp_path / "t2.json")
        tokens.save_token_pair(9, "hh", ("t", "k"))
        svc = SmapiService("Spotify", lambda: object(), tokens, factory=Pager)
        items, raw = await svc.browse("lib:pl", 50, 25)
    finally:
        StandIn.metadata = None
    assert raw == 3
    assert [(i.kind, i.id) for i in items] == [("playlist", "spotify:playlist:P1"),
                                               ("track", "spotify:track:1")]
    assert items[0].uri.startswith("x-rincon-cpcontainer:1006206c")
    assert StandIn.instances[-1].calls == [("meta", "lib:pl", 50, 25)]


async def test_containers_lists_folders_only(make):
    svc, tokens = make()
    tokens.save_token_pair(9, "hh", ("t", "k"))
    StandIn.metadata = [container("lib", "Your Library"), playlist("spotify:playlist:P1", "Mix"),
                        track()]
    try:
        assert await svc.containers("root") == [("lib", "Your Library")]
    finally:
        StandIn.metadata = None


async def test_browse_needs_a_link(make):
    svc, _ = make()
    with pytest.raises(NeedsLink):
        await svc.browse("root", 0, 10)


class Extended(StandIn):
    result = None

    def get_extended_metadata(self, item_id):
        self.calls.append(("extended", item_id))
        return Extended.result


async def test_track_info_reads_extended_metadata(tmp_path):
    StandIn.instances = []
    tokens = TokenFile(tmp_path / "t.json")
    tokens.save_token_pair(9, "hh", ("t", "k"))
    svc = SmapiService("Spotify", lambda: object(), tokens, factory=Extended)
    Extended.result = {"mediaMetadata": {"trackMetadata": {
        "artistId": "spotify:artist:AR", "artist": "Adele", "albumId": "spotify:album:AL",
        "album": "25", "albumArtURI": "http://art/1.jpg"}}}
    assert await svc.track_info("spotify:track:1") == {
        "artist_id": "spotify:artist:AR", "artist": "Adele", "album_id": "spotify:album:AL",
        "album": "25", "album_art_uri": "http://art/1.jpg"}
    assert StandIn.instances[0].calls == [("extended", "spotify:track:1")]
    Extended.result = None
    assert await svc.track_info("spotify:track:1") == dict.fromkeys(
        ("artist_id", "artist", "album_id", "album", "album_art_uri"))


async def test_track_info_needs_a_link(make):
    svc, _ = make()
    with pytest.raises(NeedsLink):
        await svc.track_info("spotify:track:1")


async def test_artist_search_does_not_make_artists_browse_items(make):
    svc, tokens = make()
    tokens.save_token_pair(9, "hh", ("t", "k"))
    artist = get_class("MediaCollectionArtist").from_music_service(Svc(), {
        "id": "spotify:artist:AR", "itemType": "artist", "title": "Adele",
        "albumArtURI": "http://art/a.jpg"})
    StandIn.metadata = [artist]
    try:
        assert await svc.browse("root", 0, 10) == ([], 1)
        assert await svc.containers("root") == [("spotify:artist:AR", "Adele")]
        StandIn.instances[0].search = lambda category, *a: [artist] if category == "artists" else []
        [found] = await svc.search("adele", ["artist"], 10)
    finally:
        StandIn.metadata = None
    assert (found.id, found.kind, found.art_url) == (
        "spotify:artist:AR", "artist", "http://art/a.jpg")


async def test_anonymous_service_calls_without_a_token(make):
    _, tokens = make()
    svc = SmapiService("Radio", lambda: object(), tokens, factory=StandIn, anonymous=True)
    assert svc.linked()
    assert await svc.call(lambda s: s.service_id) == 9
