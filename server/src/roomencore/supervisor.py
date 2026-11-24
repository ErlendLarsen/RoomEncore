"""Announce the add-on to Home Assistant through Supervisor discovery."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable

import aiohttp

from roomencore.config import Settings, tls_files
from roomencore.settings.store import Location

log = logging.getLogger(__name__)

DISCOVERY_URL = "http://supervisor/discovery"
LOCAL_HOST = "127.0.0.1"  # add-on uses host_network, so HA Core reaches it here

SUPERVISOR_INFO_URL = "http://supervisor/supervisor/info"  # HA Core pushes its country here

CORE_CONFIG_URL = "http://supervisor/core/api/config"  # needs homeassistant_api

Poster = Callable[[str, dict[str, str], dict], Awaitable[None]]
Getter = Callable[[str, dict[str, str]], Awaitable[dict]]


async def aiohttp_post(url: str, headers: dict[str, str], body: dict) -> None:
    timeout = aiohttp.ClientTimeout(total=10)
    async with aiohttp.ClientSession(timeout=timeout) as session:
        async with session.post(url, headers=headers, json=body) as resp:
            resp.raise_for_status()


async def aiohttp_get(url: str, headers: dict[str, str]) -> dict:
    timeout = aiohttp.ClientTimeout(total=10)
    async with aiohttp.ClientSession(timeout=timeout) as session:
        async with session.get(url, headers=headers) as resp:
            resp.raise_for_status()
            return await resp.json()


async def core_country(token: str, get: Getter = aiohttp_get) -> str | None:
    """Home Assistant's configured country, lower-cased; None if unknown or unreachable."""
    try:
        body = await get(SUPERVISOR_INFO_URL, {"Authorization": f"Bearer {token}"})
        country = (body.get("data") or {}).get("country")
    except Exception as exc:  # noqa: BLE001 - a missing country only means the fallback
        log.warning("Home Assistant country lookup failed (%s)", type(exc).__name__)
        return None
    return country.lower() if isinstance(country, str) and country else None


async def core_location(token: str, get: Getter = aiohttp_get) -> Location | None:
    """Home Assistant's home location and time zone; None if unknown or unreachable."""
    try:
        body = await get(CORE_CONFIG_URL, {"Authorization": f"Bearer {token}"})
        return Location(float(body["latitude"]), float(body["longitude"]),
                        str(body["time_zone"]), "ha")
    except Exception as exc:  # noqa: BLE001 - no location only means sun triggers wait
        log.warning("Home Assistant location lookup failed (%s)", type(exc).__name__)
        return None


async def announce(settings: Settings, token: str, post: Poster = aiohttp_post) -> None:
    """Tell HA where we are. Never raises; logs only the exception type (no secrets)."""
    if not settings.supervisor_token:
        return
    body = {"service": "roomencore",
            "config": {"host": settings.advertise_host or LOCAL_HOST,
                       "port": settings.port, "token": token,
                       "ssl": tls_files(settings) is not None}}  # main serves TLS only then
    headers = {"Authorization": f"Bearer {settings.supervisor_token}"}
    try:
        await post(DISCOVERY_URL, headers, body)
    except Exception as exc:
        log.warning("Home Assistant discovery failed (%s)", type(exc).__name__)
