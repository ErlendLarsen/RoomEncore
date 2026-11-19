"""M3 spike: play Apple Music library items on Sonos from API ids (volume 0). Usage: m3_am_play.py playlist|station <id> [variant]. Throwaway."""
import sys, time
from urllib.parse import quote
import soco

DESC = "SA_RINCON52231_X_#Svc52231-4a68f18c-Token"
SUFFIX = "sid=204&flags=8300&sn=3"


def didl(item_id: str, title: str, cls: str) -> str:
    return (
        '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
        'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
        f'<item id="{item_id}" parentID="{item_id}" restricted="true"><dc:title>{title}</dc:title>'
        f'<upnp:class>{cls}</upnp:class><desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">{DESC}</desc></item></DIDL-Lite>'
    )


sp = [s for s in soco.discover(timeout=8) if s.player_name == "Living Room"][0]
sp.volume = 0
kind, aid = sys.argv[1], sys.argv[2]
variant = sys.argv[3] if len(sys.argv) > 3 else "a"
t0 = time.time()
if kind == "playlist":
    item_id = "1006206clibraryplaylist" + quote(":" + aid, safe="")
    uri = f"x-rincon-cpcontainer:{item_id}?{SUFFIX}"
    sp.clear_queue()
    sp.avTransport.AddURIToQueue([("InstanceID", 0), ("EnqueuedURI", uri),
        ("EnqueuedURIMetaData", didl(item_id, "test", "object.container.playlistContainer")),
        ("DesiredFirstTrackNumberEnqueued", 0), ("EnqueueAsNext", 0)])
    sp.play_from_queue(0)
else:
    enc = quote("radio:" + aid, safe="")
    if variant == "a":
        item_id, uri = "100c706c" + enc, f"x-sonosapi-radio:{enc}?{SUFFIX}"
    elif variant == "b":
        item_id, uri = "100c206c" + enc, f"x-sonosapi-radio:{enc}?{SUFFIX}"
    else:
        item_id, uri = "000c206c" + enc, f"x-sonosapi-radio:{enc}?{SUFFIX}"
    print("uri", uri)
    sp.avTransport.SetAVTransportURI([("InstanceID", 0), ("CurrentURI", uri),
        ("CurrentURIMetaData", didl(item_id, "station", "object.item.audioItem.audioBroadcast"))])
    sp.play()
for _ in range(10):
    time.sleep(1)
    st = sp.get_current_transport_info()["current_transport_state"]
    if st == "PLAYING":
        break
ti = sp.get_current_track_info()
print(f"{st} after {time.time()-t0:.1f}s | vol {sp.volume} | {ti['title']} — {ti['artist']} | queue {sp.queue_size}")
