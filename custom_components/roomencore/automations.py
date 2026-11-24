"""Keeps one entity per server automation, refetched on `automations_changed`, after a run and on
reconnect. Shared by the switch (enabled) and button (run now) platforms."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity import Entity
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import RoomEncoreConfigEntry
from .rest import call

_LOGGER = logging.getLogger(__name__)
REFETCH = {"automations_changed", "automation_ran"}


async def track_automations(hass: HomeAssistant, entry: RoomEncoreConfigEntry,
                            add: AddConfigEntryEntitiesCallback,
                            make: Callable[[dict[str, Any]], Entity], name: str) -> None:
    """`make` builds an entity with `automation_id` and `update_automation(dict)`."""
    data = entry.runtime_data
    shown: dict[str, Any] = {}
    lock = asyncio.Lock()
    failing = False

    async def refresh() -> None:
        nonlocal failing
        async with lock:
            try:
                listed = await call(data.client, "GET", "/automations")
            except HomeAssistantError as exc:
                _LOGGER.log(logging.DEBUG if failing else logging.WARNING,
                            "RoomEncore automations fetch failed: %s", exc)
                failing = True
                return
            failing = False
            autos = {a["id"]: a for a in (listed if isinstance(listed, list) else [])
                     if isinstance(a, dict) and isinstance(a.get("id"), str)}
            registry = er.async_get(hass)
            for aid in [aid for aid in shown if aid not in autos]:
                entity = shown.pop(aid)
                if entity.registry_entry is not None:
                    registry.async_remove(entity.entity_id)
                else:
                    await entity.async_remove()
            for aid, auto in autos.items():
                if aid in shown:
                    shown[aid].update_automation(auto)
            new = [make(a) for aid, a in autos.items() if aid not in shown]
            shown.update((e.automation_id, e) for e in new)
            if new:
                add(new)

    @callback
    def on_message(message: dict) -> None:
        kind = message.get("type")
        if kind in REFETCH or (kind == "status" and message.get("status") == "open"):
            entry.async_create_background_task(hass, refresh(), f"roomencore {name}")

    await refresh()
    data.listeners.add(on_message)
    entry.async_on_unload(lambda: data.listeners.discard(on_message))
