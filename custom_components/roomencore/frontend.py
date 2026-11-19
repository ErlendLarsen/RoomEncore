"""Serve the built card from www/ and load it on every HA page (no dashboard resource needed).

www/ is git-ignored and built by CI; without the file the card is simply not offered.
"""

from __future__ import annotations

import logging
from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant
from homeassistant.loader import async_get_integration

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

WWW = Path(__file__).parent / "www"
FILE = "roomencore-panel.js"
URL_BASE = "/roomencore_static"


async def async_setup_frontend(hass: HomeAssistant) -> None:
    if not await hass.async_add_executor_job((WWW / FILE).is_file):
        _LOGGER.warning("RoomEncore card not found (www/%s missing); the card is unavailable",
                        FILE)
        return
    version = (await async_get_integration(hass, DOMAIN)).version
    await hass.http.async_register_static_paths(
        [StaticPathConfig(URL_BASE, str(WWW), cache_headers=False)])
    add_extra_js_url(hass, f"{URL_BASE}/{FILE}?v={version}")
