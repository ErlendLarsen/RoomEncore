"""One switch per server automation (on means enabled), away mode and the party."""

from __future__ import annotations

import logging
from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import slugify

from . import RoomEncoreConfigEntry, RoomEncoreData
from .automations import track_automations
from .const import DOMAIN
from .party_switch import PartySwitch
from .rest import call, seg

PARALLEL_UPDATES = 0
_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry,
                            async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    async_add_entities([AwayModeSwitch(entry, entry.runtime_data),
                        PartySwitch(entry, entry.runtime_data)])
    await track_automations(hass, entry, async_add_entities,
                            lambda a: AutomationSwitch(entry.runtime_data, entry.entry_id, a),
                            "automation switches")


class AutomationSwitch(SwitchEntity):
    _attr_should_poll = False

    def __init__(self, data: RoomEncoreData, entry_id: str, auto: dict[str, Any]) -> None:
        self._data = data
        self.automation_id: str = auto["id"]
        self._attr_unique_id = f"{entry_id}_automation_{self.automation_id}"
        self.entity_id = f"switch.{DOMAIN}_{slugify(self.automation_id)}"
        self._apply(auto)

    def _apply(self, auto: dict[str, Any]) -> None:
        self._attr_name = auto.get("name") or self.automation_id
        self._attr_is_on = bool(auto.get("enabled"))
        last = auto.get("last_run")
        self._attr_extra_state_attributes = {"automation_id": self.automation_id,
                                             "last_run": last if isinstance(last, dict) else None}

    @callback
    def update_automation(self, auto: dict[str, Any]) -> None:
        self._apply(auto)
        if self.hass is not None:
            self.async_write_ha_state()

    @property
    def available(self) -> bool:
        return self._data.connected

    async def async_added_to_hass(self) -> None:
        self._data.listeners.add(self._on_message)
        self.async_on_remove(lambda: self._data.listeners.discard(self._on_message))

    @callback
    def _on_message(self, message: dict) -> None:
        if message.get("type") == "status":
            self.async_write_ha_state()

    async def _set(self, enabled: bool) -> None:
        reply = await call(self._data.client, "PUT",
                           f"/automations/{seg(self.automation_id)}/enabled", {"enabled": enabled})
        self.update_automation(reply if isinstance(reply, dict) and "id" in reply
                               else {"id": self.automation_id, "name": self._attr_name,
                                     "enabled": enabled})

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self._set(True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._set(False)


class AwayModeSwitch(SwitchEntity):
    """On means away mode is on in the server's settings."""

    _attr_should_poll = False
    _attr_name = "Away mode"
    _attr_icon = "mdi:home-export-outline"
    _attr_is_on = None  # unknown until the first successful read

    def __init__(self, entry: RoomEncoreConfigEntry, data: RoomEncoreData) -> None:
        self._entry = entry
        self._data = data
        self._attr_unique_id = f"{entry.entry_id}_away_mode"
        self.entity_id = f"switch.{DOMAIN}_away_mode"

    @property
    def available(self) -> bool:
        return self._data.connected

    async def async_added_to_hass(self) -> None:
        self._data.listeners.add(self._on_message)
        self.async_on_remove(lambda: self._data.listeners.discard(self._on_message))
        await self._refresh()

    @callback
    def _on_message(self, message: dict) -> None:
        kind = message.get("type")
        if kind == "settings_changed" or (kind == "status" and message.get("status") == "open"):
            self._entry.async_create_background_task(self.hass, self._refresh(),
                                                     "roomencore away mode")
        elif kind == "status":
            self.async_write_ha_state()

    def _apply(self, settings: Any) -> None:
        if isinstance(settings, dict) and "away_mode" in settings:
            self._attr_is_on = bool(settings["away_mode"])

    async def _refresh(self) -> None:
        try:
            self._apply(await call(self._data.client, "GET", "/settings"))
        except HomeAssistantError as exc:
            _LOGGER.debug("RoomEncore settings fetch failed: %s", exc)
        self.async_write_ha_state()

    async def _set(self, enabled: bool) -> None:
        reply = await call(self._data.client, "PUT", "/settings/away", {"enabled": enabled})
        self._apply(reply if isinstance(reply, dict) and "away_mode" in reply
                    else {"away_mode": enabled})
        self.async_write_ha_state()

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self._set(True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._set(False)
