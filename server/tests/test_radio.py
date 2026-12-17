"""Start Radio: POST /groups/{group_id}/radio, and the radio of a Spotify song (fakes only)."""
import asyncio
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.audio_format import TV_URI_PREFIX
from roomencore.config import Settings
from roomencore.errors import NeedsLink, NotSupported, ProviderAuthExpired, SpeakerError
from roomencore.model import Track
from roomencore.music.model import Item
from roomencore.music.providers.base import ProviderBase
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.providers.smapi_provider import SmapiProvider
from roomencore.music.providers.spotify_web.provider import SpotifyWebProvider
from roomencore.music.radio import radio_ref
from roomencore.music.ref_registry import Registry
from roomencore.music.sonos_accounts import SonosAccounts
from roomencore.music.wiring import SpotifySlot
from roomencore.state import SourceStarted, StateStore

from .conftest import AUTH, TOKEN
from .test_music_smapi_artist import Svc, media

G = "RINCON_A"
RADIO = f"/api/v1/groups/{G}/radio"
SEED = "fake:track:t2"
FILL = ["x-fake:t1", "x-fake:t3", "x-fake:t4", "x-fake:t5", "x-fake:t6"]
FULL = ["x-fake:t2", *FILL]


class Other(ProviderBase):
    id = "apple"


@pytest.fixture
def provider():
    return FakeProvider("fake")


@pytest.fixture
def api(tmp_path, fake, music, provider):
    r = Registry()
    r.add(provider)
    r.add(Other())
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    app.state.settings_store.set_tidy_queue(False)
    with TestClient(app, headers=AUTH) as c:
        yield c


@pytest.fixture
def seen(api):
    """Websocket errors and history starts."""
    store, out = api.app.state.store, {"errors": [], "started": []}
    failed, emit = store.enqueue_failed, store._emit

    def spy_failed(*args):
        out["errors"].append(args)
        failed(*args)

    def spy_emit(event):
        if isinstance(event, SourceStarted):
            out["started"].append((event.item_id, event.uri))
        emit(event)

    store.enqueue_failed, store._emit = spy_failed, spy_emit
    return out


def load(api, fake, uris, position=None, playback="playing", current=None):
    """Put a queue on the fake speaker; `current` is a source that is not the queue's."""
    fake.external_queue_edit(G, [Track(u, None, None, None, 180, u, None) for u in uris])
    g = fake._group(G)
    g.queue_position, g.playback = position, playback
    fake._publish()
    if current:
        store = api.app.state.store
        state = store.snapshot()
        group = replace(state.groups[G], track=Track("x", None, None, None, None, current, None))
        store.replace(state.speakers, {**state.groups, G: group})


def queue(fake):
    return [t.uri for t in fake._group(G).queue]


def start(api, ref=SEED):
    return api.post(RADIO, json={"ref": ref})


@pytest.mark.parametrize("playback", ["playing", "paused"])
def test_seed_is_current_keeps_it_and_replaces_the_rest(api, fake, seen, playback):
    load(api, fake, ["old1", "x-fake:t2", "old2", "old3"], 1, playback)
    r = start(api)
    assert (r.status_code, r.json()) == (202, {"accepted": True})
    assert queue(fake) == ["old1", "x-fake:t2", *FILL]
    g = fake._group(G)
    assert (g.queue_position, g.playback) == (1, playback)
    assert seen == {"errors": [], "started": []}


def test_seed_current_and_last_just_appends(api, fake, seen):
    load(api, fake, ["x-fake:t2"], 0)
    start(api)
    assert queue(fake) == FULL
    assert seen["errors"] == []


@pytest.mark.parametrize("uris,position,playback", [
    (["old1", "old2"], 0, "playing"),  # another song
    (["old1", "x-fake:t2"], 0, "playing"),  # seed on a row that is not current
    (["x-fake:t2", "old1"], 0, "stopped"),
    ([], None, "stopped"),  # empty queue
])
def test_otherwise_replaces_the_queue(api, fake, seen, uris, position, playback):
    load(api, fake, uris, position, playback)
    assert start(api).status_code == 202
    assert queue(fake) == FULL
    g = fake._group(G)
    assert (g.queue_position, g.playback) == (0, "playing")
    assert seen == {"errors": [], "started": [(SEED, "x-fake:t2")]}


def test_tv_playing_replaces_even_with_the_seed_on_the_current_row(api, fake):
    load(api, fake, ["x-fake:t2", "old1"], 0, current=f"{TV_URI_PREFIX}RINCON_A:spdif")
    start(api)
    assert queue(fake) == FULL


@pytest.mark.parametrize("uris,position", [(["x-fake:t2", "old"], 0), (["old"], 0)])
def test_shuffle_is_turned_off(api, fake, uris, position):
    load(api, fake, uris, position)
    fake._group(G).shuffle = True
    fake._publish()
    start(api)
    assert fake._group(G).shuffle is False


def test_queue_change_is_published(api, fake):
    load(api, fake, ["x-fake:t2", "old"], 0)
    before = api.app.state.store.snapshot().groups[G].queue_version
    start(api)
    assert api.app.state.store.snapshot().groups[G].queue_version > before


@pytest.mark.parametrize("ref,status,code", [
    ("garbage", 400, "invalid_request"),
    ("fake:album:a1", 400, "not_supported"),
    ("apple:track:1", 400, "not_supported"),
    ("nope:track:1", 409, "provider_not_connected"),
])
def test_bad_ref_changes_nothing(api, fake, ref, status, code):
    load(api, fake, ["old"], 0)
    r = start(api, ref)
    assert (r.status_code, r.json()["error"]) == (status, code)
    assert queue(fake) == ["old"]


def test_radio_with_only_the_seed_changes_nothing(api, fake, provider):
    provider.tracks = {"t2": "Track 2"}
    load(api, fake, ["old"], 0)
    fake._group(G).shuffle = True
    fake._publish()
    r = start(api)
    assert (r.status_code, r.json()["error"]) == (400, "not_supported")
    assert queue(fake) == ["old"] and fake._group(G).shuffle is True


def test_expired_link_changes_nothing(api, fake, provider):
    provider.fail = ProviderAuthExpired("relink")
    load(api, fake, ["old"], 0)
    r = start(api)
    assert (r.status_code, r.json()["error"]) == (409, "provider_auth_expired")
    assert queue(fake) == ["old"]


def test_speaker_failure_part_way_is_pushed(api, fake, seen):
    load(api, fake, ["x-fake:t2", "old"], 0)

    async def broken(group_id, items):
        raise SpeakerError("timeout")

    fake.queue_extend = broken
    assert start(api).status_code == 202
    assert queue(fake) == ["x-fake:t2", "old"]  # nothing is removed before the add worked
    assert seen["errors"] == [(G, "speaker_error", "timeout")]


def test_failure_adding_the_rest_leaves_the_seed_playing(api, fake, seen):
    load(api, fake, ["old"], 0)
    extend = fake.queue_extend

    async def seed_only(group_id, items):
        if len(items) > 1:
            raise SpeakerError("timeout")
        await extend(group_id, items)

    fake.queue_extend = seed_only
    start(api)
    g = fake._group(G)
    assert (queue(fake), g.queue_position, g.playback) == (["x-fake:t2"], 0, "playing")
    assert seen["errors"] == [(G, "speaker_error", "timeout")]


def test_position_is_read_after_the_play_mode_is_set(api, fake):
    load(api, fake, ["x-fake:t2", "old"], 0)
    set_mode = fake.set_play_mode

    async def moves_the_row(group_id, shuffle, repeat):
        await set_mode(group_id, shuffle, repeat)
        g = fake._group(G)
        g.queue.insert(0, Track("n", None, None, None, 180, "new", None))
        g.queue_position = 1
        fake._publish()

    fake.set_play_mode = moves_the_row
    start(api)
    assert queue(fake) == ["new", "x-fake:t2", *FILL]


@pytest.mark.parametrize("uris", [["x-fake:t2", "old"], ["old"]])
@pytest.mark.parametrize("repeat,after", [("one", "off"), ("all", "all"), ("off", "off")])
def test_repeat_one_is_turned_off(api, fake, uris, repeat, after):
    load(api, fake, uris, 0)
    fake._group(G).repeat = repeat
    fake._publish()
    start(api)
    assert fake._group(G).repeat == after


@pytest.mark.parametrize("uris", [["x-fake:t2", "old"], ["old"]])
async def test_two_radios_on_one_group_do_not_interleave(fake, provider, uris):
    store, registry = StateStore(), Registry()
    registry.add(provider)
    await fake.start(store)
    fake.external_queue_edit(G, [Track(u, None, None, None, 180, u, None) for u in uris])
    await fake.queue_play(G, 0)

    def yielding(command):
        async def slow(*args):
            await asyncio.sleep(0)
            await command(*args)
        return slow

    for name in ("queue_clear", "queue_extend", "queue_play", "set_play_mode"):
        setattr(fake, name, yielding(getattr(fake, name)))
    runs = [await radio_ref(fake, store, registry, G, SEED) for _ in range(2)]
    await asyncio.gather(*(run() for run in runs))
    assert queue(fake) == FULL


def test_unknown_group_is_pushed(api, seen):
    assert api.post("/api/v1/groups/NOPE/radio", json={"ref": SEED}).status_code == 202
    assert seen["errors"][0][:2] == ("NOPE", "not_found")


# --- the Sonos-linked Spotify's radio ---
SEED_REF = "spotify:track:spotify:track:1"


def refs(items):
    return [i.ref.rsplit(":", 1)[-1] for i in items]


class RadioSvc(Svc):
    def __init__(self, *ids):
        super().__init__()
        self.radio = [media(f"spotify:track:{i}", title=f"S{i}") for i in ids]

    async def browse(self, item_id, index, count):
        self.calls.append(("browse", item_id, index, count))
        if self.fail:
            raise self.fail
        return self.radio, len(self.radio)


@pytest.mark.parametrize("ids", [("1", "2", "3", "2"), ("2", "1", "3", "1"), ("2", "3")])
async def test_smapi_radio_has_the_seed_first_and_no_duplicates(ids):
    svc = RadioSvc(*ids)
    found = await SmapiProvider(svc, None).radio(SEED_REF)
    assert refs(found) == ["1", "2", "3"]
    assert found[0].ref == SEED_REF
    assert svc.calls == [("browse", "spotify:trackRadio:1", 0, 50)]


async def test_smapi_radio_errors():
    svc = RadioSvc("1")
    with pytest.raises(NotSupported):
        await SmapiProvider(svc, None).radio("spotify:album:spotify:album:AL")
    svc.fail = NeedsLink("x")
    with pytest.raises(ProviderAuthExpired):
        await SmapiProvider(svc, None).radio(SEED_REF)


async def test_the_slot_asks_the_sonos_link_even_with_the_web_api_signed_in():
    class Web:
        def status(self):
            return "connected"

    slot = SpotifySlot(Web(), SmapiProvider(RadioSvc("1", "2"), None), lambda m: None)
    assert refs(await slot.radio(SEED_REF)) == ["1", "2"]


# --- the same, end to end through the Spotify slot ---
class Web(SpotifyWebProvider):
    def __init__(self, accounts, state):
        super().__init__(None, accounts)
        self.state = state

    def status(self):
        return self.state


def spotify_api(tmp_path, fake, music, web_state, ids):
    accounts = SonosAccounts(fake, tmp_path / "sonos-accounts.json")
    r = Registry()
    r.add(SpotifySlot(Web(accounts, web_state), SmapiProvider(RadioSvc(*ids), accounts),
                      lambda m: None))
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    app.state.settings_store.set_tidy_queue(False)
    return TestClient(app, headers=AUTH)


@pytest.mark.parametrize("web_state", ["connected", "not_connected"])
def test_no_sonos_account_is_looked_for_once_per_radio(tmp_path, fake, music, web_state):
    scans = []

    async def favorites():
        scans.append(1)
        return []

    ids = [str(i) for i in range(1, 51)]
    with spotify_api(tmp_path, fake, music, web_state, ids) as api:
        fake.get_favorites = favorites
        assert start(api, SEED_REF).status_code == 202
    assert len(scans) == 1


def sonos_uri(n, scheme="x-sonos-spotify", colon="%3a", flags=8232):
    return f"{scheme}:spotify{colon}track{colon}{n}?sid=9&flags={flags}&sn=3"


def test_current_row_matches_the_seed_by_track_id_not_uri_text(tmp_path, fake, music):
    row, playing = sonos_uri(1), sonos_uri(1, colon="%3A", flags=0)
    with spotify_api(tmp_path, fake, music, "not_connected", ("1", "2")) as api:
        load(api, fake, ["old", row, "after"], 1, current=playing)
        assert start(api, SEED_REF).status_code == 202
        assert queue(fake)[:2] == ["old", row] and len(queue(fake)) == 3
        assert "after" not in queue(fake)


@pytest.mark.parametrize("playing", [
    sonos_uri(1, scheme="x-sonosprog-spotify"),  # a station on the same song
    sonos_uri(7),  # the row is the seed, but something else is playing
])
def test_row_with_the_seed_but_another_source_replaces(tmp_path, fake, music, playing):
    with spotify_api(tmp_path, fake, music, "not_connected", ("1", "2")) as api:
        load(api, fake, [sonos_uri(1), "after"], 0, current=playing)
        assert start(api, SEED_REF).status_code == 202
        assert len(queue(fake)) == 2 and sonos_uri(1) not in queue(fake)


# --- a station radio (Apple Music) ---
class StationRadio(FakeProvider):
    async def radio(self, ref):
        return [Item(ref="fake:station:s1", kind="station", title="Station", provider="fake")]


@pytest.mark.parametrize("uris,position", [(["x-fake:t2", "old"], 0), (["old"], 0), ([], None)])
async def test_a_station_plays_now_and_leaves_the_queue_alone(fake, uris, position):
    store, registry = StateStore(), Registry()
    registry.add(StationRadio("fake"))
    await fake.start(store)
    fake.external_queue_edit(G, [Track(u, None, None, None, 180, u, None) for u in uris])
    fake._group(G).queue_position = position
    fake._group(G).shuffle = True
    asked = []

    def spy(name):
        async def call(*args):
            asked.append((name, *args))
        return call

    for name in ("enqueue", "queue_clear", "queue_extend", "queue_play", "queue_remove_range",
                 "set_play_mode"):
        setattr(fake, name, spy(name))
    await (await radio_ref(fake, store, registry, G, SEED))()
    assert asked == [("enqueue", G, "x-fake:s1", "<DIDL/>", "play_now")]
    assert queue(fake) == uris and fake._group(G).shuffle is True
