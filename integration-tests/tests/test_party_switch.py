"""The party switch: on means a party is running; on/off start and end it."""

from __future__ import annotations

from typing import Any

import pytest
from homeassistant.core import HomeAssistant, State
from homeassistant.exceptions import HomeAssistantError
from pytest_homeassistant_custom_component.common import mock_restore_cache_with_extra_data

from tests.conftest import wait_for
from tests.fake_server import FakeServer
from tests.test_automations import calls
from tests.test_media_player import household
from tests.test_services import setup

ENTITY = "switch.roomencore_party"
PROVIDERS = [
    {"id": "apple", "name": "Apple Music", "status": "not_connected", "capabilities": ["search"]},
    {"id": "radio", "name": "Radio", "status": "connected", "capabilities": ["browse"]},
    {"id": "s277", "name": "Added", "status": "connected", "capabilities": ["search"],
     "service_id": 277},  # the server refuses these for a party
    {"id": "spotify", "name": "Spotify", "status": "connected", "capabilities": ["search"]},
]


def party(**over: Any) -> dict[str, Any]:
    base = {"active": True, "group_id": "RINCON_A", "service": "spotify", "code": "abc",
            "approval": False, "max_waiting": 5, "max_total": 20, "started_at": 1.0,
            "join_path": "/join/abc", "join_url": "http://re.local/join/abc",
            "guests": [{"id": 1, "name": "Ann", "blocked": False, "joined_at": 1.0},
                       {"id": 2, "name": "Bo", "blocked": False, "joined_at": 2.0}],
            "requests": [{"id": 7, "guest_id": 1, "status": "pending"},
                         {"id": 8, "guest_id": 2, "status": "queued"},
                         {"id": 9, "guest_id": 2, "status": "pending"}]}
    return {**base, **over}


def prepare(server: FakeServer, current: dict[str, Any]) -> None:
    server.state = household()
    server.reply("GET", "/api/v1/scenes", 200, [])
    server.reply("GET", "/api/v1/automations", 200, [])
    server.reply("GET", "/api/v1/party", 200, current)
    server.reply("GET", "/api/v1/music/providers", 200, PROVIDERS)
    server.reply("PUT", "/api/v1/party", 200, party())
    server.reply("DELETE", "/api/v1/party", 204)


@pytest.fixture
async def idle(hass: HomeAssistant, fake_server: FakeServer):
    prepare(fake_server, {"active": False})
    entry = await setup(hass, fake_server)
    yield entry
    await hass.config_entries.async_unload(entry.entry_id)


async def turn(hass: HomeAssistant, service: str) -> None:
    await hass.services.async_call("switch", service, {"entity_id": ENTITY}, blocking=True)


async def test_active_party_is_on_with_counts(hass: HomeAssistant,
                                              fake_server: FakeServer) -> None:
    prepare(fake_server, party())
    entry = await setup(hass, fake_server)
    state = hass.states.get(ENTITY)
    assert state.state == "on"
    assert state.attributes["friendly_name"] == "Party"
    assert state.attributes["join_url"] == "http://re.local/join/abc"
    assert state.attributes["pending"] == 2
    assert state.attributes["guests"] == 2
    await hass.config_entries.async_unload(entry.entry_id)


async def test_off_without_party(hass: HomeAssistant, idle) -> None:
    state = hass.states.get(ENTITY)
    assert state.state == "off"
    assert state.attributes["join_url"] is None
    assert state.attributes["pending"] == 0
    assert state.attributes["guests"] == 0


async def test_turn_on_defaults_to_first_group_and_search_provider(
        hass: HomeAssistant, idle, fake_server: FakeServer) -> None:
    await turn(hass, "turn_on")
    assert calls(fake_server, "/api/v1/party") == [
        ("PUT", "/api/v1/party", {"group_id": "RINCON_A", "service": "spotify"})]
    assert hass.states.get(ENTITY).state == "on"
    assert hass.states.get(ENTITY).attributes["pending"] == 2


async def test_turn_on_reuses_the_last_party_settings(hass: HomeAssistant,
                                                     fake_server: FakeServer) -> None:
    prepare(fake_server, party(service="apple", approval=True, max_waiting=2, max_total=None))
    entry = await setup(hass, fake_server)
    fake_server.reply("GET", "/api/v1/party", 200, {"active": False})
    await fake_server.send({"type": "party_changed"})
    await wait_for(lambda: hass.states.get(ENTITY).state == "off")
    await turn(hass, "turn_on")
    assert calls(fake_server, "/api/v1/party") == [
        ("PUT", "/api/v1/party", {"group_id": "RINCON_A", "service": "apple", "approval": True,
                                  "max_waiting": 2, "max_total": None})]
    await hass.config_entries.async_unload(entry.entry_id)


async def test_turn_on_uses_restored_settings(hass: HomeAssistant,
                                              fake_server: FakeServer) -> None:
    saved = {"group_id": "RINCON_A", "service": "apple", "approval": False, "max_waiting": 4,
             "max_total": 10}
    mock_restore_cache_with_extra_data(hass, [(State(ENTITY, "off"), saved)])
    prepare(fake_server, {"active": False})
    entry = await setup(hass, fake_server)
    await turn(hass, "turn_on")
    assert calls(fake_server, "/api/v1/party") == [("PUT", "/api/v1/party", saved)]
    await hass.config_entries.async_unload(entry.entry_id)


async def test_saved_speaker_gone_falls_back_to_first_group(hass: HomeAssistant,
                                                         fake_server: FakeServer) -> None:
    saved = {"group_id": "RINCON_GONE", "service": "apple", "approval": True, "max_waiting": 3,
             "max_total": None}
    mock_restore_cache_with_extra_data(hass, [(State(ENTITY, "off"), saved)])
    prepare(fake_server, {"active": False})
    entry = await setup(hass, fake_server)
    await turn(hass, "turn_on")
    assert calls(fake_server, "/api/v1/party")[0][2]["group_id"] == "RINCON_A"
    await hass.config_entries.async_unload(entry.entry_id)


async def test_turn_on_without_search_provider_fails(hass: HomeAssistant, idle,
                                                     fake_server: FakeServer) -> None:
    fake_server.reply("GET", "/api/v1/music/providers", 200, PROVIDERS[:3])
    with pytest.raises(HomeAssistantError):
        await turn(hass, "turn_on")
    assert calls(fake_server, "/api/v1/party") == []


async def test_turn_off_ends_the_party(hass: HomeAssistant, fake_server: FakeServer) -> None:
    prepare(fake_server, party())
    entry = await setup(hass, fake_server)
    await turn(hass, "turn_off")
    assert calls(fake_server, "/api/v1/party") == [("DELETE", "/api/v1/party", None)]
    assert hass.states.get(ENTITY).state == "off"
    await hass.config_entries.async_unload(entry.entry_id)


async def test_follows_party_changed(hass: HomeAssistant, idle,
                                     fake_server: FakeServer) -> None:
    fake_server.reply("GET", "/api/v1/party", 200, party())
    await fake_server.send({"type": "party_changed"})
    await wait_for(lambda: hass.states.get(ENTITY).state == "on")


async def test_refetches_on_ws_open(hass: HomeAssistant, idle, fake_server: FakeServer) -> None:
    fake_server.reply("GET", "/api/v1/party", 200, party())
    await fake_server.send({"type": "status", "status": "open"})
    await wait_for(lambda: hass.states.get(ENTITY).state == "on")


async def test_unknown_when_first_fetch_fails(hass: HomeAssistant,
                                              fake_server: FakeServer) -> None:
    prepare(fake_server, {})
    fake_server.reply("GET", "/api/v1/party", 500, {"error": "boom"})
    entry = await setup(hass, fake_server)
    assert hass.states.get(ENTITY).state == "unknown"
    await hass.config_entries.async_unload(entry.entry_id)
