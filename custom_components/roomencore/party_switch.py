"""The party switch: on means a party is running. Turning it on starts one with the last
settings it saw (kept across restarts), else in the first speaker with the first provider that
can search. Turning it off ends the party."""

from __future__ import annotations

import logging
from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.core import callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.restore_state import ExtraStoredData, RestoreEntity

from . import RoomEncoreConfigEntry, RoomEncoreData
from .const import DOMAIN
from .rest import call

_LOGGER = logging.getLogger(__name__)
SETTINGS = ("group_id", "service", "approval", "max_waiting", "max_total")


class PartySettings(ExtraStoredData):
    def __init__(self, settings: dict[str, Any]) -> None:
        self.settings = settings

    def as_dict(self) -> dict[str, Any]:
        return dict(self.settings)


class PartySwitch(SwitchEntity, RestoreEntity):
    _attr_should_poll = False
    _attr_name = "Party"
    _attr_icon = "mdi:party-popper"
    _attr_is_on = None  # unknown until the first successful read

    def __init__(self, entry: RoomEncoreConfigEntry, data: RoomEncoreData) -> None:
        self._entry = entry
        self._data = data
        self._settings: dict[str, Any] = {}
        self._attr_unique_id = f"{entry.entry_id}_party"
        self.entity_id = f"switch.{DOMAIN}_party"
        self._attr_extra_state_attributes = {"join_url": None, "pending": 0, "guests": 0}

    @property
    def available(self) -> bool:
        return self._data.connected

    @property
    def extra_restore_state_data(self) -> PartySettings | None:
        return PartySettings(self._settings) if self._settings else None

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last = await self.async_get_last_extra_data()
        if last is not None:
            saved = last.as_dict()
            if saved.get("group_id") and saved.get("service"):
                self._settings = {k: saved[k] for k in SETTINGS if k in saved}
        self._data.listeners.add(self._on_message)
        self.async_on_remove(lambda: self._data.listeners.discard(self._on_message))
        await self._refresh()

    @callback
    def _on_message(self, message: dict) -> None:
        kind = message.get("type")
        if kind == "party_changed" or (kind == "status" and message.get("status") == "open"):
            self._entry.async_create_background_task(self.hass, self._refresh(),
                                                     "roomencore party")
        elif kind == "status":
            self.async_write_ha_state()

    def _apply(self, party: Any) -> None:
        if not isinstance(party, dict) or "active" not in party:
            return
        self._attr_is_on = bool(party["active"])
        if not self._attr_is_on:
            self._attr_extra_state_attributes = {"join_url": None, "pending": 0, "guests": 0}
            return
        self._settings = {k: party.get(k) for k in SETTINGS}
        requests = party.get("requests") or []
        self._attr_extra_state_attributes = {
            "join_url": party.get("join_url"),
            "pending": sum(1 for r in requests if r.get("status") == "pending"),
            "guests": len(party.get("guests") or []),
        }

    async def _refresh(self) -> None:
        try:
            self._apply(await call(self._data.client, "GET", "/party"))
        except HomeAssistantError as exc:
            _LOGGER.debug("RoomEncore party fetch failed: %s", exc)
        self.async_write_ha_state()

    async def _start_body(self) -> dict[str, Any]:
        groups = (self._data.state or {}).get("groups") or {}
        body = dict(self._settings)
        if body.get("group_id") not in groups:  # coordinators change when speakers regroup
            if not groups:
                raise HomeAssistantError("No RoomEncore speaker to start a party in")
            body["group_id"] = next(iter(groups))
        if not body.get("service"):
            providers = await call(self._data.client, "GET", "/music/providers")
            service = next((p["id"] for p in providers or []
                            if p.get("status") != "not_connected" and "service_id" not in p
                            and "search" in (p.get("capabilities") or [])), None)
            if service is None:
                raise HomeAssistantError("No connected music service can search for guests")
            body["service"] = service
        return body

    async def async_turn_on(self, **kwargs: Any) -> None:
        self._apply(await call(self._data.client, "PUT", "/party", await self._start_body()))
        self.async_write_ha_state()

    async def async_turn_off(self, **kwargs: Any) -> None:
        await call(self._data.client, "DELETE", "/party")
        self._apply({"active": False})
        self.async_write_ha_state()
