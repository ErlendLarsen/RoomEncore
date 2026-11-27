"""The `roomencore.*` actions, registered once per HA. They forward; the server decides.

Which server: the entity's, else `config_entry_id`, else the only one loaded.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any
from urllib.parse import urlencode

import voluptuous as vol
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import entity_registry as er

from .art_url import cover_url
from .const import DOMAIN
from .rest import call, seg

if TYPE_CHECKING:
    from . import RoomEncoreConfigEntry

KINDS = ("track", "album", "playlist", "favorite", "station")  # server MediaKind
MODES = {"play": "play_now", "next": "next", "add": "end", "end": "end", "replace": "replace"}
ENTRY = "config_entry_id"

SECTIONS = ("favorites", "playlists", "recent", "suggestions")  # server /media sections


def _ref_or_uri(item: dict[str, Any]) -> dict[str, Any]:
    if not item.get("ref") and not item.get("uri"):
        raise vol.Invalid("an item needs a ref or a uri")
    return item


ITEM = vol.All(vol.Schema({vol.Optional("ref"): cv.string, vol.Optional("uri"): cv.string,
                           vol.Optional("metadata"): vol.Any(None, cv.string)},
                          extra=vol.ALLOW_EXTRA), _ref_or_uri)
ONE_ENTITY = vol.All(cv.ensure_list, vol.Length(min=1, max=1), [cv.entity_id],
                     lambda ids: ids[0])
SOURCE = {vol.Optional("item"): ITEM, vol.Optional("uri"): cv.string,
          vol.Optional("metadata"): vol.Any(None, cv.string)}


def _one_source(data: dict[str, Any]) -> dict[str, Any]:
    if ("item" in data) == ("uri" in data):
        raise vol.Invalid("give either item or uri (with optional metadata)")
    if "item" in data and "metadata" in data:
        raise vol.Invalid("metadata goes with uri, not with item")
    return data


def _one_scene(data: dict[str, Any]) -> dict[str, Any]:
    if ("scene_id" in data) == ("entity_id" in data):
        raise vol.Invalid("give either scene_id or entity_id")
    return data


def _one_automation(data: dict[str, Any]) -> dict[str, Any]:
    if ("automation_id" in data) == ("entity_id" in data):
        raise vol.Invalid("give either automation_id or entity_id")
    return data


EQ_STEP = vol.All(vol.Coerce(int), vol.Range(-10, 10))
BASE = {vol.Optional(ENTRY): cv.string}
HISTORY = {**BASE, vol.Optional("entity_id"): ONE_ENTITY,
           vol.Optional("limit"): vol.All(vol.Coerce(int), vol.Range(1, 50))}
AUTOMATION = {**BASE, vol.Optional("automation_id"): cv.string,
              vol.Optional("entity_id"): ONE_ENTITY}
SCHEMAS: dict[str, vol.Schema] = {
    "search": vol.Schema({**BASE, vol.Required("query"): vol.All(cv.string, vol.Length(1, 200)),
                          vol.Optional("kinds"): vol.All(cv.ensure_list, vol.Length(min=1),
                                                         [vol.In(KINDS)]),
                          vol.Optional("limit"): vol.All(vol.Coerce(int), vol.Range(1, 50))}),
    "get_queue": vol.Schema({**BASE, vol.Required("entity_id"): ONE_ENTITY}),
    "get_recent": vol.Schema(HISTORY),
    "get_suggestions": vol.Schema(HISTORY),
    "get_media": vol.Schema({**BASE, vol.Optional("entity_id"): ONE_ENTITY,
                             vol.Optional("sections"): vol.All(cv.ensure_list, vol.Length(min=1),
                                                               [vol.In(SECTIONS)]),
                             vol.Optional("limit"): vol.All(vol.Coerce(int), vol.Range(1, 50))}),
    "get_playlists": vol.Schema(BASE),
    "get_favorites": vol.Schema(BASE),
    "play": vol.All(vol.Schema({**BASE, vol.Required("entity_id"): ONE_ENTITY, **SOURCE}),
                    _one_source),
    "enqueue": vol.All(vol.Schema({**BASE, vol.Required("entity_id"): ONE_ENTITY, **SOURCE,
                                   vol.Required("mode"): vol.In(MODES)}), _one_source),
    "add_to_playlist": vol.All(vol.Schema({**BASE, vol.Required("playlist_id"): cv.string,
                                           **SOURCE}), _one_source),
    "play_scene": vol.All(vol.Schema({**BASE, vol.Optional("scene_id"): cv.string,
                                      vol.Optional("entity_id"): ONE_ENTITY}), _one_scene),
    "set_sleep_timer": vol.Schema({**BASE, vol.Required("entity_id"): ONE_ENTITY,
                                   vol.Required("minutes"): vol.All(vol.Coerce(int),
                                                                    vol.Range(0, 1439))}),
    "set_crossfade": vol.Schema({**BASE, vol.Required("entity_id"): ONE_ENTITY,
                                 vol.Required("enabled"): cv.boolean}),
    "set_eq": vol.All(vol.Schema({**BASE, vol.Required("entity_id"): ONE_ENTITY,
                                  vol.Optional("bass"): EQ_STEP, vol.Optional("treble"): EQ_STEP,
                                  vol.Optional("loudness"): cv.boolean}),
                      cv.has_at_least_one_key("bass", "treble", "loudness")),
    "run_automation": vol.All(vol.Schema(AUTOMATION), _one_automation),
    "duplicate_automation": vol.All(vol.Schema(AUTOMATION), _one_automation),
    "test_automation": vol.All(vol.Schema(AUTOMATION), _one_automation),
    "set_automation_enabled": vol.All(vol.Schema({**AUTOMATION,
                                                  vol.Required("enabled"): cv.boolean}),
                                      _one_automation),
}


def _loaded(hass: HomeAssistant) -> list[RoomEncoreConfigEntry]:
    return [e for e in hass.config_entries.async_entries(DOMAIN)
            if e.state is ConfigEntryState.LOADED]


def _entry(hass: HomeAssistant, call_data: dict[str, Any]) -> RoomEncoreConfigEntry:
    entries = _loaded(hass)
    if entry_id := call_data.get(ENTRY):
        for entry in entries:
            if entry.entry_id == entry_id:
                return entry
        raise ServiceValidationError(f"No loaded RoomEncore server with entry {entry_id}")
    if len(entries) == 1:
        return entries[0]
    if not entries:
        raise ServiceValidationError("No RoomEncore server is loaded")
    raise ServiceValidationError("More than one RoomEncore server: give config_entry_id")


def _entity(hass: HomeAssistant, entity_id: str,
            domain: str) -> tuple[RoomEncoreConfigEntry, str]:
    """(the entity's loaded entry, its unique id) for one of our entities."""
    found = er.async_get(hass).async_get(entity_id)
    if found is None or found.platform != DOMAIN or found.domain != domain:
        raise ServiceValidationError(f"{entity_id} is not a RoomEncore {domain}")
    for entry in _loaded(hass):
        if entry.entry_id == found.config_entry_id:
            return entry, found.unique_id
    raise ServiceValidationError(f"The RoomEncore server for {entity_id} is not loaded")


def _group_of(hass: HomeAssistant, entity_id: str) -> tuple[RoomEncoreConfigEntry, str]:
    entry, speaker_id = _entity(hass, entity_id, "media_player")
    speaker = entry.runtime_data.state.get("speakers", {}).get(speaker_id) or {}
    if not (group_id := speaker.get("group_id")):
        raise ServiceValidationError(f"{entity_id} is not on the RoomEncore server right now")
    return entry, group_id


def _source(data: dict[str, Any]) -> dict[str, Any]:
    item = data.get("item") or data
    if not item.get("uri"):
        raise ServiceValidationError("this action needs an item with a uri, not just a ref")
    return {"uri": item["uri"], "metadata": item.get("metadata")}


async def _get_media(hass: HomeAssistant, data: dict[str, Any]) -> ServiceResponse:
    query: dict[str, Any] = {}
    if "sections" in data:
        query["sections"] = ",".join(data["sections"])
    if "limit" in data:
        query["limit"] = data["limit"]
    if "entity_id" in data:
        entry, query["speaker_id"] = _entity(hass, data["entity_id"], "media_player")
    else:
        entry = _entry(hass, data)
    path = "/media" + (f"?{urlencode(query)}" if query else "")
    reply = _response(await call(entry.runtime_data.client, "GET", path))
    key = entry.runtime_data.art_key
    for section in reply.get("sections") or []:
        for item in section.get("items") or []:
            item["cover"] = cover_url(item.get("art_url"), key)
    return reply


def _response(reply: Any) -> dict[str, Any]:
    if not isinstance(reply, dict):
        raise HomeAssistantError("RoomEncore server sent an unexpected reply")
    return reply


async def _search(hass: HomeAssistant, data: dict[str, Any]) -> ServiceResponse:
    query: dict[str, Any] = {"q": data["query"]}
    if "kinds" in data:
        query["kinds"] = ",".join(data["kinds"])
    if "limit" in data:
        query["limit"] = data["limit"]
    client = _entry(hass, data).runtime_data.client
    return _response(await call(client, "GET", "/music/search?" + urlencode(query, safe=",")))


async def _get_queue(hass: HomeAssistant, data: dict[str, Any]) -> ServiceResponse:
    entry, group_id = _group_of(hass, data["entity_id"])
    return _response(await call(entry.runtime_data.client, "GET",
                                f"/groups/{seg(group_id)}/queue"))


async def _library(hass: HomeAssistant, data: dict[str, Any], what: str) -> ServiceResponse:
    return _response(await call(_entry(hass, data).runtime_data.client, "GET",
                                f"/library/{what}"))


async def _history(hass: HomeAssistant, data: dict[str, Any], path: str) -> ServiceResponse:
    query: dict[str, Any] = {"limit": data.get("limit", 10)}
    if "entity_id" in data:
        entry, speaker_id = _entity(hass, data["entity_id"], "media_player")
        query["speaker_id"] = speaker_id
    else:
        entry = _entry(hass, data)
    return _response(await call(entry.runtime_data.client, "GET", f"{path}?{urlencode(query)}"))


async def _enqueue(hass: HomeAssistant, data: dict[str, Any], mode: str) -> None:
    entry, group_id = _group_of(hass, data["entity_id"])
    item = data.get("item") or data
    if item.get("ref"):
        await call(entry.runtime_data.client, "POST", f"/groups/{seg(group_id)}/queue/items",
                   {"ref": item["ref"], "mode": mode})
        return
    await call(entry.runtime_data.client, "POST", f"/groups/{seg(group_id)}/queue",
               {**_source(data), "mode": mode})


async def _add_to_playlist(hass: HomeAssistant, data: dict[str, Any]) -> None:
    await call(_entry(hass, data).runtime_data.client, "POST",
               f"/library/playlists/{seg(data['playlist_id'])}/items", _source(data))


async def _play_scene(hass: HomeAssistant, data: dict[str, Any]) -> None:
    if "entity_id" in data:
        entry, unique_id = _entity(hass, data["entity_id"], "scene")
        scene_id = unique_id.removeprefix(f"{entry.entry_id}_scene_")
    else:
        entry, scene_id = _entry(hass, data), data["scene_id"]
    await call(entry.runtime_data.client, "POST", f"/scenes/{seg(scene_id)}/play")


def _automation(hass: HomeAssistant,
                data: dict[str, Any]) -> tuple[RoomEncoreConfigEntry, str]:
    """(entry, automation id) from automation_id, or from its switch or run button."""
    if "automation_id" not in data:
        found = er.async_get(hass).async_get(data["entity_id"])
        domain = found.domain if found and found.domain in ("switch", "button") else "switch"
        entry, unique_id = _entity(hass, data["entity_id"], domain)
        for prefix in (f"{entry.entry_id}_automation_run_", f"{entry.entry_id}_automation_"):
            if unique_id.startswith(prefix):
                return entry, unique_id.removeprefix(prefix)
        raise ServiceValidationError(f"{data['entity_id']} is not a RoomEncore automation")
    return _entry(hass, data), data["automation_id"]


async def _run_automation(hass: HomeAssistant, data: dict[str, Any]) -> None:
    entry, automation_id = _automation(hass, data)
    await call(entry.runtime_data.client, "POST", f"/automations/{seg(automation_id)}/run")


async def _duplicate_automation(hass: HomeAssistant, data: dict[str, Any]) -> None:
    entry, automation_id = _automation(hass, data)
    await call(entry.runtime_data.client, "POST", f"/automations/{seg(automation_id)}/duplicate")


async def _test_automation(hass: HomeAssistant, data: dict[str, Any]) -> ServiceResponse:
    entry, automation_id = _automation(hass, data)
    return await call(entry.runtime_data.client, "POST", f"/automations/{seg(automation_id)}/test")


async def _set_automation_enabled(hass: HomeAssistant, data: dict[str, Any]) -> None:
    entry, automation_id = _automation(hass, data)
    await call(entry.runtime_data.client, "PUT", f"/automations/{seg(automation_id)}/enabled",
               {"enabled": data["enabled"]})


async def _set_sleep_timer(hass: HomeAssistant, data: dict[str, Any]) -> None:
    entry, group_id = _group_of(hass, data["entity_id"])
    await call(entry.runtime_data.client, "POST", f"/groups/{seg(group_id)}/sleep-timer",
               {"minutes": data["minutes"]})


async def _set_crossfade(hass: HomeAssistant, data: dict[str, Any]) -> None:
    entry, group_id = _group_of(hass, data["entity_id"])
    await call(entry.runtime_data.client, "POST", f"/groups/{seg(group_id)}/crossfade",
               {"on": data["enabled"]})


async def _set_eq(hass: HomeAssistant, data: dict[str, Any]) -> None:
    entry, speaker_id = _entity(hass, data["entity_id"], "media_player")
    body = {key: data[key] for key in ("bass", "treble", "loudness") if key in data}
    await call(entry.runtime_data.client, "POST", f"/speakers/{seg(speaker_id)}/eq", body)


def async_setup_services(hass: HomeAssistant) -> None:
    async def handle(service: ServiceCall) -> ServiceResponse:
        data, name = dict(service.data), service.service
        if name == "search":
            return await _search(hass, data)
        if name == "get_queue":
            return await _get_queue(hass, data)
        if name == "get_media":
            return await _get_media(hass, data)
        if name == "test_automation":
            return await _test_automation(hass, data)
        if name in ("get_recent", "get_suggestions"):
            return await _history(hass, data, "/history/recent" if name == "get_recent"
                                  else "/suggestions")
        if name in ("get_playlists", "get_favorites"):
            return await _library(hass, data, name.removeprefix("get_"))
        if name == "play":
            await _enqueue(hass, data, "play_now")
        elif name == "enqueue":
            await _enqueue(hass, data, MODES[data["mode"]])
        elif name == "add_to_playlist":
            await _add_to_playlist(hass, data)
        elif name == "play_scene":
            await _play_scene(hass, data)
        elif name == "set_sleep_timer":
            await _set_sleep_timer(hass, data)
        elif name == "set_crossfade":
            await _set_crossfade(hass, data)
        elif name == "set_eq":
            await _set_eq(hass, data)
        elif name == "run_automation":
            await _run_automation(hass, data)
        elif name == "duplicate_automation":
            await _duplicate_automation(hass, data)
        elif name == "set_automation_enabled":
            await _set_automation_enabled(hass, data)
        return None

    for name, schema in SCHEMAS.items():
        response = (SupportsResponse.ONLY if name in ("search", "get_queue", "get_playlists",
                                                      "get_favorites", "get_recent",
                                                      "get_suggestions", "get_media",
                                                      "test_automation")
                    else SupportsResponse.NONE)
        hass.services.async_register(DOMAIN, name, handle, schema=schema,
                                     supports_response=response)
