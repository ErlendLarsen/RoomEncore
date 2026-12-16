"""Radio streams and podcast episodes: what the group says is playing."""
import asyncio
from types import SimpleNamespace

from roomencore.music.ref_registry import Registry
from roomencore.sonos import soco_backend
from tests.test_soco_backend import StubSpeaker, start

NS = ('xmlns:dc="http://purl.org/dc/elements/1.1/" '
      'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
      'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" '
      'xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"')
MEDIA = "x-sonosapi-stream:s123?sid=333&flags=8232&sn=8"
STREAM = "aac://https://host.example/live.aac"


def didl(cls, inner):
    return f"<DIDL-Lite {NS}><item><upnp:class>{cls}</upnp:class>{inner}</item></DIDL-Lite>"


def station(art="https://img.example/logo.png"):
    tag = f"<upnp:albumArtURI>{art}</upnp:albumArtURI>" if art else ""
    return didl("object.item.audioItem.audioBroadcast", f"<dc:title>Radio One</dc:title>{tag}")


class Playing(StubSpeaker):
    def __init__(self, track, media_didl=""):
        super().__init__("A", "Living Room", "10.0.0.5")
        self.track = {"title": "", "artist": "", "album": "", "album_art": "", "duration":
                      "0:00:00", "uri": STREAM, "playlist_position": "1", "metadata": "", **track}
        self.media_uri = MEDIA
        self.avTransport.GetMediaInfo = lambda a: {"CurrentURI": self.media_uri,
                                                   "CurrentURIMetaData": media_didl}

    def get_current_track_info(self):
        return dict(self.track)


async def read(speaker, art_for_uri=None):
    backend, store = await start([speaker], poll=60)
    try:
        if art_for_uri:
            backend.art_for_uri = art_for_uri
            await backend._refresh()
            for _ in range(20):
                await asyncio.sleep(0.01)
        return store.snapshot().groups["A"].track
    finally:
        await backend.stop()


async def test_radio_has_the_station_name_and_logo_beside_the_song():
    t = await read(Playing({"title": "Song", "artist": "Band"}, station()))
    assert (t.kind, t.source, t.art_url) == ("radio", "Radio One", "https://img.example/logo.png")
    assert (t.title, t.artist) == ("Song", "Band")


async def test_radio_stream_junk_is_not_a_song_title():
    for junk in ("stream", "live.aac", "ZPSTR_BUFFERING", "Radio One"):
        t = await read(Playing({"title": junk}, station()))
        assert t.title == "", junk


async def test_radio_art_without_a_logo_comes_from_the_item_behind_the_uri():
    asked = []

    async def art(uri):
        asked.append(uri)
        return "https://img.example/item.png"

    t = await read(Playing({}, station(art=None)), art)
    assert t.art_url == "https://img.example/item.png" and asked == [MEDIA]


async def test_radio_logo_over_plain_http_becomes_https():
    t = await read(Playing({}, station("http://img.example/logo.png")))
    assert t.art_url == "https://img.example/logo.png"


async def test_podcast_episode_has_the_show_name():
    meta = didl("object.item.audioItem.podcast",
                "<dc:title>Episode 1</dc:title><r:podcast>The Show</r:podcast>")
    t = await read(Playing({"title": "Episode 1", "duration": "0:30:00", "metadata": meta,
                            "album_art": "/getaa?u=x", "uri": "x-sonos-http:e"}))
    assert (t.kind, t.source, t.title) == ("podcast", "The Show", "Episode 1")
    assert t.art_url == "http://10.0.0.5:1400/getaa?u=x"


async def test_music_is_unchanged():
    t = await read(Playing({"title": "Song", "duration": "0:03:00", "uri": "x-sonos-spotify:1"}))
    assert (t.kind, t.source, t.title) == (None, None, "Song")


async def test_art_for_uri_asks_the_item_behind_the_ref():
    registry = Registry()

    async def item(ref):
        return SimpleNamespace(art_url=f"art:{ref}")

    registry.add(SimpleNamespace(id="s1", status=lambda: "connected", item=item,
                                 ref_for_uri=lambda u: "s1:station:9" if u == MEDIA else None))
    assert await registry.art_for_uri(MEDIA) == "art:s1:station:9"
    assert await registry.art_for_uri("other") is None


async def test_radio_song_that_appears_in_the_stream_address_is_kept():
    t = await read(Playing({"title": "live", "uri": STREAM}, station()))
    assert t.title == "live"


async def test_failed_station_art_lookup_is_retried_later(monkeypatch):
    answers = [None, "https://img.example/item.png"]

    async def art(uri):
        return answers.pop(0)

    backend, store = await start([Playing({}, station(art=None))], poll=60)
    try:
        backend.art_for_uri = art

        async def refresh():
            await backend._refresh()
            for _ in range(10):
                await asyncio.sleep(0.01)
            return store.snapshot().groups["A"].track.art_url

        assert await refresh() is None
        assert await refresh() is None and len(answers) == 1  # not on every read
        monkeypatch.setattr(soco_backend, "ART_RETRY_S", 0)
        assert await refresh() == "https://img.example/item.png"
    finally:
        await backend.stop()
