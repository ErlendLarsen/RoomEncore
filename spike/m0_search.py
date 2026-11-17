"""M0 spike: SMAPI search per service. Usage: m0_search.py <service> [link|finish <linkcode> <linkdeviceid>]. Throwaway."""
import sys, json
import soco
from soco.music_services import MusicService
from soco.music_services.token_store import JsonFileTokenStore

name = sys.argv[1]
mode = sys.argv[2] if len(sys.argv) > 2 else "search"
dev = next(z for z in soco.discover(timeout=8) if z.player_name == "Living Room")
store = JsonFileTokenStore("spike/.tokens/tokens.json")
ms = MusicService(name, token_store=store, device=dev)
print("auth_type:", ms.auth_type, "| categories:", ms.available_search_categories)
if mode == "link":
    url = ms.begin_authentication()
    print("URL:", url)
    print("FINISH ARGS:", json.dumps([getattr(ms, "link_code", None), getattr(ms, "link_device_id", None)]))
elif mode == "finish":
    ms.complete_authentication(sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else None)
    print("linked")
else:
    try:
        res = ms.search("tracks", "Fleetwood Mac Dreams", count=5)
        for item in res:
            print("-", getattr(item, "title", item), "|", getattr(item, "item_id", ""))
    except Exception as e:
        print("SEARCH ERROR:", type(e).__name__, str(e)[:300])
