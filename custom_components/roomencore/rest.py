"""One server call for actions and scenes, with server errors mapped to HA errors."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

from homeassistant.exceptions import HomeAssistantError, ServiceValidationError

from .client import API, CannotConnect, RoomEncoreClient


def seg(value: str) -> str:
    """One path segment from user input, so `../x` can't reach another route."""
    return quote(str(value), safe=":")


async def call(client: RoomEncoreClient, method: str, path: str, body: Any = None) -> Any:
    """`path` is under /api/v1. A 4xx is the caller's mistake: ServiceValidationError
    carrying the server's `detail`. Anything else that isn't 2xx is HomeAssistantError."""
    try:
        status, reply = await client.request(method, API + path, body)
    except CannotConnect as exc:
        raise HomeAssistantError("RoomEncore server is unreachable") from exc
    if status < 300:
        return reply
    detail = error = None
    if isinstance(reply, dict):
        detail, error = reply.get("detail"), reply.get("error")
    if isinstance(detail, list):  # FastAPI 422: one dict per invalid field
        detail = "; ".join(str(d.get("msg", d)) if isinstance(d, dict) else str(d)
                           for d in detail)
    message = str(detail or error or f"RoomEncore server refused ({status})")
    if 400 <= status < 500:
        raise ServiceValidationError(message)
    raise HomeAssistantError(message)
