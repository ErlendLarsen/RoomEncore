"""A station from an added service stays in Recently played, however the speaker names it."""
import time

from roomencore.db import open_db
from roomencore.history.recorder import TRACK_MIN_S, HistoryRecorder
from roomencore.history.shelves import local_shelves
from roomencore.history.store import HistoryStore
from roomencore.model import Group, HouseholdState, Track
from roomencore.music.providers.service_provider import ServiceProvider
from roomencore.music.ref_registry import Registry
from roomencore.music.service_items import ServiceInfo
from roomencore.settings.store import SettingsStore
from roomencore.state import SourceStarted, StateChanged, StateStore

G = "RINCON_A"
REF = "s333:station:s123"


class Service:
    service_id = "333"

    def has_token(self, sid):
        return True

    async def call(self, fn):
        return fn(self)

    def get_media_metadata(self, id_):  # after a restart: nothing remembered
        return {"title": "P3", "streamMetadata": {"logo": "http://art/p3.png"}}


def playing(uri):
    track = Track(title="A song", artist="Someone", album=None, art_url=None,
                  duration_s=None, uri=uri, service=None)
    group = Group(id=G, coordinator_id=G, member_ids=(G,), name="Living Room",
                  playback="playing", volume=10, muted=False, track=track, position_s=0,
                  position_at=None, queue_position=0, queue_version=0, shuffle=False,
                  repeat="off")
    return StateChanged(HouseholdState(version=1, speakers={}, groups={G: group}))


async def test_started_station_is_recorded_once_despite_a_raw_stream_address(tmp_path):
    registry = Registry()
    registry.add(ServiceProvider(ServiceInfo(333, "TuneIn", "Anonymous"), Service(), None))
    conn = open_db(tmp_path / "db.sqlite")
    history, settings = HistoryStore(conn), SettingsStore(conn)
    now = [time.time()]  # the store prunes old plays by the real clock
    store = StateStore()
    rec = HistoryRecorder(store, history, settings, registry, lambda: now[0])
    await rec.handle(SourceStarted(G, REF, "x-sonosapi-stream:s123?sid=333&flags=8224&sn=0"))
    await rec.handle(playing("aac://stream.example/p3"))
    now[0] += TRACK_MIN_S + 1
    await rec.tick()
    await rec.drain()
    [shelf] = [s for s in local_shelves(history, settings, store, registry, now[0])
               if s.section == "recent"]
    [item] = shelf.items
    assert (item.ref, item.title, item.art_url) == (REF, "P3", "https://art/p3.png")
