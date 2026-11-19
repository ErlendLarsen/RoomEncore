"""Home shelves: each connected provider's home(), time-boxed; empty or failed ones dropped."""
from __future__ import annotations

import asyncio
import logging

from .model import Capability, Shelf
from .providers.base import Provider
from .ref_registry import Registry

log = logging.getLogger(__name__)
HOME_CAPS = {Capability.RECOMMENDATIONS, Capability.RECENT}


async def _shelves(p: Provider, timeout_s: float) -> list[Shelf]:
    try:
        return await asyncio.wait_for(p.home(), timeout_s)
    except Exception as exc:  # noqa: BLE001 - one service failing must not sink Home
        log.warning("home failed for %s: %s", p.id, type(exc).__name__)
        return []


async def build_home(registry: Registry, timeout_s: float = 2.5) -> list[Shelf]:
    chosen = [p for p in registry.providers()
              if p.status() == "connected" and HOME_CAPS & p.capabilities]
    results = await asyncio.gather(*(_shelves(p, timeout_s) for p in chosen))
    return [s for shelves in results for s in shelves if s.items]
