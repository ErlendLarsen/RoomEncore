"""Speaker artwork for the card: `/api/roomencore/art?u=…&key=…`.

An <img> can't send HA's bearer header, so this view has no HA auth and checks the entry's
random art key instead. The server's `/api/v1/art` only fetches speaker artwork, so the
key unlocks nothing else.
"""

from __future__ import annotations

import hmac
from http import HTTPStatus

from aiohttp import web
from homeassistant.components.http import HomeAssistantView
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers.http import KEY_HASS

from .art_url import ART_PATH
from .const import DOMAIN

HEADERS = {
    "Cache-Control": "private, max-age=86400",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",  # an SVG can't run script
}


def _entry_for(hass: HomeAssistant, key: str):
    found = None
    for entry in hass.config_entries.async_entries(DOMAIN):
        if entry.state is ConfigEntryState.LOADED and hmac.compare_digest(
                key.encode(), entry.runtime_data.art_key.encode()):
            found = entry
    return found


class ArtView(HomeAssistantView):
    url = ART_PATH
    name = "api:roomencore:art"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        hass = request.app[KEY_HASS]
        entry = _entry_for(hass, request.query.get("key", ""))
        if entry is None:
            return web.Response(status=HTTPStatus.UNAUTHORIZED)
        if not (url := request.query.get("u")):
            return web.Response(status=HTTPStatus.BAD_REQUEST)
        art = await entry.runtime_data.client.art(url)
        if art is None:
            return web.Response(status=HTTPStatus.NOT_FOUND)
        body, content_type = art
        if not content_type.startswith("image/"):
            return web.Response(status=HTTPStatus.BAD_GATEWAY)
        return web.Response(body=body, content_type=content_type, headers=HEADERS)
