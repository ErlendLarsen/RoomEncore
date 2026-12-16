"""Unified search: fan out to every provider with SEARCH, in parallel, each with a timeout."""
from __future__ import annotations

import asyncio
import logging
import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

from .model import Capability
from .providers.base import Provider
from .ref_registry import Registry

log = logging.getLogger(__name__)
SECTION_ORDER = ("station", "shelf", "track", "album", "artist", "playlist")


class SearchCache:
    """Per-provider results for identical queries, kept ttl_s seconds; oldest evicted first."""

    def __init__(self, ttl_s: float = 60, max_entries: int = 200,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self.ttl_s = ttl_s
        self.max_entries = max_entries
        self.clock = clock
        self._data: OrderedDict[Any, tuple[float, dict]] = OrderedDict()

    def get(self, key: Any) -> dict | None:
        hit = self._data.get(key)
        if hit is None:
            return None
        if self.clock() - hit[0] > self.ttl_s:
            del self._data[key]
            return None
        return hit[1]

    def put(self, key: Any, value: dict) -> None:
        self._data[key] = (self.clock(), value)
        self._data.move_to_end(key)
        while len(self._data) > self.max_entries:
            self._data.popitem(last=False)


def _group(p: Provider, status: str, sections: dict | None = None,
           next_: dict | None = None) -> dict:
    return {"provider": p.id, "name": p.name, "status": status,
            "sections": sections or {}, "next": next_ or {}}


async def _one(p: Provider, q: str, kinds: list[str], limit: int, timeout_s: float,
               cache: SearchCache | None) -> dict:
    if p.status() != "connected":
        return _group(p, "needs_reconnect")
    key = (p.id, q.casefold(), tuple(kinds), limit)
    if cache is not None and (hit := cache.get(key)) is not None:
        return hit
    try:
        pages = await asyncio.wait_for(p.search(q, kinds, limit), timeout_s)
    except TimeoutError:
        return _group(p, "timeout")
    except Exception as exc:  # noqa: BLE001 - one service failing must not sink the others
        log.warning("search failed for %s: %s", p.id, type(exc).__name__)
        return _group(p, "error")
    group = _group(p, "ok",
                   {k: [i.to_json() for i in pages[k].items]
                    for k in SECTION_ORDER if k in pages},
                   {k: page.next for k, page in pages.items() if page.next})
    if cache is not None:
        cache.put(key, group)
    return group


async def search_all(registry: Registry, q: str, kinds: list[str],
                     providers: list[str] | None = None, limit: int = 10,
                     timeout_s: float = 2.5, cache: SearchCache | None = None) -> dict:
    chosen = [p for p in registry.providers()
              if Capability.SEARCH in p.capabilities
              and p.status() != "not_connected"
              and (providers is None or p.id in providers)]
    groups = await asyncio.gather(*(_one(p, q, kinds, limit, timeout_s, cache) for p in chosen))
    return {"groups": list(groups)}
