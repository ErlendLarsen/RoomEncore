from types import SimpleNamespace

from roomencore.sonos.queues import (
    active_queue_id,
    add_to_active_queue,
    browse_queue,
    clear_active_queue,
    play_from_active_queue,
    remove_from_active_queue,
    reorder_active_queue,
)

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

    uid = "RINCON_X"

    def __init__(self, uri):
        self.calls = []
        rec = lambda name: lambda args: self.calls.append((name, dict(args)))  # noqa: E731
        self.avTransport = SimpleNamespace(
            GetMediaInfo=lambda args: {"CurrentURI": uri},
            RemoveTrackFromQueue=lambda args: self.calls.append(dict(args)),
            SetAVTransportURI=rec("set"), Seek=rec("seek"), Play=rec("play"),
            ReorderTracksInQueue=rec("reorder"))
        added = lambda args, timeout=None: (  # noqa: E731
            self.calls.append(("add", dict(args), timeout)) or {"FirstTrackNumberEnqueued": "7"})
        self.queue_service = SimpleNamespace(
            AddURI=added, RemoveAllTracks=rec("remove_all"), RemoveTrackRange=rec("remove"),
            ReorderTracks=rec("reorder"))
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
    assert spk.calls[-1] == ("remove", {"QueueID": 16, "UpdateID": 0, "StartingIndex": 5,
                                        "NumberOfTracks": 1})


def test_add_writes_into_the_attached_private_queue():
    # AVTransport's AddURIToQueue only ever writes Q:0, even while Q:16 plays.
    spk = Spk("x-rincon-queue:RINCON_X#16")
    assert add_to_active_queue(spk, "x-sonos-http:t", "<m/>", 3, timeout=9) == 7
    assert spk.calls[-1] == ("add", {"QueueID": 16, "UpdateID": 0, "EnqueuedURI": "x-sonos-http:t",
                                     "EnqueuedURIMetaData": "<m/>",
                                     "DesiredFirstTrackNumberEnqueued": 3,
                                     "EnqueueAsNext": 0}, 9)


def test_add_and_clear_use_the_main_queue_when_none_is_attached():
    spk = Spk("x-sonos-htastream:RINCON_X:spdif")
    add_to_active_queue(spk, "x-sonos-http:t", "", 0)
    clear_active_queue(spk)
    assert spk.calls[0][1]["QueueID"] == 0
    assert spk.calls[1] == ("remove_all", {"QueueID": 0, "UpdateID": 0})


def test_play_stays_on_the_attached_private_queue():
    spk = Spk("x-rincon-queue:RINCON_X#16")
    play_from_active_queue(spk, 12)
    assert [c[0] for c in spk.calls] == ["seek", "play"]
    assert spk.calls[0][1]["Target"] == 13


def test_play_switches_to_the_main_queue_when_not_on_a_queue():
    spk = Spk("x-sonos-htastream:RINCON_X:spdif")
    play_from_active_queue(spk, 0)
    assert spk.calls[0] == ("set", {"InstanceID": 0, "CurrentURI": "x-rincon-queue:RINCON_X#0",
                                    "CurrentURIMetaData": ""})


def test_reorder_is_one_based_and_skips_no_ops():
    spk = Spk("x-rincon-queue:RINCON_X#16")
    reorder_active_queue(spk, 5, 2)
    assert spk.calls[-1] == ("reorder", {"QueueID": 16, "StartingIndex": 6, "NumberOfTracks": 1,
                                         "InsertBefore": 3, "UpdateID": 0})
    reorder_active_queue(spk, 5, 6)  # inserting right after itself changes nothing
    assert len(spk.calls) == 1
