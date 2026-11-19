from __future__ import annotations

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.roomencore.const import DOMAIN
from tests.conftest import wait_for
from tests.fake_server import FakeServer


def make_entry(hass: HomeAssistant, server: FakeServer, token: str | None = None):
    entry = MockConfigEntry(domain=DOMAIN, unique_id=f"127.0.0.1:{server.port}",
                            data={"url": server.url, "token": token or server.token})
    entry.add_to_hass(hass)
    return entry


async def test_setup_loads_state_and_listens(hass: HomeAssistant, fake_server: FakeServer) -> None:
    entry = make_entry(hass, fake_server)
    assert await hass.config_entries.async_setup(entry.entry_id)
    assert entry.state is ConfigEntryState.LOADED
    data = entry.runtime_data
    assert data.state == fake_server.state

    seen: list[dict] = []
    data.listeners.add(seen.append)
    await wait_for(lambda: fake_server.ws_connects == 1)
    fake_server.state = {**fake_server.state, "version": 2}
    await fake_server.send({"type": "state", "state": fake_server.state})
    await wait_for(lambda: data.state == fake_server.state)
    assert seen[-1] == {"type": "state", "state": fake_server.state}

    assert await hass.config_entries.async_unload(entry.entry_id)
    assert entry.state is ConfigEntryState.NOT_LOADED


async def test_old_server_raises_repair(hass: HomeAssistant, fake_server: FakeServer) -> None:
    fake_server.version = "0.3.0"
    entry = make_entry(hass, fake_server)
    assert not await hass.config_entries.async_setup(entry.entry_id)
    assert entry.state is ConfigEntryState.SETUP_RETRY
    issue = ir.async_get(hass).async_get_issue(DOMAIN, "server_too_old")
    assert issue is not None
    assert issue.translation_placeholders == {"version": "0.3.0", "minimum": "0.4.0"}

    fake_server.version = "0.4.0"
    await hass.config_entries.async_reload(entry.entry_id)
    assert entry.state is ConfigEntryState.LOADED
    assert ir.async_get(hass).async_get_issue(DOMAIN, "server_too_old") is None


async def test_bad_token_fails_setup(hass: HomeAssistant, fake_server: FakeServer) -> None:
    entry = make_entry(hass, fake_server, token="wrong")
    assert not await hass.config_entries.async_setup(entry.entry_id)
    assert entry.state is ConfigEntryState.SETUP_ERROR


async def test_failing_listener_does_not_stop_others(
        hass: HomeAssistant, fake_server: FakeServer) -> None:
    entry = make_entry(hass, fake_server)
    assert await hass.config_entries.async_setup(entry.entry_id)
    seen: list[dict] = []

    def broken(message: dict) -> None:
        raise RuntimeError("boom")

    entry.runtime_data.listeners.update({broken, seen.append})
    await wait_for(lambda: fake_server.ws_connects == 1)
    await fake_server.send({"type": "scenes_changed"})
    await fake_server.send({"type": "queue_changed"})
    events = {"scenes_changed", "queue_changed"}
    await wait_for(lambda: [m["type"] for m in seen if m["type"] in events] == [
        "scenes_changed", "queue_changed"])
    assert await hass.config_entries.async_unload(entry.entry_id)


async def test_unreachable_retries(hass: HomeAssistant, fake_server: FakeServer) -> None:
    entry = make_entry(hass, fake_server)
    await fake_server.close()
    assert not await hass.config_entries.async_setup(entry.entry_id)
    assert entry.state is ConfigEntryState.SETUP_RETRY
