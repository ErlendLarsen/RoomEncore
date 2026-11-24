"""The RoomEncore integration: one config entry per RoomEncore server."""

from __future__ import annotations

import logging
import secrets
from collections.abc import Callable
from dataclasses import dataclass, field

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EVENT_HOMEASSISTANT_STOP, Platform
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryError, ConfigEntryNotReady, HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType

from .art_view import ArtView
from .client import CannotConnect, InvalidAuth, RoomEncoreClient
from .const import CONF_TOKEN, CONF_URL, CONF_VERIFY_SSL, DOMAIN, ISSUE_SERVER_TOO_OLD, MIN_SERVER
from .frontend import async_setup_frontend
from .rest import call
from .services import async_setup_services
from .version import is_older
from .websocket import async_setup_websocket

_LOGGER = logging.getLogger(__name__)

Listener = Callable[[dict], None]
PLATFORMS = [Platform.BUTTON, Platform.MEDIA_PLAYER, Platform.SCENE, Platform.SWITCH]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
# Server messages re-fired on the HA bus as roomencore_<type>, for HA automations.
BUS_EVENTS = ("automation_ran", "source_changed", "track_changed", "playlist_changed")


def bus_event(message: dict) -> tuple[str, dict] | None:
    if message.get("type") not in BUS_EVENTS:
        return None
    return f"roomencore_{message['type']}", {k: v for k, v in message.items() if k != "type"}


@dataclass
class RoomEncoreData:
    client: RoomEncoreClient
    state: dict
    listeners: set[Listener] = field(default_factory=set)
    connected: bool = True  # the WebSocket is open (setup just read the state over REST)
    art_key: str = field(default="", repr=False)


@dataclass
class Kept:
    """What outlives a reload (automatic on token rotation or a too-old server), so an open
    card keeps its subscription and art key. Memory only, in hass.data, per entry."""
    listeners: set[Listener] = field(default_factory=set)
    # Unlocks /api/roomencore/art for the card. Random per entry, made once.
    art_key: str = field(default_factory=lambda: secrets.token_urlsafe(32), repr=False)
    owner: RoomEncoreData | None = field(default=None, repr=False)  # the live setup


def kept(hass: HomeAssistant, entry_id: str) -> Kept:
    return hass.data.setdefault(DOMAIN, {}).setdefault(entry_id, Kept())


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
    session = async_get_clientsession(hass, verify_ssl=entry.data.get(CONF_VERIFY_SSL, True))
    client = RoomEncoreClient(session, entry.data[CONF_URL], entry.data[CONF_TOKEN])
    try:
        raise_if_too_old(hass, entry, str((await client.health()).get("version", "0")))
        state = await client.get_state()
    except InvalidAuth as exc:
        raise ConfigEntryError("RoomEncore server refused the token") from exc
    except CannotConnect as exc:
        raise ConfigEntryNotReady("RoomEncore server is unreachable") from exc
    ir.async_delete_issue(hass, DOMAIN, too_old_issue_id(entry))

    keep = kept(hass, entry.entry_id)
    data = RoomEncoreData(client, state, listeners=keep.listeners, art_key=keep.art_key)
    keep.owner = data
    entry.runtime_data = data

    async def check_version() -> None:
        """The server may have been swapped for an older one while we were away."""
        try:
            raise_if_too_old(hass, entry, str((await client.health()).get("version", "0")))
        except CannotConnect:
            return
        except ConfigEntryNotReady:
            hass.config_entries.async_schedule_reload(entry.entry_id)  # setup fails, retries

    async def push_location() -> None:
        """Offer HA's home location; the server keeps a manual or device one over it."""
        if hass.config.latitude is None or hass.config.longitude is None:
            return
        try:
            await call(client, "PUT", "/settings/location",
                       {"lat": hass.config.latitude, "lon": hass.config.longitude,
                        "tz": hass.config.time_zone, "source": "ha"})
        except HomeAssistantError as exc:  # older server or refused: automations just lack it
            _LOGGER.debug("RoomEncore location not sent: %s", exc)

    @callback
    def on_message(message: dict) -> None:
        if keep.owner is not data:  # unloaded: a late "closed" must not follow the new "open"
            return
        if event := bus_event(message):
            hass.bus.async_fire(event[0], {**event[1], "config_entry_id": entry.entry_id})
        if message.get("type") == "state" and isinstance(message.get("state"), dict):
            data.state = message["state"]
        elif message.get("type") == "status":
            data.connected = message.get("status") == "open"
            if data.connected:
                entry.async_create_background_task(hass, check_version(),
                                                   "roomencore version check")
                entry.async_create_background_task(hass, push_location(),
                                                   "roomencore location")
        notify(data.listeners, message)

    stop = client.listen(on_message)
    entry.async_on_unload(stop)
    entry.async_on_unload(
        hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, lambda _event: stop()))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_create_background_task(hass, push_location(), "roomencore location")
    return True


def notify(listeners: set[Listener], message: dict) -> None:
    for listener in list(listeners):
        try:
            listener(message)
        except Exception:  # one bad subscriber must not stop the connection
            _LOGGER.exception("RoomEncore listener failed")


async def async_unload_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry) -> bool:
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    keep, data = kept(hass, entry.entry_id), entry.runtime_data
    if keep.owner is data:
        keep.owner = None
        data.connected = False
        notify(data.listeners, {"type": "status", "status": "closed"})
    return True


async def async_remove_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry) -> None:
    ir.async_delete_issue(hass, DOMAIN, too_old_issue_id(entry))
    hass.data.get(DOMAIN, {}).pop(entry.entry_id, None)
