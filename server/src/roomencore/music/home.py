"""Home shelves in layout order: one time-boxed home() per provider; empty or failed dropped."""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable

from ..errors import NotSupported, ProviderNotConnected
from .home_layout import (
    HOME_KINDS,
    LOCAL,
    RADIO_NAME,
    Section,
    default_layout,
    library_kind,
)
from .model import Shelf
from .pins import present
from .providers.base import Provider
from .ref_registry import Registry

log = logging.getLogger(__name__)
SHELF_LIMIT = 20


async def _guard(p: Provider, call: Callable[[], Awaitable[list[Shelf]]],
                 timeout_s: float) -> list[Shelf]:
    try:
        return await asyncio.wait_for(call(), timeout_s)
    except Exception as exc:  # noqa: BLE001 - one service failing must not sink Home
        if isinstance(exc, (NotSupported, ProviderNotConnected)):
            log.debug("home skipped for %s: %s", p.id, exc)  # expected, not a fault
        else:
            log.warning("home failed for %s: %s: %s", p.id, type(exc).__name__, exc or "no detail",
                        exc_info=log.isEnabledFor(logging.DEBUG))
        return []


async def _library(p: Provider, s: Section) -> list[Shelf]:
    page = await p.library(library_kind(p, s.kind) or "")
    return [Shelf(f"{p.name} {s.kind}", p.id, page.items[:SHELF_LIMIT], s.kind)]


def _pinned(registry: Registry, s: Section,
            pinned: dict[str, list[dict]]) -> list[Shelf]:
    """A pinned list as a shelf; a removed service has none."""
    p = registry.peek(s.provider)
    if s.provider != LOCAL and p is None:
        return []
    name = RADIO_NAME if s.provider == LOCAL else p.name
    return [Shelf(name, s.provider, present(pinned.get(s.pin_list, []), registry), "pins")]


def _connected(registry: Registry, id_: str) -> Provider | None:
    p = registry.peek(id_)
    return p if p is not None and p.status() == "connected" else None


async def build_home(registry: Registry, sections: list[Section] | None,
                     local: list[Shelf], timeout_s: float = 5.0,
                     pinned: dict[str, list[dict]] | None = None) -> list[Shelf]:
    pinned = pinned or {}
    sections = default_layout(registry, pinned) if sections is None else sections
    live = {s: p for s in sections if s.provider != LOCAL and s.kind != "pins"
            and (p := _connected(registry, s.provider)) is not None}
    homes = {p.id: p for s, p in live.items() if s.kind in HOME_KINDS}
    libs = [s for s in live if s.kind not in HOME_KINDS]
    home_ids = list(homes)
    results = await asyncio.gather(
        *(_guard(homes[i], homes[i].home, timeout_s) for i in home_ids),
        *(_guard(live[s], lambda s=s: _library(live[s], s), timeout_s) for s in libs))
    by_home = dict(zip(home_ids, results[:len(home_ids)], strict=True))
    by_lib = dict(zip(libs, results[len(home_ids):], strict=True))
    out: list[Shelf] = []
    for s in sections:
        if s.kind == "pins":
            out += _pinned(registry, s, pinned)
        elif s.provider == LOCAL:
            out += [sh for sh in local if sh.section == s.kind]
        elif s in by_lib:
            out += by_lib[s]
        elif s in live:
            out += [sh for sh in by_home[s.provider] if sh.section == s.kind]
    return [sh for sh in out if sh.items]


async def provider_home(p: Provider, timeout_s: float = 5.0) -> list[Shelf]:
    """One service's own shelves (its Library page): every section, empty ones dropped."""
    return [sh for sh in await _guard(p, p.home, timeout_s) if sh.items]
