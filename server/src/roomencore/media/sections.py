"""Build the sections of ``GET /media``: favourites, playlists, recent, suggestions."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any

from roomencore.history import shelves
from roomencore.model import to_jsonable
from roomencore.music.refs import annotate_refs

log = logging.getLogger(__name__)

SECTIONS: tuple[str, ...] = ("favorites", "playlists", "recent", "suggestions")
DEFAULT: tuple[str, ...] = ("favorites", "playlists", "recent")
TITLES: dict[str, str] = {"favorites": "Favourites", "playlists": "Playlists",
                          "recent": "Recently played", "suggestions": "Usually played now"}
TIMEOUT = 5.0


def parse_sections(raw: str | None) -> list[str]:
    """Split a comma list; blanks ignored, duplicates dropped, order kept."""
    names = list(dict.fromkeys(p.strip() for p in (raw or "").split(",") if p.strip()))
    for n in names:
        if n not in SECTIONS:
            raise ValueError(f"unknown section: {n}")
    return names or list(DEFAULT)


def _slim(item: dict) -> dict:
    for k in ("played_at", "speakers", "score"):
        item.pop(k, None)
    return item


async def _favorites(st: Any, limit: int, speaker_id: str | None) -> list[dict]:
    items = to_jsonable(await st.backend.get_favorites())
    return annotate_refs(items, st.registry.ref_for_uri)[:limit]


async def _playlists(st: Any, limit: int, speaker_id: str | None) -> list[dict]:
    items = to_jsonable(await st.backend.get_playlists())
    return annotate_refs(items, st.registry.ref_for_uri)[:limit]


async def _recent(st: Any, limit: int, speaker_id: str | None) -> list[dict]:
    return [_slim(p.to_item().to_json()) for p in st.history.recent(limit, speaker_id)]


async def _suggestions(st: Any, limit: int, speaker_id: str | None) -> list[dict]:
    found = shelves.suggestions(st.history, st.settings_store, st.store, st.registry,
                                time.time(), limit, speaker_id)
    return [_slim(s.play.to_item().to_json()) for s in found]


Builder = Callable[[Any, int, str | None], Awaitable[list[dict]]]
BUILDERS: dict[str, Builder] = {"favorites": _favorites, "playlists": _playlists,
                                "recent": _recent, "suggestions": _suggestions}


async def _one(name: str, state: Any, limit: int, speaker_id: str | None) -> dict:
    try:
        items = await asyncio.wait_for(BUILDERS[name](state, limit, speaker_id), TIMEOUT)
        return {"id": name, "title": TITLES[name], "items": items}
    except Exception as exc:  # noqa: BLE001 - one section failing must not fail the rest
        log.warning("media section %s failed: %s", name, type(exc).__name__)
        return {"id": name, "title": TITLES[name], "items": [], "error": "unavailable"}


async def build_sections(state: Any, names: list[str], limit: int,
                         speaker_id: str | None) -> list[dict]:
    return list(await asyncio.gather(*(_one(n, state, limit, speaker_id) for n in names)))
