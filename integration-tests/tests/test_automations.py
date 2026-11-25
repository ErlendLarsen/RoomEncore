"""Automations in HA: switches, run buttons, bus events, location push, actions."""

from __future__ import annotations

import pytest
import voluptuous as vol
from homeassistant.core import HomeAssistant

from custom_components.roomencore.const import DOMAIN
from tests.conftest import wait_for
from tests.fake_server import FakeServer
from tests.test_media_player import household
from tests.test_services import act, setup

WAKE = {"id": "a1", "name": "Wake", "enabled": True, "triggers": [], "conditions": [],
        "actions": [], "last_run": None}
TESTED = {"ok": True, "error": None, "conditions_met": True}


@pytest.fixture
async def loaded(hass: HomeAssistant, fake_server: FakeServer):
    fake_server.state = household()
    fake_server.reply("GET", "/api/v1/scenes", 200, [])
    fake_server.reply("GET", "/api/v1/automations", 200, [WAKE])
    fake_server.reply("PUT", "/api/v1/settings/location", 200, {"accepted": True})
    fake_server.reply("GET", "/api/v1/settings", 200, {"away_mode": False})
    fake_server.reply("PUT", "/api/v1/settings/away", 200, {"away_mode": True})
    fake_server.reply("PUT", "/api/v1/automations/{a}/enabled", 200, {**WAKE, "enabled": False})
    fake_server.reply("POST", "/api/v1/automations/{a}/run", 202, {"accepted": True})
    fake_server.reply("POST", "/api/v1/automations/{a}/duplicate", 201, {**WAKE, "id": "a2"})
    fake_server.reply("POST", "/api/v1/automations/{a}/test", 200, TESTED)
    await hass.config.async_update(latitude=59.9, longitude=10.7, time_zone="Europe/Oslo")
    entry = await setup(hass, fake_server)
    yield entry
    await hass.config_entries.async_unload(entry.entry_id)


def calls(server: FakeServer, path_start: str) -> list[tuple[str, str, object]]:
    return [(r.method, r.path, r.body) for r in server.requests
            if r.path.startswith(path_start) and r.method != "GET"]


async def test_switch_and_button(hass: HomeAssistant, loaded, fake_server: FakeServer) -> None:
    assert hass.states.get("switch.roomencore_a1").state == "on"
    await hass.services.async_call("switch", "turn_off", {"entity_id": "switch.roomencore_a1"},
                                   blocking=True)
    await hass.services.async_call("button", "press",
                                   {"entity_id": "button.roomencore_run_a1"}, blocking=True)
    assert calls(fake_server, "/api/v1/automations") == [
        ("PUT", "/api/v1/automations/a1/enabled", {"enabled": False}),
        ("POST", "/api/v1/automations/a1/run", None)]


async def test_location_pushed_from_ha(hass: HomeAssistant, loaded,
                                       fake_server: FakeServer) -> None:
    await wait_for(lambda: calls(fake_server, "/api/v1/settings/location"))
    assert calls(fake_server, "/api/v1/settings/location")[0][2] == {
        "lat": 59.9, "lon": 10.7, "tz": "Europe/Oslo", "source": "ha"}


@pytest.mark.parametrize("kind", ["automation_ran", "source_changed", "track_changed",
                                  "playlist_changed"])
async def test_bus_events(hass: HomeAssistant, loaded, fake_server: FakeServer, kind) -> None:
    seen: list[dict] = []
    hass.bus.async_listen(f"roomencore_{kind}", lambda e: seen.append(dict(e.data)))
    await fake_server.send({"type": kind, "id": "a1", "ok": True})
    await wait_for(lambda: seen)
    assert seen == [{"id": "a1", "ok": True, "config_entry_id": loaded.entry_id}]


@pytest.mark.parametrize("target", [{"automation_id": "a1"},
                                    {"entity_id": "switch.roomencore_a1"},
                                    {"entity_id": "button.roomencore_run_a1"}])
async def test_actions(hass: HomeAssistant, loaded, fake_server: FakeServer, target) -> None:
    await act(hass, "run_automation", **target)
    await act(hass, "set_automation_enabled", enabled=False, **target)
    assert calls(fake_server, "/api/v1/automations") == [
        ("POST", "/api/v1/automations/a1/run", None),
        ("PUT", "/api/v1/automations/a1/enabled", {"enabled": False})]


async def test_action_needs_one_target(hass: HomeAssistant, loaded) -> None:
    with pytest.raises(vol.Invalid):
        await act(hass, "run_automation")
    with pytest.raises(vol.Invalid):
        await act(hass, "run_automation", automation_id="a1",
                  entity_id="switch.roomencore_a1")
    assert hass.services.has_service(DOMAIN, "set_automation_enabled")


@pytest.mark.parametrize("target", [{"automation_id": "a1"},
                                    {"entity_id": "switch.roomencore_a1"},
                                    {"entity_id": "button.roomencore_run_a1"}])
async def test_duplicate_and_test(hass: HomeAssistant, loaded, fake_server: FakeServer,
                                  target) -> None:
    assert await act(hass, "duplicate_automation", **target) is None
    assert await act(hass, "test_automation", response=True, **target) == TESTED
    assert calls(fake_server, "/api/v1/automations") == [
        ("POST", "/api/v1/automations/a1/duplicate", None),
        ("POST", "/api/v1/automations/a1/test", None)]


async def test_away_switch(hass: HomeAssistant, loaded, fake_server: FakeServer) -> None:
    state = hass.states.get("switch.roomencore_away_mode")
    assert state.state == "off"
    assert state.attributes["friendly_name"] == "Away mode"
    await hass.services.async_call("switch", "turn_on",
                                   {"entity_id": "switch.roomencore_away_mode"}, blocking=True)
    assert calls(fake_server, "/api/v1/settings/away") == [
        ("PUT", "/api/v1/settings/away", {"enabled": True})]
    assert hass.states.get("switch.roomencore_away_mode").state == "on"


async def test_away_switch_follows_settings_changed(hass: HomeAssistant, loaded,
                                                    fake_server: FakeServer) -> None:
    fake_server.reply("GET", "/api/v1/settings", 200, {"away_mode": True})
    await fake_server.send({"type": "settings_changed"})
    await wait_for(lambda: hass.states.get("switch.roomencore_away_mode").state == "on")


async def test_away_switch_refetches_on_ws_open(hass: HomeAssistant, loaded,
                                                fake_server: FakeServer) -> None:
    fake_server.reply("GET", "/api/v1/settings", 200, {"away_mode": True})
    await fake_server.send({"type": "status", "status": "open"})
    await wait_for(lambda: hass.states.get("switch.roomencore_away_mode").state == "on")


async def test_away_switch_unknown_when_first_fetch_fails(hass: HomeAssistant,
                                                          fake_server: FakeServer) -> None:
    fake_server.state = household()
    fake_server.reply("GET", "/api/v1/scenes", 200, [])
    fake_server.reply("GET", "/api/v1/automations", 200, [WAKE])
    fake_server.reply("GET", "/api/v1/settings", 500, {"error": "boom"})
    entry = await setup(hass, fake_server)
    assert hass.states.get("switch.roomencore_away_mode").state == "unknown"
    await hass.config_entries.async_unload(entry.entry_id)
