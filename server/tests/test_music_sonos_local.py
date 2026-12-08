"""Sonos favourites and Sonos playlists as a music provider (spec §7.4, §7.8)."""
import pytest

from roomencore.errors import NotFound, PlaylistChanged
from roomencore.model import MediaItem
from roomencore.music.model import Capability, PlayTarget
from roomencore.music.playlist_edits import PlaylistEditor
from roomencore.music.providers.sonos_local import SonosLocalProvider
from roomencore.music.ref_registry import Registry
from roomencore.sonos.fake import FakeBackend
from roomencore.state import StateStore

RADIO = "x-sonosapi-stream:s1234?sid=254&flags=8224&sn=0"
ALBUM_CLS = "object.container.album.musicAlbum"
PLIST = "x-rincon-cpcontainer:1006206cplaylist%3a1?sid=204&flags=8300&sn=3"
PLIST_CLS = "object.container.playlistContainer"
ALBUM = "x-rincon-cpcontainer:1004206calbum%3a1?sid=204&flags=8300&sn=3"


def _media(id_, uri, kind="favorite", title=None, cls=None):
    meta = f"<didl:{id_}><upnp:class>{cls}</upnp:class>" if cls else f"<didl:{id_}>"
    return MediaItem(id=id_, title=title or id_, subtitle=None, art_url=None, kind=kind,
                     service="Sonos", uri=uri, metadata=meta)


@pytest.fixture
def backend():
    b = FakeBackend([("RINCON_A", "Kitchen")])
    b.favorites = [_media("FV:2/1", ALBUM, title="Album fav", cls=ALBUM_CLS),
                   _media("FV:2/2", RADIO, kind="station", title="Radio fav"),
                   _media("FV:2/3", PLIST, title="List fav", cls=PLIST_CLS),
                   _media("FV:2/4", "x-sonos-http:t.mp3", title="Song fav",
                          cls="object.item.audioItem.musicTrack")]
    b.playlists = {"SQ:1": ("Mix", [_media(f"t{i}", f"x-file:t{i}", kind="track")
                                    for i in range(4)])}
    return b


@pytest.fixture
def prov(backend):
    async def resolve(ref):
        return PlayTarget(uri=f"x-other:{ref}", metadata=f"<didl:{ref}>")
    return SonosLocalProvider(backend, resolve=resolve)


def test_identity(prov):
    assert prov.id == "sonos" and prov.name == "Sonos"
    assert prov.capabilities == {Capability.LIBRARY, Capability.PLAYLIST_EDIT}
    assert prov.library_kinds == ["favourites", "playlists"]


async def test_library_favourites(prov):
    items = (await prov.library("favourites")).items
    assert [(i.ref, i.kind, i.title) for i in items] == [
        ("sonos:album:fav:FV:2/1", "album", "Album fav"),
        ("sonos:station:fav:FV:2/2", "station", "Radio fav"),
        ("sonos:playlist:fav:FV:2/3", "playlist", "List fav"),
        ("sonos:track:fav:FV:2/4", "track", "Song fav")]
    assert all(i.playable and not i.browsable for i in items)


async def test_favourite_ref(prov):
    items = (await prov.library("favourites")).items
    assert await prov.favourite_ref("FV:2/1") == items[0].ref
    assert await prov.favourite_ref("FV:9/9") is None


async def test_favourite_ref_none_when_lookup_fails(prov, backend):
    async def boom():
        raise RuntimeError("down")
    backend.get_favorites = boom
    assert await prov.favourite_ref("FV:2/1") is None


async def test_library_playlists(prov):
    [pl] = (await prov.library("playlists")).items
    assert (pl.ref, pl.kind, pl.title, pl.editable, pl.browsable) == \
        ("sonos:playlist:SQ:1", "playlist", "Mix", True, True)
    assert (await prov.item("sonos:playlist:SQ:1")).editable


async def test_favourite_target_is_stored_uri_and_metadata(prov):
    t = await prov.sonos_target("sonos:album:fav:FV:2/1")
    assert t == PlayTarget(uri=ALBUM, metadata=f"<didl:FV:2/1><upnp:class>{ALBUM_CLS}</upnp:class>",
                           how="enqueue")


async def test_playlist_favourite_is_a_favourite_not_a_sonos_playlist(prov):
    assert (await prov.item("sonos:playlist:fav:FV:2/3")).title == "List fav"
    assert (await prov.sonos_target("sonos:playlist:fav:FV:2/3")).uri == PLIST


async def test_old_track_refs_to_container_favourites_still_play(prov):
    assert (await prov.sonos_target("sonos:track:fav:FV:2/1")).uri == ALBUM


async def test_radio_favourite_is_set_uri(prov):
    t = await prov.sonos_target("sonos:station:fav:FV:2/2")
    assert t.uri == RADIO and t.how == "set_uri"


async def test_unknown_favourite_is_not_found(prov):
    with pytest.raises(NotFound):
        await prov.sonos_target("sonos:track:fav:FV:2/9")


async def test_children_carry_position_and_update_id(prov, backend):
    uid = await backend.get_playlist_update_id("SQ:1")
    page = await prov.children("sonos:playlist:SQ:1")
    assert [i.entry_id for i in page.items] == [f"{n}@{uid}" for n in range(4)]


async def test_reorder_sends_positions_and_update_id(prov, backend):
    uid = await backend.get_playlist_update_id("SQ:1")
    await prov.reorder_playlist("sonos:playlist:SQ:1",
                                [f"3@{uid}", f"0@{uid}", f"1@{uid}", f"2@{uid}"])
    assert backend.playlist_calls[-1] == ("reorder", "SQ:1", [3], [0], uid)
    assert [m.id for m in backend.playlists["SQ:1"][1]] == ["t3", "t0", "t1", "t2"]


async def test_remove_sends_positions(prov, backend):
    uid = await backend.get_playlist_update_id("SQ:1")
    await prov.remove_from_playlist("sonos:playlist:SQ:1", [f"1@{uid}", f"3@{uid}"])
    assert [m.id for m in backend.playlists["SQ:1"][1]] == ["t0", "t2"]


async def test_remove_with_stale_update_id_is_refused(prov, backend):
    uid = await backend.get_playlist_update_id("SQ:1")
    await backend.add_to_playlist("SQ:1", "x-file:t9", None)  # edited elsewhere
    with pytest.raises(PlaylistChanged):
        await prov.remove_from_playlist("sonos:playlist:SQ:1", [f"0@{uid}"])
    assert len(backend.playlists["SQ:1"][1]) == 5


async def test_editor_refuses_entries_from_an_older_list(prov, backend):
    r = Registry()
    r.add(prov)
    editor = PlaylistEditor(r, StateStore())
    old = await editor.entries("sonos:playlist:SQ:1")
    await backend.add_to_playlist("SQ:1", "x-file:t9", None)
    editor._trusted.clear()
    with pytest.raises(PlaylistChanged):
        await editor.remove("sonos:playlist:SQ:1", [old[0]])


async def test_add_resolves_refs_from_other_providers(prov, backend):
    await prov.add_to_playlist("sonos:playlist:SQ:1", ["apple:track:1"])
    assert backend.playlists["SQ:1"][1][-1].uri == "x-other:apple:track:1"


async def test_create_rename_delete(prov, backend):
    item = await prov.create_playlist("New")
    assert item.ref == "sonos:playlist:SQ:2" and item.editable
    await prov.rename_playlist(item.ref, "Renamed")
    assert backend.playlists["SQ:2"][0] == "Renamed"
    await prov.delete_playlist(item.ref)
    assert "SQ:2" not in backend.playlists


SPOTIFY = "x-sonos-spotify:spotify%3atrack%3aX?sid=9&flags=8232&sn=2"
SPOTIFY_ALBUM = "x-rincon-cpcontainer:1004206cspotify%3aalbum%3aY?sid=9&flags=8300&sn=2"
APPLE = "x-sonos-http:song%3a1.mp4?sid=204&flags=8224&sn=3"


async def test_spotify_songs_carry_track_ref(prov, backend):
    backend.favorites = [_media("FV:2/1", SPOTIFY), _media("FV:2/2", APPLE),
                         _media("FV:2/3", SPOTIFY_ALBUM, cls=ALBUM_CLS)]
    backend.playlists = {"SQ:1": ("Mix", [_media("a", SPOTIFY, kind="track"),
                                          _media("b", APPLE, kind="track")])}
    spotify, apple, album = [i.to_json() for i in (await prov.library("favourites")).items]
    assert spotify["track_ref"] == "spotify:track:spotify:track:X"
    assert "track_ref" not in apple and "track_ref" not in album
    first, second = [i.to_json() for i in (await prov.children("sonos:playlist:SQ:1")).items]
    assert first["track_ref"] == "spotify:track:spotify:track:X"
    assert "track_ref" not in second


async def test_recents_default_empty(backend):
    assert await backend.get_recents() == []
