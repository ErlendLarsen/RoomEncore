"""The RoomEncore integration: one config entry per RoomEncore server."""

from __future__ import annotations

import logging
import secrets
from collections.abc import Callable
from dataclasses import dataclass, field

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EVENT_HOMEASSISTANT_STOP, Platform
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryError, ConfigEntryNotReady
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType

from .art_view import ArtView
from .client import CannotConnect, InvalidAuth, RoomEncoreClient
from .const import CONF_TOKEN, CONF_URL, DOMAIN, ISSUE_SERVER_TOO_OLD, MIN_SERVER
from .frontend import async_setup_frontend
from .services import async_setup_services
from .version import is_older
from .websocket import async_setup_websocket

_LOGGER = logging.getLogger(__name__)

Listener = Callable[[dict], None]
PLATFORMS = [Platform.MEDIA_PLAYER, Platform.SCENE]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


@dataclass
class RoomEncoreData:
    client: RoomEncoreClient
    state: dict
    listeners: set[Listener] = field(default_factory=set)
    connected: bool = True  # the WebSocket is open (setup just read the state over REST)
    # Unlocks /api/roomencore/art for the card. Memory only, new on every setup.
    art_key: str = field(default_factory=lambda: secrets.token_urlsafe(32), repr=False)


type RoomEncoreConfigEntry = ConfigEntry[RoomEncoreData]


def too_old_issue_id(entry: ConfigEntry) -> str:
    """One repair issue per server, so a healthy server never clears another's."""
    return f"{ISSUE_SERVER_TOO_OLD}_{entry.entry_id}"


def raise_if_too_old(hass: HomeAssistant, entry: ConfigEntry, version: str) -> None:
    if is_older(version, MIN_SERVER):
        # NotReady, not False: HA keeps retrying, so updating the add-on fixes it unaided.
        ir.async_create_issue(
            hass, DOMAIN, too_old_issue_id(entry), is_fixable=False,
            severity=ir.IssueSeverity.ERROR, translation_key=ISSUE_SERVER_TOO_OLD,
            translation_placeholders={"version": version, "minimum": MIN_SERVER})
        raise ConfigEntryNotReady(f"RoomEncore server {version} is older than {MIN_SERVER}")


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Actions, card commands and views are registered once per HA; each call picks its
    server."""
    async_setup_services(hass)
    async_setup_websocket(hass)
    hass.http.register_view(ArtView())
    await async_setup_frontend(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry) -> bool:
    client = RoomEncoreClient(async_get_clientsession(hass), entry.data[CONF_URL],
                              entry.data[CONF_TOKEN])
    try:
        raise_if_too_old(hass, entry, str((await client.health()).get("version", "0")))
        state = await client.get_state()
    except InvalidAuth as exc:
        raise ConfigEntryError("RoomEncore server refused the token") from exc
    except CannotConnect as exc:
        raise ConfigEntryNotReady("RoomEncore server is unreachable") from exc
    ir.async_delete_issue(hass, DOMAIN, too_old_issue_id(entry))

    data = RoomEncoreData(client, state)
    entry.runtime_data = data

    async def check_version() -> None:
        """The server may have been swapped for an older one while we were away."""
        try:
            raise_if_too_old(hass, entry, str((await client.health()).get("version", "0")))
        except CannotConnect:
            return
        except ConfigEntryNotReady:
            hass.config_entries.async_schedule_reload(entry.entry_id)  # setup fails, retries

    @callback
    def on_message(message: dict) -> None:
        if message.get("type") == "state" and isinstance(message.get("state"), dict):
            data.state = message["state"]
        elif message.get("type") == "status":
            data.connected = message.get("status") == "open"
            if data.connected:
                entry.async_create_background_task(hass, check_version(),
                                                   "roomencore version check")
        for listener in list(data.listeners):
            try:
                listener(message)
            except Exception:  # one bad subscriber must not stop the connection
                _LOGGER.exception("RoomEncore listener failed")

    stop = client.listen(on_message)
    entry.async_on_unload(stop)
    entry.async_on_unload(
        hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, lambda _event: stop()))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry) -> None:
    ir.async_delete_issue(hass, DOMAIN, too_old_issue_id(entry))
