"""M0 spike: discover the Sonos household and list linked music services. Throwaway."""
import soco
from soco.music_services import MusicService

zones = soco.discover(timeout=8) or set()
print(f"Found {len(zones)} players")
for z in sorted(zones, key=lambda z: z.player_name):
    info = z.get_speaker_info()
    print(f"- {z.player_name:15} uid={z.uid} ip={z.ip_address} model={info.get('model_name')} "
          f"coordinator={z.group.coordinator.player_name}")
names = MusicService.get_all_music_services_names()
print("\nApple Music listed:", "Apple Music" in names, "| Spotify listed:", "Spotify" in names, "| total:", len(names))
