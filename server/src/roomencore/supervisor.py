"""Announce the add-on to Home Assistant through Supervisor discovery."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable

import aiohttp

from roomencore.config import Settings, tls_files

log = logging.getLogger(__name__)

DISCOVERY_URL = "http://supervisor/discovery"
LOCAL_HOST = "127.0.0.1"  # add-on uses host_network, so HA Core reaches it here

Poster = Callable[[str, dict[str, str], dict], Awaitable[None]]


async def aiohttp_post(url: str, headers: dict[str, str], body: dict) -> None:
    timeout = aiohttp.ClientTimeout(total=10)
    async with aiohttp.ClientSession(timeout=timeout) as session:
        async with session.post(url, headers=headers, json=body) as resp:
            resp.raise_for_status()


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
