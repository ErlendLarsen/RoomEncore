"""One scene entity per server scene, refetched on `scenes_changed` and on reconnect."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from homeassistant.components.scene import Scene
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import slugify

from . import RoomEncoreConfigEntry, RoomEncoreData
from .const import DOMAIN
from .rest import call, seg

_LOGGER = logging.getLogger(__name__)
PARALLEL_UPDATES = 0


def scene_unique_id(entry_id: str, scene_id: str) -> str:
    """Scene ids are only unique per server, so the entry is part of the unique id."""
    return f"{entry_id}_scene_{scene_id}"


async def async_setup_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry,
                            async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    data = entry.runtime_data
    shown: dict[str, RoomEncoreScene] = {}
    lock = asyncio.Lock()  # one refetch at a time, so a scene is never added twice
    failing = False  # warn once per outage, not on every refetch

    async def refresh() -> None:
        nonlocal failing
        async with lock:
            try:
                listed = await call(data.client, "GET", "/scenes")
            except HomeAssistantError as exc:  # message is the server's detail, never the token
                _LOGGER.log(logging.DEBUG if failing else logging.WARNING,
                            "RoomEncore scenes fetch failed: %s", exc)
                failing = True
                return
            failing = False
            scenes = {s["id"]: s for s in (listed if isinstance(listed, list) else [])
                      if isinstance(s, dict) and isinstance(s.get("id"), str)}
            registry = er.async_get(hass)
            for sid in [sid for sid in shown if sid not in scenes]:
                entity = shown.pop(sid)
                if entity.registry_entry is not None:
                    registry.async_remove(entity.entity_id)  # also removes the entity
                else:
                    await entity.async_remove()
            for sid, scene in scenes.items():
                if sid in shown:
                    shown[sid].update_scene(scene)
            new = [RoomEncoreScene(data, entry.entry_id, s)
                   for sid, s in scenes.items() if sid not in shown]
            shown.update((e.scene_id, e) for e in new)
            if new:
                async_add_entities(new)

    @callback
    def on_message(message: dict) -> None:
        kind = message.get("type")
        if kind == "scenes_changed" or (kind == "status" and message.get("status") == "open"):
            entry.async_create_background_task(hass, refresh(), "roomencore scenes")

    await refresh()
    data.listeners.add(on_message)
    entry.async_on_unload(lambda: data.listeners.discard(on_message))


class RoomEncoreScene(Scene):
    _attr_should_poll = False

    def __init__(self, data: RoomEncoreData, entry_id: str, scene: dict[str, Any]) -> None:
        self._data = data
        self.scene_id: str = scene["id"]
        self._attr_name = scene.get("name") or self.scene_id
        self._attr_unique_id = scene_unique_id(entry_id, self.scene_id)
        self.entity_id = f"scene.{DOMAIN}_{slugify(self.scene_id)}"

    @callback
    def update_scene(self, scene: dict[str, Any]) -> None:
        name = scene.get("name") or self.scene_id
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

    async def async_activate(self, **kwargs: Any) -> None:
        await call(self._data.client, "POST", f"/scenes/{seg(self.scene_id)}/play")
