from __future__ import annotations

from collections.abc import Iterator
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from homeassistant.config_entries import SOURCE_HASSIO, SOURCE_USER
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers.service_info.hassio import HassioServiceInfo
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.roomencore.const import DOMAIN
from tests.fake_server import FakeServer


@pytest.fixture(autouse=True)
def no_setup() -> Iterator[AsyncMock]:
    """Flow tests only check the flow; setup is covered in test_init."""
    with patch("custom_components.roomencore.async_setup_entry", return_value=True) as m:
        yield m


async def start_user(hass: HomeAssistant) -> str:
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    assert result["type"] is FlowResultType.FORM
    assert result["step_id"] == "user"
    return result["flow_id"]


async def test_user_flow_creates_entry(hass: HomeAssistant, fake_server: FakeServer) -> None:
    flow_id = await start_user(hass)
    result = await hass.config_entries.flow.async_configure(
        flow_id, {"url": fake_server.url + "/", "token": fake_server.token})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["data"] == {"url": fake_server.url, "token": fake_server.token}
    assert result["title"] == f"RoomEncore (127.0.0.1:{fake_server.port})"
    assert fake_server.token not in result["title"]
    assert result["result"].unique_id == f"127.0.0.1:{fake_server.port}"


async def test_user_flow_bad_token(hass: HomeAssistant, fake_server: FakeServer) -> None:
    flow_id = await start_user(hass)
    result = await hass.config_entries.flow.async_configure(
        flow_id, {"url": fake_server.url, "token": "wrong"})
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {"base": "invalid_auth"}


async def test_user_flow_unreachable(hass: HomeAssistant, fake_server: FakeServer) -> None:
    url = fake_server.url
    await fake_server.close()
    flow_id = await start_user(hass)
    result = await hass.config_entries.flow.async_configure(flow_id, {"url": url, "token": "t"})
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {"base": "cannot_connect"}


async def test_user_flow_invalid_url(hass: HomeAssistant) -> None:
    flow_id = await start_user(hass)
    result = await hass.config_entries.flow.async_configure(
        flow_id, {"url": "not a url", "token": "t"})
    assert result["errors"] == {"base": "invalid_url"}


async def test_user_flow_duplicate_aborts(hass: HomeAssistant, fake_server: FakeServer) -> None:
    MockConfigEntry(domain=DOMAIN, unique_id=f"127.0.0.1:{fake_server.port}",
                    data={"url": fake_server.url, "token": "x"}).add_to_hass(hass)
    flow_id = await start_user(hass)
    result = await hass.config_entries.flow.async_configure(
        flow_id, {"url": fake_server.url, "token": fake_server.token})
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "already_configured"


def discovery(server: FakeServer, token: str | None = None,
              ssl: bool | None = None) -> HassioServiceInfo:
    config = {"host": "127.0.0.1", "port": server.port, "token": token or server.token}
    if ssl is not None:
        config["ssl"] = ssl
    return HassioServiceInfo(config=config, name="RoomEncore", slug="roomencore", uuid="1234")


async def test_hassio_discovery_confirm(hass: HomeAssistant, fake_server: FakeServer) -> None:
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_HASSIO}, data=discovery(fake_server))
    assert result["type"] is FlowResultType.FORM
    assert result["step_id"] == "hassio_confirm"
    assert result["data_schema"] is None or not result["data_schema"].schema
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["data"] == {"url": fake_server.url, "token": fake_server.token}
    assert result["result"].unique_id == f"127.0.0.1:{fake_server.port}"


async def test_hassio_discovery_updates_known_entry(
        hass: HomeAssistant, fake_server: FakeServer) -> None:
    entry = MockConfigEntry(domain=DOMAIN, unique_id=f"127.0.0.1:{fake_server.port}",
                            data={"url": fake_server.url, "token": "old"})
    entry.add_to_hass(hass)
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_HASSIO}, data=discovery(fake_server, "new"))
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "already_configured"
    assert entry.data == {"url": fake_server.url, "token": "new"}


async def test_hassio_discovery_ssl_uses_https_without_verification(
        hass: HomeAssistant, fake_server: FakeServer) -> None:
    session = MagicMock(name="session")
    with patch("custom_components.roomencore.config_flow.async_get_clientsession",
               return_value=session) as get_session, \
            patch("custom_components.roomencore.config_flow.RoomEncoreClient") as client:
        client.return_value.get_state = AsyncMock(return_value={})
        result = await hass.config_entries.flow.async_init(
            DOMAIN, context={"source": SOURCE_HASSIO}, data=discovery(fake_server, ssl=True))
        result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    https = f"https://127.0.0.1:{fake_server.port}"
    assert result["data"] == {"url": https, "token": fake_server.token, "verify_ssl": False}
    get_session.assert_called_once_with(hass, verify_ssl=False)
    assert client.call_args.args == (session, https, fake_server.token)


async def test_hassio_discovery_ssl_false_stays_http(
        hass: HomeAssistant, fake_server: FakeServer) -> None:
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_HASSIO}, data=discovery(fake_server, ssl=False))
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["data"] == {"url": fake_server.url, "token": fake_server.token}


async def test_hassio_discovery_ssl_change_updates_known_entry(
        hass: HomeAssistant, fake_server: FakeServer) -> None:
    entry = MockConfigEntry(domain=DOMAIN, unique_id=f"127.0.0.1:{fake_server.port}",
                            data={"url": fake_server.url, "token": fake_server.token})
    entry.add_to_hass(hass)
    https = f"https://127.0.0.1:{fake_server.port}"
    with patch("custom_components.roomencore.async_unload_entry", return_value=True):
        result = await hass.config_entries.flow.async_init(
            DOMAIN, context={"source": SOURCE_HASSIO}, data=discovery(fake_server, ssl=True))
        await hass.async_block_till_done()
        assert result["reason"] == "already_configured"
        assert entry.data == {"url": https, "token": fake_server.token, "verify_ssl": False}
        result = await hass.config_entries.flow.async_init(
            DOMAIN, context={"source": SOURCE_HASSIO}, data=discovery(fake_server, ssl=False))
        await hass.async_block_till_done()
        assert result["reason"] == "already_configured"
        assert entry.data == {"url": fake_server.url, "token": fake_server.token}
