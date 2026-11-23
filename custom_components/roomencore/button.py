"""One "run now" button per server automation."""

from __future__ import annotations

from typing import Any

from homeassistant.components.button import ButtonEntity
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import slugify

from . import RoomEncoreConfigEntry, RoomEncoreData
from .automations import track_automations
from .const import DOMAIN
from .rest import call, seg

PARALLEL_UPDATES = 0


async def async_setup_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry,
                            async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    await track_automations(hass, entry, async_add_entities,
                            lambda a: AutomationRunButton(entry.runtime_data, entry.entry_id, a),
                            "automation buttons")


class AutomationRunButton(ButtonEntity):
    _attr_should_poll = False

    def __init__(self, data: RoomEncoreData, entry_id: str, auto: dict[str, Any]) -> None:
        self._data = data
        self.automation_id: str = auto["id"]
        self._attr_unique_id = f"{entry_id}_automation_run_{self.automation_id}"
        self.entity_id = f"button.{DOMAIN}_run_{slugify(self.automation_id)}"
        self._attr_name = f"Run {auto.get('name') or self.automation_id}"

    @callback
    def update_automation(self, auto: dict[str, Any]) -> None:
        name = f"Run {auto.get('name') or self.automation_id}"
        if name != self._attr_name:
            self._attr_name = name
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

    async def async_press(self) -> None:
        await call(self._data.client, "POST", f"/automations/{seg(self.automation_id)}/run")
