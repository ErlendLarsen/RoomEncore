"""The RoomEncore integration: one config entry per RoomEncore server."""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, field

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryError, ConfigEntryNotReady
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .client import CannotConnect, InvalidAuth, RoomEncoreClient
from .const import CONF_TOKEN, CONF_URL, DOMAIN, ISSUE_SERVER_TOO_OLD, MIN_SERVER
from .version import is_older

_LOGGER = logging.getLogger(__name__)

Listener = Callable[[dict], None]


@dataclass
class RoomEncoreData:
    client: RoomEncoreClient
    state: dict
    listeners: set[Listener] = field(default_factory=set)


type RoomEncoreConfigEntry = ConfigEntry[RoomEncoreData]


def too_old_issue_id(entry: ConfigEntry) -> str:
    """One repair issue per server, so a healthy server never clears another's."""
    return f"{ISSUE_SERVER_TOO_OLD}_{entry.entry_id}"


async def async_setup_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry) -> bool:
    client = RoomEncoreClient(async_get_clientsession(hass), entry.data[CONF_URL],
                              entry.data[CONF_TOKEN])
    try:
        version = str((await client.health()).get("version", "0"))
        if is_older(version, MIN_SERVER):
            # NotReady, not False: HA keeps retrying, so updating the add-on fixes it unaided.
            ir.async_create_issue(
                hass, DOMAIN, too_old_issue_id(entry), is_fixable=False,
                severity=ir.IssueSeverity.ERROR, translation_key=ISSUE_SERVER_TOO_OLD,
                translation_placeholders={"version": version, "minimum": MIN_SERVER})
            raise ConfigEntryNotReady(f"RoomEncore server {version} is older than {MIN_SERVER}")
        state = await client.get_state()
    except InvalidAuth as exc:
        raise ConfigEntryError("RoomEncore server refused the token") from exc
    except CannotConnect as exc:
        raise ConfigEntryNotReady("RoomEncore server is unreachable") from exc
    ir.async_delete_issue(hass, DOMAIN, too_old_issue_id(entry))

    data = RoomEncoreData(client, state)
    entry.runtime_data = data

    @callback
    def on_message(message: dict) -> None:
        if message.get("type") == "state" and isinstance(message.get("state"), dict):
            data.state = message["state"]
        for listener in list(data.listeners):
            try:
                listener(message)
            except Exception:  # one bad subscriber must not stop the connection
                _LOGGER.exception("RoomEncore listener failed")

    stop = client.listen(on_message)
    entry.async_on_unload(stop)
    entry.async_on_unload(
        hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, lambda _event: stop()))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry) -> bool:
    return True


async def async_remove_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry) -> None:
    ir.async_delete_issue(hass, DOMAIN, too_old_issue_id(entry))
