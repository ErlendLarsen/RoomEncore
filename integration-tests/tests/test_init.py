from __future__ import annotations

from unittest.mock import patch

from homeassistant.config_entries import SOURCE_HASSIO, ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.service_info.hassio import HassioServiceInfo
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
    issue_id = f"server_too_old_{entry.entry_id}"
    issue = ir.async_get(hass).async_get_issue(DOMAIN, issue_id)
    assert issue is not None
    assert issue.translation_key == "server_too_old"
    assert issue.translation_placeholders == {"version": "0.3.0", "minimum": "0.24.0"}

    fake_server.version = "0.24.0"
    await hass.config_entries.async_reload(entry.entry_id)
    assert entry.state is ConfigEntryState.LOADED
    assert ir.async_get(hass).async_get_issue(DOMAIN, issue_id) is None


async def test_repair_issue_is_per_entry(hass: HomeAssistant, fake_server: FakeServer) -> None:
    fake_server.version = "0.3.0"
    old = make_entry(hass, fake_server)
    assert not await hass.config_entries.async_setup(old.entry_id)
    issue_id = f"server_too_old_{old.entry_id}"

    healthy_server = FakeServer()
    await healthy_server.start()
    try:
        healthy = make_entry(hass, healthy_server)
        assert await hass.config_entries.async_setup(healthy.entry_id)
        assert ir.async_get(hass).async_get_issue(DOMAIN, issue_id) is not None
        assert await hass.config_entries.async_unload(healthy.entry_id)
    finally:
        await healthy_server.close()

    assert await hass.config_entries.async_remove(old.entry_id)
    assert ir.async_get(hass).async_get_issue(DOMAIN, issue_id) is None


async def test_bad_token_fails_setup(hass: HomeAssistant, fake_server: FakeServer) -> None:
    entry = make_entry(hass, fake_server, token="wrong")
    assert not await hass.config_entries.async_setup(entry.entry_id)
    assert entry.state is ConfigEntryState.SETUP_ERROR


async def test_discovery_with_new_token_heals_failed_entry(
        hass: HomeAssistant, fake_server: FakeServer) -> None:
    entry = make_entry(hass, fake_server, token="wrong")
    assert not await hass.config_entries.async_setup(entry.entry_id)
    assert entry.state is ConfigEntryState.SETUP_ERROR

    info = HassioServiceInfo(
        config={"host": "127.0.0.1", "port": fake_server.port, "token": fake_server.token},
        name="RoomEncore", slug="roomencore", uuid="1234")
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_HASSIO}, data=info)
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "already_configured"
    await hass.async_block_till_done()
    assert entry.data["token"] == fake_server.token
    assert entry.state is ConfigEntryState.LOADED
    assert await hass.config_entries.async_unload(entry.entry_id)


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


async def test_client_session_verifies_ssl_by_default(
        hass: HomeAssistant, fake_server: FakeServer) -> None:
    entry = make_entry(hass, fake_server)
    with patch("custom_components.roomencore.async_get_clientsession",
               wraps=async_get_clientsession) as get_session:
        assert await hass.config_entries.async_setup(entry.entry_id)
    get_session.assert_called_once_with(hass, verify_ssl=True)
    assert await hass.config_entries.async_unload(entry.entry_id)


async def test_client_session_skips_verification_for_discovered_https(
        hass: HomeAssistant, fake_server: FakeServer) -> None:
    entry = MockConfigEntry(domain=DOMAIN, unique_id=f"127.0.0.1:{fake_server.port}",
                            data={"url": fake_server.url, "token": fake_server.token,
                                  "verify_ssl": False})
    entry.add_to_hass(hass)
    with patch("custom_components.roomencore.async_get_clientsession",
               wraps=async_get_clientsession) as get_session:
        assert await hass.config_entries.async_setup(entry.entry_id)
    get_session.assert_called_once_with(hass, verify_ssl=False)
    assert await hass.config_entries.async_unload(entry.entry_id)
