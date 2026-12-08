"""Albums open from every screen: Spotify favourites and play history (never real services)."""
import time

import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.history.store import Play
from roomencore.model import MediaItem
from roomencore.music.model import Capability
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.providers.sonos_local import SonosLocalProvider
from roomencore.music.ref_registry import Registry

from .conftest import AUTH, TOKEN

ALBUM = "x-rincon-cpcontainer:1004206cspotify%3Aalbum%3AAbc?sid=9&flags=8300&sn=1"
PLIST = "x-rincon-cpcontainer:1006206cspotify%3Aplaylist%3AXyz?sid=9&flags=8300&sn=1"
OTHER = "x-rincon-cpcontainer:1004206calbum%3a1?sid=204&flags=8300&sn=3"
REF = "spotify:album:spotify:album:Abc"
CLS = "<upnp:class>object.container.album.musicAlbum</upnp:class>"


def _fav(id_, uri):
    return MediaItem(id=id_, title=id_, subtitle=None, art_url=None, kind="favorite",
                     service="Sonos", uri=uri, metadata=CLS)


def _play(ref, kind, provider):
    return Play(at=time.time() - 10, ref=ref, kind=kind, title="T", provider=provider,
                group_id="RINCON_A", speakers=("RINCON_A",), origin="roomencore")


@pytest.fixture
def spotify():
    return FakeProvider("spotify")


@pytest.fixture
def client(tmp_path, fake, music, spotify):
    r = Registry()

    async def resolve(ref):
        raise AssertionError(ref)

    r.add(spotify)
    r.add(SonosLocalProvider(fake, resolve, lambda: spotify.status() == "connected"))
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    app.state.accounts.set("spotify", {"user_token": "fake-user-token-123456"})
    fake.favorites = [_fav("FV:2/1", ALBUM), _fav("FV:2/2", PLIST), _fav("FV:2/3", OTHER)]
    with TestClient(app) as c:
        c.headers.update(AUTH)
        yield c


def _favourites(client):
    return client.get("/api/v1/library/favorites").json()["items"]


def _sonos_items(client):
    return client.get("/api/v1/music/sonos/library/favourites").json()["items"]


def test_spotify_album_favourites_name_their_album(client):
    assert [i.get("album_ref") for i in _favourites(client)] == [REF, None, None]
    items = _sonos_items(client)
    assert [i.get("album_ref") for i in items] == [REF, None, None]
    assert "album_ref" not in items[1]
    assert items[0]["ref"] == "sonos:album:fav:FV:2/1"  # playing still plays the favourite


def test_no_album_ref_when_spotify_cannot_list_albums(client, spotify):
    spotify.status = lambda: "needs_reconnect"
    assert all("album_ref" not in i for i in _favourites(client) + _sonos_items(client))


def test_recently_played_albums_open(client):
    history = client.app.state.history
    history.add(_play("spotify:album:a1", "album", "spotify"))
    history.add(_play("sonos:album:fav:FV:2/1", "album", "sonos"))
    history.add(_play("spotify:track:t1", "track", "spotify"))
    shelves = client.get("/api/v1/music/home").json()["shelves"]
    items = {i["ref"]: i for s in shelves if s["title"] == "Recently played" for i in s["items"]}
    assert items["spotify:album:a1"]["browsable"] is True
    assert items["spotify:track:t1"]["browsable"] is False
    fav = items["sonos:album:fav:FV:2/1"]
    assert (fav["browsable"], fav["album_ref"]) == (False, REF)


def test_recently_played_album_of_a_disconnected_service_stays_tap_to_play(client, spotify):
    client.app.state.history.add(_play("spotify:album:a1", "album", "spotify"))
    spotify.status = lambda: "needs_reconnect"
    shelves = client.get("/api/v1/music/home").json()["shelves"]
    assert shelves[0]["items"][0]["browsable"] is False


def test_recently_played_playlists_open_only_where_they_can_be_listed(client):
    history = client.app.state.history
    history.add(_play("sonos:playlist:SQ:1", "playlist", "sonos"))
    history.add(_play("sonos:playlist:fav:FV:2/2", "playlist", "sonos"))
    history.add(_play("spotify:playlist:p1", "playlist", "spotify"))

    def browsable():
        shelves = client.get("/api/v1/music/home").json()["shelves"]
        return {i["ref"]: i["browsable"] for s in shelves
                if s["title"] == "Recently played" for i in s["items"]}

    assert browsable() == {"sonos:playlist:SQ:1": True, "sonos:playlist:fav:FV:2/2": False,
                           "spotify:playlist:p1": True}
    spotify = client.app.state.registry.peek("spotify")
    spotify.capabilities = spotify.capabilities - {Capability.PLAYLIST_EDIT}  # Sonos link only
    assert browsable()["spotify:playlist:p1"] is False
