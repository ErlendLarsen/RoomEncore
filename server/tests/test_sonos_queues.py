from types import SimpleNamespace

from roomencore.sonos.queues import active_queue_id, browse_queue, remove_from_active_queue

DIDL = ('<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" '
        'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
        'xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
        '<item id="Q:16/3" parentID="Q:16" restricted="true"><dc:title>Song</dc:title>'
        '<upnp:class>object.item.audioItem.musicTrack</upnp:class>'
        '<upnp:albumArtURI>/getaa?u=x</upnp:albumArtURI>'
        '<res protocolInfo="sonos.com-http:*:audio/mp4:*" duration="0:03:20">x-sonos-http:t</res>'
        '</item></DIDL-Lite>')


class Spk:
    ip_address = "10.0.0.9"

    def __init__(self, uri):
        self.calls = []
        self.avTransport = SimpleNamespace(
            GetMediaInfo=lambda args: {"CurrentURI": uri},
            RemoveTrackFromQueue=lambda args: self.calls.append(dict(args)))
        self.contentDirectory = SimpleNamespace(Browse=self.browse)

    def browse(self, args):
        self.calls.append(dict(args))
        return {"Result": DIDL, "TotalMatches": "18", "NumberReturned": "1"}


def test_active_queue_id_reads_the_attached_private_queue():
    assert active_queue_id(Spk("x-rincon-queue:RINCON_000E58AAAAAA01400#16")) == 16


def test_active_queue_id_falls_back_to_the_main_queue():
    assert active_queue_id(Spk("x-sonos-htastream:RINCON_X:spdif")) == 0
    assert active_queue_id(Spk("")) == 0


def test_browse_queue_reads_that_queue_with_full_art_urls():
    spk = Spk("")
    items, total = browse_queue(spk, 16, 2, 1)
    assert total == 18
    assert spk.calls[0]["ObjectID"] == "Q:16" and spk.calls[0]["StartingIndex"] == 2
    assert items[0].title == "Song"
    assert items[0].album_art_uri == "http://10.0.0.9:1400/getaa?u=x"


def test_remove_targets_the_active_queue_one_based():
    spk = Spk("x-rincon-queue:RINCON_X#16")
    remove_from_active_queue(spk, 4)
    assert spk.calls[-1]["ObjectID"] == "Q:16/5"
