import stat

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

    def get_metadata(self, item="root", index=0, count=100):
        self.calls.append(("meta", item))
        return [track()]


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
