from types import SimpleNamespace

import pytest
from soco.data_structures import DidlPlaylistContainer, DidlResource
from soco.exceptions import DIDLMetadataError

from roomencore.errors import InvalidRequest, NotFound, PlaylistChanged
from roomencore.sonos import library

TRACK_DIDL = ('<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" '
              'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
              'xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
              '<item id="S://x/1" parentID="SQ:3" restricted="true"><dc:title>Song</dc:title>'
              '<dc:creator>Band</dc:creator>'
              '<upnp:class>object.item.audioItem.musicTrack</upnp:class>'
              '<upnp:albumArtURI>/getaa?u=x</upnp:albumArtURI>'
              '<res protocolInfo="sonos.com-http:*:audio/mp4:*">x-sonos-http:t</res>'
              '</item></DIDL-Lite>')


class Fav:
    """Stand-in for soco's DidlFavorite: `reference` parses resMD and may raise."""

    def __init__(self, title, uri, art=None, description=None):
        self.item_id, self.title, self.description = f"FV:2/{title}", title, description
        self.album_art_uri, self.resource_meta_data = art, f"<didl:{title}>"
        self._uri = uri

    @property
    def reference(self):
        if self._uri is None:
            raise DIDLMetadataError("no resMD")
        return SimpleNamespace(get_uri=lambda: self._uri)


class Result(list):
    total_matches = 5


def pl(n, title):
    res = [DidlResource(uri=f"file:///jffs/settings/savedqueues.rsq#{n}",
                        protocol_info="x-rincon-playlist:*:*:*")]
    return DidlPlaylistContainer(resources=res, title=title, parent_id="SQ:", item_id=f"SQ:{n}")


class Spk:
    ip_address = "10.0.0.9"
    uid = "RINCON_X"

    def __init__(self, favs=(), playlists=()):
        self.calls = []
        self._favs, self._playlists = list(favs), list(playlists)
        self.music_library = SimpleNamespace(
            get_sonos_favorites=lambda **kw: self._favs,
            browse_by_idstring=self._browse_by_idstring,
            _music_lib_search=self._search)
        self.avTransport = SimpleNamespace(
            AddURIToSavedQueue=lambda args: self.calls.append(("add", dict(args))))
        self.contentDirectory = SimpleNamespace(
            UpdateObject=lambda args: self.calls.append(("update", dict(args))))

    def reorder_sonos_playlist(self, playlist, tracks, new_pos, update_id):
        self.calls.append(("reorder", playlist.item_id, tracks, new_pos, update_id))

    def remove_sonos_playlist(self, playlist):
        self.calls.append(("delete", playlist.item_id))

    def get_sonos_playlists(self, **kw):
        return self._playlists

    def create_sonos_playlist(self, title):
        self.calls.append(("create", title))
        return SimpleNamespace(item_id="SQ:9")

    def _browse_by_idstring(self, search_type, idstring, start=0, max_items=100):
        from soco.data_structures_entry import from_didl_string
        self.calls.append(("browse", search_type, idstring, start, max_items))
        return Result(from_didl_string(TRACK_DIDL))

    def _search(self, search, start, max_items):
        self.calls.append(("search", search, start, max_items))
        return {"UpdateID": "7", "Result": "", "TotalMatches": "0", "NumberReturned": "0"}, {}


def test_favourites_mark_stations_not_queueable():
    spk = Spk(favs=[Fav("NRK P1", "x-sonosapi-stream:s1?sid=254", art="/getaa?s=1",
                        description="TuneIn"),
                    Fav("Mix", "x-rincon-cpcontainer:1006206cplaylist", art="https://a/b.jpg")])
    items = library.favorites(spk)
    station, mix = items
    assert station.kind == "station" and station.queueable is False
    assert station.uri == "x-sonosapi-stream:s1?sid=254"
    assert station.metadata == "<didl:NRK P1>"
    assert station.art_url == "http://10.0.0.9:1400/getaa?s=1"
    assert station.subtitle == "TuneIn"
    assert mix.kind == "favorite" and mix.queueable is True
    assert mix.art_url == "https://a/b.jpg"


def test_one_malformed_favourite_never_fails_the_list():
    from xml.etree.ElementTree import ParseError

    class Malformed(Fav):
        @property
        def reference(self):
            raise ParseError("not well-formed")

    class NoArt(Fav):
        @property
        def album_art_uri(self):
            raise ValueError("odd item")

        @album_art_uri.setter
        def album_art_uri(self, _v):
            pass

    spk = Spk(favs=[Malformed("Bad", "x"), NoArt("Odd", "x-sonos-http:o"),
                    Fav("Ok", "x-sonos-http:t")])
    assert [f.title for f in library.favorites(spk)] == ["Ok"]


def test_favourites_skip_entries_without_metadata():
    spk = Spk(favs=[Fav("Broken", None), Fav("Ok", "x-sonos-http:t")])
    assert [f.title for f in library.favorites(spk)] == ["Ok"]


def test_playlists_list_sonos_playlists():
    items = library.playlists(Spk(playlists=[pl(3, "Road trip")]))
    assert items[0].id == "SQ:3" and items[0].title == "Road trip"
    assert items[0].kind == "playlist" and items[0].uri.endswith("#3")
    assert 'id="SQ:3"' in items[0].metadata


def test_playlist_items_browse_the_playlist_with_paging():
    spk = Spk(playlists=[pl(3, "Road trip")])
    items, total = library.playlist_items(spk, "SQ:3", 2, 10)
    assert total == 5
    assert ("browse", "sonos_playlists", "SQ:3", 2, 10) in spk.calls
    assert items[0].title == "Song" and items[0].subtitle == "Band"
    assert items[0].uri == "x-sonos-http:t" and "Song" in items[0].metadata
    assert items[0].art_url == "http://10.0.0.9:1400/getaa?u=x"


def test_unknown_playlist_is_not_found():
    spk = Spk(playlists=[pl(3, "Road trip")])
    with pytest.raises(NotFound):
        library.playlist_items(spk, "SQ:4", 0, 10)
    with pytest.raises(NotFound):
        library.add_to_playlist(spk, "SQ:4", "x-sonos-http:t", None)
    assert not [c for c in spk.calls if c[0] == "add"]


def test_create_playlist_returns_its_id():
    spk = Spk()
    assert library.create_playlist(spk, "New") == "SQ:9"
    assert spk.calls == [("create", "New")]


def test_add_uri_to_playlist_uses_update_id_and_appends():
    spk = Spk(playlists=[pl(3, "Road trip")])
    library.add_to_playlist(spk, "SQ:3", "x-sonos-http:t", "<didl/>")
    assert ("search", "SQ:3", 0, 1) in spk.calls
    assert spk.calls[-1] == ("add", {"InstanceID": 0, "UpdateID": 7, "ObjectID": "SQ:3",
                                     "EnqueuedURI": "x-sonos-http:t",
                                     "EnqueuedURIMetaData": "<didl/>",
                                     "AddAtIndex": 4294967295})


def test_add_share_link_to_playlist_uses_container_uri():
    spk = Spk(playlists=[pl(3, "Road trip")])
    library.add_to_playlist(spk, "SQ:3", "https://music.apple.com/us/album/x/975952384", None)
    args = spk.calls[-1][1]
    assert args["UpdateID"] == 7
    assert args["EnqueuedURI"] == "x-rincon-cpcontainer:1004206calbum%3a975952384"
    assert "SA_RINCON52231_X_#Svc52231-0-Token" in args["EnqueuedURIMetaData"]
    assert 'id="00040000album%3a975952384"' in args["EnqueuedURIMetaData"]


def test_apple_song_share_link_matches_socos_queue_didl():
    uri, didl = library.share_link_didl(Spk(), "https://music.apple.com/us/album/x/1?i=123")
    assert uri == "song%3a123"  # SoCo's "song" magic has no container prefix
    assert 'id="10032020song%3a123"' in didl
    assert "object.item.audioItem.musicTrack" in didl


def test_share_link_didl_rejects_unknown_links():
    with pytest.raises(InvalidRequest):
        library.share_link_didl(Spk(), "https://example.com/x")


def test_remove_sends_highest_positions_first_with_update_id():
    spk = Spk(playlists=[pl(3, "Road trip")])
    library.remove_from_playlist(spk, "SQ:3", [1, 4, 2], 7)
    assert spk.calls[-1] == ("reorder", "SQ:3", [4, 2, 1], [None, None, None], 7)


def test_reorder_passes_moves_and_update_id():
    spk = Spk(playlists=[pl(3, "Road trip")])
    library.reorder_playlist(spk, "SQ:3", [3], [0], 7)
    assert spk.calls[-1] == ("reorder", "SQ:3", [3], [0], 7)


def test_edit_with_stale_update_id_is_refused():
    spk = Spk(playlists=[pl(3, "Road trip")])
    with pytest.raises(PlaylistChanged):
        library.remove_from_playlist(spk, "SQ:3", [0], 6)
    assert not [c for c in spk.calls if c[0] == "reorder"]


def test_rename_escapes_titles():
    spk = Spk(playlists=[pl(3, "A&B")])
    library.rename_playlist(spk, "SQ:3", "<C>")
    assert spk.calls[-1] == ("update", {"ObjectID": "SQ:3",
                                        "CurrentTagValue": "<dc:title>A&amp;B</dc:title>",
                                        "NewTagValue": "<dc:title>&lt;C&gt;</dc:title>"})


def test_delete_removes_the_playlist():
    spk = Spk(playlists=[pl(3, "Road trip")])
    library.delete_playlist(spk, "SQ:3")
    assert spk.calls[-1] == ("delete", "SQ:3")
