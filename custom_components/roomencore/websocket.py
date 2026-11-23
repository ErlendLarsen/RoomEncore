"""The card's transport: HA websocket commands that forward to one RoomEncore server.

Any authenticated HA user may call them; the route policy decides what each user may reach.
The integration adds the server token; neither it nor errors from the server leak it.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import ServiceValidationError

from .client import CannotConnect
from .policy import allowed
from .services import _entry, _loaded

if TYPE_CHECKING:
    from . import RoomEncoreConfigEntry

ENTRY = vol.Optional("entry_id")
METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE")


@callback
def async_setup_websocket(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_request)
    websocket_api.async_register_command(hass, ws_subscribe)
    websocket_api.async_register_command(hass, ws_info)


def _find(hass: HomeAssistant, connection: websocket_api.ActiveConnection,
          msg: dict[str, Any]) -> RoomEncoreConfigEntry | None:
    """The requested (or only) loaded entry; sends `not_found` and returns None otherwise."""
    try:
        return _entry(hass, {"config_entry_id": msg.get("entry_id")})
    except ServiceValidationError as err:
        message = str(err)
        if not msg.get("entry_id") and len(_loaded(hass)) > 1:
            message = "several RoomEncore servers; pass entry_id"  # the card's option name
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, message)
        return None


@websocket_api.websocket_command({
    vol.Required("type"): "roomencore/request", ENTRY: str,
    vol.Required("method"): vol.In(METHODS), vol.Required("path"): str,
    vol.Optional("body"): object,
})
@websocket_api.async_response
async def ws_request(hass: HomeAssistant, connection: websocket_api.ActiveConnection,
                     msg: dict[str, Any]) -> None:
    method, path = msg["method"], msg["path"]
    if not allowed(method, path, connection.user.is_admin):
        connection.send_error(msg["id"], "forbidden", f"{method} {path[:200]} is not allowed")
        return
    if (entry := _find(hass, connection, msg)) is None:
        return
    try:
        status, body = await entry.runtime_data.client.request(method, path, msg.get("body"))
    except CannotConnect:
        connection.send_error(msg["id"], "unavailable", "RoomEncore server is unreachable")
        return
    connection.send_result(msg["id"], {"status": status, "body": body})


@websocket_api.websocket_command({vol.Required("type"): "roomencore/subscribe", ENTRY: str})
@callback
def ws_subscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection,
                 msg: dict[str, Any]) -> None:
    if (entry := _find(hass, connection, msg)) is None:
        return
    data = entry.runtime_data

    @callback
    def forward(message: dict) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], message))

    @callback
    def unsubscribe() -> None:
        data.listeners.discard(forward)

    data.listeners.add(forward)
    connection.subscriptions[msg["id"]] = unsubscribe
    connection.send_result(msg["id"])
    forward({"type": "state", "state": data.state})
    if not data.connected:  # stale state: the card shows it as offline
        forward({"type": "status", "status": "closed"})


@websocket_api.websocket_command({vol.Required("type"): "roomencore/info", ENTRY: str})
@callback
def ws_info(hass: HomeAssistant, connection: websocket_api.ActiveConnection,
            msg: dict[str, Any]) -> None:
    if (entry := _find(hass, connection, msg)) is None:
        return
    connection.send_result(msg["id"], {"art_key": entry.runtime_data.art_key,
                                       "entry_id": entry.entry_id})
