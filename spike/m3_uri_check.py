"""Throwaway: check Apple Music and Spotify Sonos URI patterns on a real speaker.

Muted: sets Living Room volume to 0 first, snapshots and restores the queue.
Usage: uv run python ../spike/m3_uri_check.py <kind> <id>
kinds: apple_song apple_album apple_libalbum spotify_track spotify_album spotify_playlist
Account values: Apple from a Sonos favourite (desc read at runtime), Spotify from
queue URIs (sid 9, sn 2) with the standard desc for service type 2311.
"""
import re
import sys
import time
from urllib.parse import quote

import soco
from soco.snapshot import Snapshot

ROOM = "Living Room"


def q(s: str) -> str:
    return quote(s, safe="")


def apple_desc(sp) -> tuple[str, str]:
    for f in sp.music_library.get_sonos_favorites():
        meta = f.resource_meta_data or ""
        uri = f.reference.get_uri() or ""
        if "sid=204" in uri:
            d = re.search(r"<desc[^>]*>([^<]*)</desc>", meta)
            sn = re.search(r"sn=(\d+)", uri)
            if d and sn:
                return d.group(1), sn.group(1)
    raise SystemExit("no Apple Music favourite to read desc from")


SPOTIFY_DESC = "SA_RINCON2311_X_#Svc2311-0-Token"


def target(sp, kind: str, id_: str):
    """Return (uri, item_id, upnp_class, desc, how)."""
    if kind.startswith("apple"):
        desc, sn = apple_desc(sp)
        if kind == "apple_song":
            item = "10032020" + q("song:" + id_)
            uri = f"x-sonos-http:{q('song:' + id_)}.mp4?sid=204&flags=8232&sn={sn}"
            return uri, item, "object.item.audioItem.musicTrack", desc, "enqueue"
        prefix = "album:" if kind == "apple_album" else "libraryalbum:"
        item = "1004206c" + q(prefix + id_)
        uri = f"x-rincon-cpcontainer:{item}?sid=204&flags=8300&sn={sn}"
        return uri, item, "object.container.album.musicAlbum", desc, "enqueue"
    sn = "2"
    if kind == "spotify_track":
        ref = q("spotify:track:" + id_)
        item = "00032020" + ref
        uri = f"x-sonos-spotify:{ref}?sid=9&flags=8232&sn={sn}"
        return uri, item, "object.item.audioItem.musicTrack", SPOTIFY_DESC, "enqueue"
    if kind == "spotify_album":
        item = "1004206c" + q("spotify:album:" + id_)
        cls = "object.container.album.musicAlbum"
    else:
        item = "1006206c" + q("spotify:playlist:" + id_)
        cls = "object.container.playlistContainer"
    uri = f"x-rincon-cpcontainer:{item}?sid=9&flags=8300&sn={sn}"
    return uri, item, cls, SPOTIFY_DESC, "enqueue"


def didl(item_id: str, cls: str, desc: str) -> str:
    tag = "container" if ".container." in cls else "item"
    return (
        '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" '
        'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
        'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" '
        'xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
        f'<{tag} id="{item_id}" parentID="-1" restricted="true">'
        f"<dc:title>check</dc:title><upnp:class>{cls}</upnp:class>"
        f'<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">{desc}</desc>'
        f"</{tag}></DIDL-Lite>"
    )


def main() -> None:
    kind, id_ = sys.argv[1], sys.argv[2]
    sp = next(s for s in soco.discover(timeout=5) if s.player_name == ROOM)
    sp.volume = 0
    snap = Snapshot(sp, snapshot_queue=True)
    snap.snapshot()
    try:
        uri, item, cls, desc, _ = target(sp, kind, id_)
        sp.volume = 0
        sp.clear_queue()
        t0 = time.time()
        try:
            sp.avTransport.AddURIToQueue([
                ("InstanceID", 0), ("EnqueuedURI", uri),
                ("EnqueuedURIMetaData", didl(item, cls, desc)),
                ("DesiredFirstTrackNumberEnqueued", 0), ("EnqueueAsNext", 0),
            ])
            sp.play_from_queue(0)
        except Exception as e:  # noqa: BLE001
            print(kind, "FAIL enqueue", type(e).__name__, str(e)[:120])
            return
        state = ""
        while time.time() - t0 < 10:
            state = sp.get_current_transport_info()["current_transport_state"]
            if state == "PLAYING":
                break
            time.sleep(0.5)
        info = sp.get_current_track_info()
        print(kind, state, f"{time.time() - t0:.1f}s", "title:", info.get("title", "")[:40],
              "queue:", sp.queue_size)
        sp.stop()
    finally:
        sp.volume = 0
        snap.restore()


if __name__ == "__main__":
    main()
