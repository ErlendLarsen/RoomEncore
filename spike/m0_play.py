"""M0 spike: playback paths on Living Room at low volume. Usage: m0_play.py spotify|applelink|favorite. Throwaway."""
import sys, time, soco
from soco.music_services import MusicService
from soco.music_services.token_store import JsonFileTokenStore
from soco.plugins.sharelink import ShareLinkPlugin

APPLE_URL = "https://music.apple.com/no/album/rumours/594061854"
dev = next(z for z in soco.discover(timeout=8) if z.player_name == "Living Room")
dev.mute = True
dev.volume = min(dev.volume, 20)
dev.clear_queue()
what = sys.argv[1]
t = time.time()
if what == "spotify":
    ms = MusicService("Spotify", token_store=JsonFileTokenStore("spike/.tokens/tokens.json"), device=dev)
    item = next(iter(ms.search("tracks", "Fleetwood Mac Dreams", count=1)))
    dev.add_to_queue(item)
elif what == "applelink":
    ShareLinkPlugin(dev).add_share_link_to_queue(APPLE_URL)
elif what == "favorite":
    favs = dev.music_library.get_sonos_favorites()
    print("favourites:", [f.title for f in favs][:15])
    am = [f for f in favs if "apple" in (getattr(f, "description", "") or "").lower()] or list(favs)
    dev.play_uri(am[0].reference.get_uri(), am[0].resource_meta_data) if hasattr(am[0], "reference") else dev.add_to_queue(am[0])
    print("favourite used:", am[0].title)
if what != "favorite":
    dev.play_from_queue(0)
for _ in range(20):
    st = dev.get_current_transport_info()["current_transport_state"]
    if st == "PLAYING": break
    time.sleep(0.25)
info = dev.get_current_track_info()
print(f"{what}: state={st} after {time.time()-t:.2f}s | {info.get('title')} - {info.get('artist')} | queue={dev.queue_size}")
