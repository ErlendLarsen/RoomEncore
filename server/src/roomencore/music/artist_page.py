"""The artist page: header, top songs, and releases split into singles and albums."""
from __future__ import annotations

import logging
from dataclasses import replace
from typing import Any

from .model import Item
from .providers.base import Provider

logger = logging.getLogger(__name__)


async def artist_page(provider: Provider, ref: str) -> dict[str, Any]:
    if sectioned := getattr(provider, "artist_sections", None):  # Apple knows singles itself
        return _page(*await sectioned(ref))
    head, top, releases = await provider.artist(ref)
    # Spotify's developer app, when signed in: only it knows a single from an album.
    web = getattr(provider, "web", None)
    sections = await _split(web, ref) or [("Albums and singles", releases)]
    if head.art_url is None:
        head = replace(head, art_url=await _art(web, ref))
    return _page(head, top, sections)


def _page(head: Item, top: list[Item],
          sections: list[tuple[str, list[Item]]]) -> dict[str, Any]:
    return {"artist": head.to_json(), "top": _json(top),
            "sections": [{"title": t, "items": _json(items)} for t, items in sections if items]}


def _json(items: list[Item]) -> list[dict]:
    return [i.to_json() for i in items]


async def _split(web: Any, ref: str) -> list[tuple[str, list[Item]]] | None:
    if web is None or web.status() != "connected":
        return None
    try:
        singles, albums = await web.releases(ref)
    except Exception:  # noqa: BLE001 - the Sonos link's own list still works
        logger.warning("could not split singles from albums", exc_info=True)
        return None
    return [("Singles", singles), ("Albums", albums)] if singles or albums else None


async def _art(web: Any, ref: str) -> str | None:
    if web is None or web.status() != "connected":
        return None
    try:
        return (await web.item(ref)).art_url
    except Exception:  # noqa: BLE001 - the placeholder will do
        logger.warning("no artist picture from the developer app", exc_info=True)
        return None
