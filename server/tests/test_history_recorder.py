import asyncio
import time

import pytest

from roomencore.db import open_db
from roomencore.errors import NotSupported
from roomencore.history import recorder as recorder_mod
from roomencore.history.recorder import HistoryRecorder
from roomencore.history.store import HistoryStore
from roomencore.model import Group, HouseholdState, Track
from roomencore.music.model import Item, parse_ref
from roomencore.settings.store import SettingsStore
from roomencore.state import SourceStarted, StateChanged, StateStore

G = "RINCON_A"


class Clock:
    def __init__(self) -> None:
        self.now = 1_000_000.0

    def __call__(self) -> float:
        return self.now


class StubProvider:
    def __init__(self, items: dict[str, Item], fail: Exception | None = None,
                 hang: bool = False) -> None:
        self.items, self.fail, self.hang = items, fail, hang

    async def item(self, ref: str) -> Item:
        if self.hang:
            await asyncio.sleep(60)
        if self.fail is not None:
            raise self.fail
        return self.items[ref]


class StubSonos:
    async def favourite_ref(self, fid: str) -> str | None:
        return {"FV:2/14": "sonos:playlist:SQ:7"}.get(fid)


class StubRegistry:
    def __init__(self, provider: StubProvider, uris: dict[str, str] | None = None,
                 sonos: object | None = None) -> None:
        self.provider, self.uris, self.sonos = provider, uris or {}, sonos

    def for_ref(self, ref: str) -> StubProvider:
        parse_ref(ref)
        return self.provider

    def ref_for_uri(self, uri: str) -> str | None:
        return self.uris.get(uri)

    def peek(self, id_: str):
        return self.sonos if id_ == "sonos" else None


def item(ref: str, title: str, kind="album") -> Item:
    return Item(ref=ref, kind=kind, title=title, subtitle="Artist", art_url="art",
                provider=ref.split(":")[0])


def track(uri: str | None, album="Album", artist="Artist", title="Song") -> Track:
    return Track(title=title, artist=artist, album=album, art_url="t-art", duration_s=200,
                 uri=uri, service=None)


def group(playback="playing", t: Track | None = None, members=(G, "RINCON_B")) -> Group:
    return Group(id=G, coordinator_id=G, member_ids=tuple(members), name="Living Room",
                 playback=playback, volume=10, muted=False, track=t, position_s=0,
                 position_at=None, queue_position=0, queue_version=0, shuffle=False,
                 repeat="off")


def changed(g: Group) -> StateChanged:
    return StateChanged(HouseholdState(version=1, speakers={}, groups={g.id: g}))


ITEMS = {
    "spotify:album:a1": item("spotify:album:a1", "Album One"),
    "spotify:track:t1": item("spotify:track:t1", "Track One", "track"),
    "spotify:track:t2": item("spotify:track:t2", "Track Two", "track"),
    "spotify:track:t3": item("spotify:track:t3", "Track Three", "track"),
    "spotify:track:t9": item("spotify:track:t9", "Other", "track"),
}
URIS = {"u1": "spotify:track:t1", "u2": "spotify:track:t2", "u3": "spotify:track:t3",
        "u9": "spotify:track:t9"}


@pytest.fixture
def env(tmp_path):
    db = open_db(tmp_path / "t.db")
    clock = Clock()
    store = StateStore()
    store.update_group(group("stopped"))
    history = HistoryStore(db, clock=clock)
    settings = SettingsStore(db)

    def make(provider: StubProvider | None = None, sonos=None) -> HistoryRecorder:
        reg = StubRegistry(provider or StubProvider(ITEMS), URIS, sonos)
        return HistoryRecorder(store, history, settings, reg, clock=clock)

    yield make, clock, history, settings
    db.close()


async def settle(rec: HistoryRecorder) -> None:
    await rec.tick()
    await rec.drain()


async def play_track(rec, clock, uri, secs=31, **kw):
    await rec.handle(changed(group(t=track(uri, **kw))))
    clock.now += secs
    await settle(rec)


async def test_source_started_recorded_as_container(env):
    make, clock, history, _ = env
    rec = make()
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x-uri"))
    await rec.drain()
    [p] = history.plays_since(0)
    assert (p.ref, p.kind, p.title, p.origin) == ("spotify:album:a1", "album", "Album One",
                                                  "roomencore")
    assert p.provider == "spotify" and p.subtitle == "Artist" and p.art_url == "art"
    assert p.speakers == (G, "RINCON_B") and p.group_id == G and p.at == clock.now


async def test_session_suppresses_tracks(env):
    make, clock, history, _ = env
    rec = make()
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x-uri"))
    await play_track(rec, clock, "u1")
    await play_track(rec, clock, "u2")
    assert len(history.plays_since(0)) == 1


async def test_session_closes_after_15_min_idle(env):
    make, clock, history, _ = env
    rec = make()
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x-uri"))
    await rec.handle(changed(group("paused", track("u1"))))
    clock.now += 15 * 60
    await settle(rec)
    await play_track(rec, clock, "u9")
    assert [p.ref for p in history.plays_since(0)] == ["spotify:album:a1", "spotify:track:t9"]


async def test_session_for_unseen_group_closes_after_idle(env):
    make, clock, history, _ = env
    rec = make()
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x-uri"))
    await settle(rec)
    clock.now += 15 * 60
    await settle(rec)
    await play_track(rec, clock, "u9")
    assert [p.ref for p in history.plays_since(0)] == ["spotify:album:a1", "spotify:track:t9"]


async def test_idle_shorter_than_15_min_keeps_session(env):
    make, clock, history, _ = env
    rec = make()
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x-uri"))
    await rec.handle(changed(group("paused", track("u1"))))
    clock.now += 14 * 60
    await settle(rec)
    await play_track(rec, clock, "u9")
    assert len(history.plays_since(0)) == 1


async def test_external_track_after_30s(env):
    make, clock, history, _ = env
    rec = make()
    await play_track(rec, clock, "u1", title="Song")
    [p] = history.plays_since(0)
    assert (p.ref, p.kind, p.title, p.origin) == ("spotify:track:t1", "track", "Track One",
                                                  "external")
    assert p.context == "Album\x1fArtist"
    assert p.speakers == (G, "RINCON_B")


async def test_skip_before_30s_not_recorded(env):
    make, clock, history, _ = env
    rec = make()
    await play_track(rec, clock, "u1", secs=20)
    await play_track(rec, clock, "u9", secs=20)
    await rec.handle(changed(group("stopped", track("u9"))))
    clock.now += 60
    await settle(rec)
    assert history.plays_since(0) == []


async def test_debounce_same_ref_group(env):
    make, clock, history, _ = env
    rec = make()
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x-uri"))
    await rec.drain()
    clock.now += 10 * 60
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x-uri"))
    await rec.drain()
    assert len(history.plays_since(0)) == 1
    clock.now += 31 * 60
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x-uri"))
    await rec.drain()
    assert len(history.plays_since(0)) == 2


async def test_album_collapse(env):
    make, clock, history, _ = env
    rec = make()
    for uri in ("u1", "u2", "u3"):
        await play_track(rec, clock, uri, secs=200)
    assert [p.ref for p in history.plays_since(0)] == ["spotify:track:t1"]
    await play_track(rec, clock, "u9", album="Another")
    assert [p.ref for p in history.plays_since(0)] == ["spotify:track:t1", "spotify:track:t9"]


async def test_compilation_collapses_across_artists(env):
    make, clock, history, _ = env
    rec = make()
    await play_track(rec, clock, "u1", secs=200, artist="A")
    await play_track(rec, clock, "u2", secs=200, artist="B")
    await play_track(rec, clock, "u3", secs=200, artist="C")
    assert [p.ref for p in history.plays_since(0)] == ["spotify:track:t1"]


async def test_unresolvable_ref_dropped(env):
    make, clock, history, _ = env
    rec = make()
    await rec.handle(SourceStarted(G, "not-a-ref", "x-unknown"))
    await rec.drain()
    await play_track(rec, clock, "x-unknown-track")
    assert history.plays_since(0) == []


async def test_source_started_resolves_ref_from_uri(env):
    make, _, history, _ = env
    rec = make()
    await rec.handle(SourceStarted(G, None, "u2"))
    await rec.drain()
    assert [p.ref for p in history.plays_since(0)] == ["spotify:track:t2"]


async def test_favourite_id_maps_to_library_ref(env):
    make, _, history, _ = env
    rec = make(StubProvider({}, fail=NotSupported("no")), sonos=StubSonos())
    await rec.handle(SourceStarted(G, "FV:2/14", "x-fav", title="Morning"))
    await rec.drain()
    [p] = history.plays_since(0)
    assert (p.ref, p.title, p.kind) == ("sonos:playlist:SQ:7", "Morning", "playlist")


async def test_favourite_without_sonos_provider_falls_back_to_uri(env):
    make, _, history, _ = env
    rec = make(sonos=object())  # provider present but without favourite_ref
    await rec.handle(SourceStarted(G, "FV:2/14", "u1"))
    await rec.drain()
    assert [p.ref for p in history.plays_since(0)] == ["spotify:track:t1"]


async def test_item_lookup_failure_uses_fallback(env):
    make, _, history, _ = env
    rec = make(StubProvider({}, fail=NotSupported("smapi")))
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x", title="Event Title",
                                   art_url="e-art"))
    await rec.drain()
    [p] = history.plays_since(0)
    assert (p.title, p.art_url, p.kind, p.provider) == ("Event Title", "e-art", "album",
                                                        "spotify")


async def test_item_lookup_failure_without_title_uses_playing_album(env):
    make, _, history, _ = env
    rec = make(StubProvider({}, fail=NotSupported("smapi")))
    rec._store.update_group(group(t=track("x", album="Real Album")))
    await rec.handle(SourceStarted(G, "spotify:album:spotify:album:a1", "x"))
    await rec.drain()
    [p] = history.plays_since(0)
    assert (p.title, p.subtitle, p.art_url) == ("Real Album", "Artist", "t-art")


async def test_item_lookup_failure_without_any_title_never_shows_raw_id(env):
    make, _, history, _ = env
    rec = make(StubProvider({}, fail=NotSupported("smapi")))
    await rec.handle(SourceStarted(G, "spotify:album:spotify:album:a1", "x"))
    await rec.drain()
    assert history.plays_since(0)[0].title == "Spotify album"


async def test_playlist_lookup_failure_ignores_track_title(env):
    make, _, history, _ = env
    rec = make(StubProvider({}, fail=NotSupported("smapi")))
    rec._store.update_group(group(t=track("x")))
    await rec.handle(SourceStarted(G, "spotify:playlist:spotify:playlist:p1", "x"))
    await rec.drain()
    assert history.plays_since(0)[0].title == "Spotify playlist"


async def test_external_lookup_failure_uses_track(env):
    make, clock, history, _ = env
    rec = make(StubProvider({}, fail=NotSupported("smapi")))
    await play_track(rec, clock, "u1", title="Song")
    [p] = history.plays_since(0)
    assert (p.title, p.subtitle, p.art_url) == ("Song", "Artist", "t-art")


async def test_item_lookup_hang_times_out(env, monkeypatch):
    monkeypatch.setattr(recorder_mod, "LOOKUP_TIMEOUT_S", 0.05)
    make, _, history, _ = env
    rec = make(StubProvider(ITEMS, hang=True))
    started = time.monotonic()
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x", title="Fallback"))
    await rec.drain()
    assert time.monotonic() - started < 2
    assert history.plays_since(0)[0].title == "Fallback"


async def test_handle_does_not_wait_for_lookup(env):
    make, _, history, _ = env
    rec = make(StubProvider(ITEMS, hang=True))
    await asyncio.wait_for(rec.handle(SourceStarted(G, "spotify:album:a1", "x")), 1)
    assert history.plays_since(0) == []
    await rec.stop()  # cancels the pending lookup cleanly


async def test_track_none_or_empty_uri_ignored(env):
    make, clock, history, _ = env
    rec = make()
    await rec.handle(changed(group(t=None)))
    clock.now += 31
    await settle(rec)
    await rec.handle(changed(group(t=track(""))))
    clock.now += 31
    await settle(rec)
    assert history.plays_since(0) == []


async def test_disabled_records_nothing(env):
    make, clock, history, settings = env
    settings.set_history_enabled(False)
    rec = make()
    await rec.handle(SourceStarted(G, "spotify:album:a1", "x"))
    await rec.drain()
    await play_track(rec, clock, "u1")
    assert history.plays_since(0) == []


async def test_start_stop_listens_to_store(env):
    make, _, history, _ = env
    rec = make()
    await rec.start()
    rec._store.source_started(G, "spotify:album:a1", "x")
    for _ in range(50):
        await asyncio.sleep(0.01)
        if history.plays_since(0):
            break
    await rec.stop()
    assert [p.ref for p in history.plays_since(0)] == ["spotify:album:a1"]


def test_app_lifespan_starts_recorder(client):
    app = client.app
    assert app.state.history is not None
    client.portal.call(_emit, app.state.store)
    for _ in range(100):
        if app.state.history.plays_since(0):
            break
        time.sleep(0.01)
    [p] = app.state.history.plays_since(0)
    assert p.ref == "fake:album:al1" and p.title == "Loaded" and p.origin == "roomencore"


async def _emit(store: StateStore) -> None:
    store.source_started("RINCON_A", "fake:album:al1", "x-fake:al1", title="Loaded")


async def test_start_returns_when_subscribing_fails(tmp_path, caplog):
    class BrokenState:
        def subscribe(self):
            raise RuntimeError("no bus")

    rec = HistoryRecorder(BrokenState(), None, None, None)
    await asyncio.wait_for(rec.start(), 1)
    await rec.stop()
    assert "history: not recording" in caplog.text
