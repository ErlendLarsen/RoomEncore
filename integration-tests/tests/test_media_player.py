from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import pytest
from aiohttp import web
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import STATE_UNAVAILABLE
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import issue_registry as ir

from custom_components.roomencore.const import DOMAIN
from tests.conftest import wait_for
from tests.fake_server import FakeServer
from tests.test_init import make_entry

LIVING = "media_player.roomencore_living_room"
KITCHEN = "media_player.roomencore_kitchen"
ART = "http://10.0.0.5:1400/getaa?s=1&u=x-sonos-spotify%3atrack"


def speaker(rid: str, name: str, group: str, volume: int = 20) -> dict[str, Any]:
    return {"id": rid, "name": name, "model": "One", "ip": "10.0.0.5", "available": True,
            "volume": volume, "muted": False, "group_id": group}


def group(gid: str, members: list[str], **over: Any) -> dict[str, Any]:
    base = {"id": gid, "coordinator_id": gid, "member_ids": members, "name": "Living Room + 1",
            "playback": "playing", "volume": 30, "muted": False,
            "track": {"title": "Song", "artist": "Band", "album": "Record", "art_url": ART,
                      "duration_s": 200, "uri": "x-sonos-spotify:track", "service": "spotify"},
            "position_s": 12, "position_at": 1_700_000_000.0, "queue_position": 0,
            "queue_version": 1, "shuffle": False, "repeat": "off"}
    return {**base, **over}


def household(**group_over: Any) -> dict[str, Any]:
    return {"version": 1,
            "speakers": {"RINCON_A": speaker("RINCON_A", "Living Room", "RINCON_A", 25),
                      "RINCON_B": speaker("RINCON_B", "Kitchen", "RINCON_A", 40)},
            "groups": {"RINCON_A": group("RINCON_A", ["RINCON_A", "RINCON_B"], **group_over)}}


@pytest.fixture
async def loaded(hass: HomeAssistant, fake_server: FakeServer):
    fake_server.state = household()
    for path in ("/api/v1/groups/{g}/{action}", "/api/v1/speakers/{r}/{action}",
                 "/api/v1/groups/{g}/queue"):
        fake_server.reply("POST", path, 204)
    fake_server.reply("PUT", "/api/v1/groups", 200, {"group_id": "RINCON_A"})
    entry = make_entry(hass, fake_server)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await wait_for(lambda: fake_server.ws_connects == 1)
    yield entry
    await hass.config_entries.async_unload(entry.entry_id)


async def push(hass: HomeAssistant, server: FakeServer, state: dict) -> None:
    server.state = state
    await server.send({"type": "state", "state": state})
    await wait_for(lambda: hass.config_entries.async_entries(DOMAIN)[0].runtime_data.state
                   == state)
    await hass.async_block_till_done()


async def call(hass: HomeAssistant, service: str, entity_id: str, **data: Any) -> None:
    await hass.services.async_call("media_player", service, {"entity_id": entity_id, **data},
                                   blocking=True)


def posted(server: FakeServer) -> list[tuple[str, str, Any]]:
    return [(r.method, r.path, r.body) for r in server.requests
            if r.method in ("POST", "PUT") and r.path != "/api/v1/settings/location"]


async def test_entities_from_first_state(hass: HomeAssistant, loaded) -> None:
    living = hass.states.get(LIVING)
    assert living is not None and hass.states.get(KITCHEN) is not None
    assert living.state == "playing"
    assert living.name == "Living Room"
    assert living.attributes["volume_level"] == 0.25
    assert living.attributes["media_title"] == "Song"
    assert living.attributes["media_artist"] == "Band"
    assert living.attributes["media_album_name"] == "Record"
    assert living.attributes["media_duration"] == 200
    assert living.attributes["media_position"] == 12
    assert living.attributes["group_members"] == [LIVING, KITCHEN]
    assert living.attributes["shuffle"] is False
    assert living.attributes["repeat"] == "off"
    assert hass.states.get(KITCHEN).attributes["volume_level"] == 0.4

    reg = er.async_get(hass).async_get(LIVING)
    assert reg.unique_id == "RINCON_A"
    device = dr.async_get(hass).async_get(reg.device_id)
    assert device.name == "Living Room"
    assert (DOMAIN, "RINCON_A") in device.identifiers


async def test_new_state_updates_entities(hass: HomeAssistant, fake_server: FakeServer,
                                          loaded) -> None:
    state = household(playback="paused", shuffle=True, repeat="all",
                      member_ids=["RINCON_A"])
    state["speakers"]["RINCON_A"]["volume"] = 60
    state["groups"]["RINCON_A"]["track"]["title"] = "Other"
    state["speakers"]["RINCON_B"]["group_id"] = "RINCON_B"
    state["groups"]["RINCON_B"] = group("RINCON_B", ["RINCON_B"], playback="stopped",
                                        track=None)
    await push(hass, fake_server, state)
    living = hass.states.get(LIVING)
    assert living.state == "paused"
    assert living.attributes["volume_level"] == 0.6
    assert living.attributes["media_title"] == "Other"
    assert living.attributes["shuffle"] is True
    assert living.attributes["repeat"] == "all"
    assert living.attributes["group_members"] == [LIVING]
    kitchen = hass.states.get(KITCHEN)
    assert kitchen.state == "idle"
    assert "media_title" not in kitchen.attributes


async def test_speakers_added_later_get_entities(hass: HomeAssistant, fake_server: FakeServer,
                                              loaded) -> None:
    state = household()
    state["speakers"]["RINCON_C"] = speaker("RINCON_C", "Bathroom", "RINCON_C")
    state["groups"]["RINCON_C"] = group("RINCON_C", ["RINCON_C"], playback="stopped")
    await push(hass, fake_server, state)
    assert hass.states.get("media_player.roomencore_bathroom").state == "idle"


async def test_unavailable_while_server_closed(hass: HomeAssistant, fake_server: FakeServer,
                                               loaded) -> None:
    await fake_server.drop_ws()
    await wait_for(lambda: hass.states.get(LIVING).state == STATE_UNAVAILABLE)
    assert hass.states.get(KITCHEN).state == STATE_UNAVAILABLE
    await wait_for(lambda: hass.states.get(LIVING).state == "playing", timeout=10)
    assert hass.states.get(KITCHEN).state == "playing"


async def test_transport_targets_the_group(hass: HomeAssistant, fake_server: FakeServer,
                                           loaded) -> None:
    await call(hass, "media_pause", KITCHEN)
    await call(hass, "media_play", KITCHEN)
    await call(hass, "media_stop", KITCHEN)
    await call(hass, "media_next_track", KITCHEN)
    await call(hass, "media_previous_track", KITCHEN)
    await call(hass, "media_seek", KITCHEN, seek_position=42.7)
    assert posted(fake_server) == [
        ("POST", "/api/v1/groups/RINCON_A/pause", None),
        ("POST", "/api/v1/groups/RINCON_A/play", None),
        ("POST", "/api/v1/groups/RINCON_A/pause", None),
        ("POST", "/api/v1/groups/RINCON_A/next", None),
        ("POST", "/api/v1/groups/RINCON_A/previous", None),
        ("POST", "/api/v1/groups/RINCON_A/seek", {"position_s": 42}),
    ]


async def test_volume_mute_and_modes(hass: HomeAssistant, fake_server: FakeServer,
                                     loaded) -> None:
    await call(hass, "volume_set", KITCHEN, volume_level=0.3)
    await call(hass, "volume_mute", KITCHEN, is_volume_muted=True)
    await call(hass, "shuffle_set", KITCHEN, shuffle=True)
    await call(hass, "repeat_set", KITCHEN, repeat="one")
    assert posted(fake_server) == [
        ("POST", "/api/v1/speakers/RINCON_B/volume", {"volume": 30}),
        ("POST", "/api/v1/speakers/RINCON_B/mute", {"muted": True}),
        ("POST", "/api/v1/groups/RINCON_A/play-mode", {"shuffle": True}),
        ("POST", "/api/v1/groups/RINCON_A/play-mode", {"repeat": "one"}),
    ]


async def test_join_and_unjoin(hass: HomeAssistant, fake_server: FakeServer, loaded) -> None:
    state = household()
    state["speakers"]["RINCON_C"] = speaker("RINCON_C", "Bathroom", "RINCON_C")
    state["groups"]["RINCON_C"] = group("RINCON_C", ["RINCON_C"], playback="stopped")
    await push(hass, fake_server, state)
    await call(hass, "join", LIVING, group_members=["media_player.roomencore_bathroom"])
    await call(hass, "unjoin", KITCHEN)
    assert posted(fake_server) == [
        ("PUT", "/api/v1/groups",
         {"coordinator_id": "RINCON_A", "member_ids": ["RINCON_A", "RINCON_B", "RINCON_C"]}),
        ("POST", "/api/v1/speakers/RINCON_B/ungroup", None),
    ]


@pytest.mark.parametrize(("enqueue", "mode"), [
    (None, "play_now"), ("play", "play_now"), ("next", "next"), ("add", "end"),
    ("replace", "replace")])
async def test_play_media_enqueues(hass: HomeAssistant, fake_server: FakeServer, loaded,
                                   enqueue: str | None, mode: str) -> None:
    data: dict[str, Any] = {"media_content_id": "x-sonos-spotify:track",
                            "media_content_type": "music",
                            "extra": {"metadata": "<DIDL-Lite/>"}}
    if enqueue:
        data["enqueue"] = enqueue
    await call(hass, "play_media", KITCHEN, **data)
    assert posted(fake_server) == [
        ("POST", "/api/v1/groups/RINCON_A/queue",
         {"uri": "x-sonos-spotify:track", "metadata": "<DIDL-Lite/>", "mode": mode})]


async def test_play_media_without_metadata(hass: HomeAssistant, fake_server: FakeServer,
                                           loaded) -> None:
    await call(hass, "play_media", LIVING, media_content_id="x-rincon-mp3radio://a",
               media_content_type="music")
    assert posted(fake_server) == [
        ("POST", "/api/v1/groups/RINCON_A/queue",
         {"uri": "x-rincon-mp3radio://a", "metadata": None, "mode": "play_now"})]


async def test_server_error_raises(hass: HomeAssistant, fake_server: FakeServer,
                                   loaded) -> None:
    from homeassistant.exceptions import HomeAssistantError

    fake_server.reply("POST", "/api/v1/groups/{g}/play", 409, {"error": "busy"})
    with pytest.raises(HomeAssistantError):
        await call(hass, "media_play", LIVING)


async def test_art_goes_through_ha_proxy(hass: HomeAssistant, fake_server: FakeServer,
                                         loaded, hass_client) -> None:
    seen: dict[str, str] = {}

    def art(request, body):
        seen.update(request.query)
        return 200, web.Response(body=b"png!", content_type="image/png")

    fake_server.on("GET", "/api/v1/art", art)
    picture = hass.states.get(LIVING).attributes["entity_picture"]
    assert picture.startswith(f"/api/media_player_proxy/{LIVING}")
    attrs = str(hass.states.get(LIVING).attributes)
    assert fake_server.token not in attrs and fake_server.url not in attrs

    resp = await (await hass_client()).get(picture)
    assert resp.status == 200
    assert await resp.read() == b"png!"
    assert resp.content_type == "image/png"
    assert seen == {"u": ART, "token": fake_server.token}


async def test_old_server_on_reconnect(hass: HomeAssistant, fake_server: FakeServer,
                                       loaded) -> None:
    fake_server.version = "0.3.0"
    await fake_server.drop_ws()
    issue_id = f"server_too_old_{loaded.entry_id}"
    await wait_for(lambda: ir.async_get(hass).async_get_issue(DOMAIN, issue_id) is not None,
                   timeout=10)
    await hass.async_block_till_done()
    assert loaded.state is ConfigEntryState.SETUP_RETRY
    assert hass.states.get(LIVING).state == STATE_UNAVAILABLE
    assert hass.states.get(KITCHEN).state == STATE_UNAVAILABLE


async def test_scene_extras_attributes(hass: HomeAssistant, fake_server: FakeServer,
                                       loaded) -> None:
    living = hass.states.get(LIVING).attributes
    assert living["sleep_timer_end"] is None

    state = household(crossfade=True, sleep_timer_s=600, sleep_timer_at=1_700_000_000.0)
    state["speakers"]["RINCON_A"].update(bass=4, treble=-2, loudness=False)
    state["speakers"]["RINCON_B"].update(bass=0, treble=0, loudness=True)
    await push(hass, fake_server, state)
    living = hass.states.get(LIVING).attributes
    assert living["sleep_timer_end"] == datetime.fromtimestamp(1_700_000_600.0, UTC).isoformat()
    assert (living["crossfade"], living["bass"], living["treble"], living["loudness"]) == (
        True, 4, -2, False)
    assert hass.states.get(KITCHEN).attributes["bass"] == 0


async def test_audio_format_attribute(hass: HomeAssistant, fake_server: FakeServer,
                                      loaded) -> None:
    assert hass.states.get(LIVING).attributes["audio_format"] is None
    fmt = {"badges": ["Dolby Atmos"], "source": "tv", "codec": None, "bit_depth": None,
           "sample_rate": None, "input_format": "Dolby Atmos (DD+)"}
    await push(hass, fake_server, household(audio_format=fmt))
    assert hass.states.get(LIVING).attributes["audio_format"] == ["Dolby Atmos"]
    assert hass.states.get(KITCHEN).attributes["audio_format"] == ["Dolby Atmos"]
    await push(hass, fake_server, household(audio_format={**fmt, "badges": []}))
    assert hass.states.get(LIVING).attributes["audio_format"] == []


@pytest.mark.parametrize(("kind", "title", "artist"), [
    ("radio", "Radio One", "Band – Song"),
    ("podcast", "Song", "Radio One"),
])
async def test_radio_and_podcast_name_the_station_or_show(
        hass: HomeAssistant, fake_server: FakeServer, loaded, kind: str, title: str,
        artist: str) -> None:
    track = {**household()["groups"]["RINCON_A"]["track"], "kind": kind, "source": "Radio One"}
    await push(hass, fake_server, household(track=track))
    attributes = hass.states.get(LIVING).attributes
    assert (attributes["media_title"], attributes["media_artist"]) == (title, artist)
    assert attributes.get("media_album_name") is None
