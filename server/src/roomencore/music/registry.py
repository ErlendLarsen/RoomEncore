"""Fans a search out to all providers; one slow or broken service never blocks the rest."""

from __future__ import annotations

import asyncio
import logging

from ..errors import NeedsLink, NotFound
from ..model import MediaKind
from .provider import MusicProvider, ProviderBusy

log = logging.getLogger(__name__)


class Music:
    def __init__(self, providers: list[MusicProvider], timeout_s: float = 8.0) -> None:
        self._providers = list(providers)
        self._timeout_s = timeout_s

    def add(self, provider: MusicProvider) -> None:
        self._providers.append(provider)

    def remove(self, name: str) -> None:
        self._providers = [p for p in self._providers if p.name != name]

    def providers(self) -> list[MusicProvider]:
        return list(self._providers)

    def provider(self, name: str) -> MusicProvider:
        for p in self._providers:
            if p.name == name:
                return p
        raise NotFound(f"unknown music service: {name}")

    async def search(self, query: str, kinds: list[MediaKind], limit: int) -> list[dict]:
        return list(await asyncio.gather(
            *(self._one(p, query, kinds, limit) for p in list(self._providers))))

    async def _one(self, p: MusicProvider, query: str, kinds: list[MediaKind], limit: int) -> dict:
        try:
            items = await asyncio.wait_for(p.search(query, kinds, limit), self._timeout_s)
            return {"service": p.name, "items": items}
        except NeedsLink:
            code = "relink"
        except ProviderBusy:
            code = "busy"
        except TimeoutError:
            code = "timeout"
        except Exception as exc:  # noqa: BLE001 - one provider must not break the others
            log.warning("music search failed: service=%s error=%s", p.name, type(exc).__name__)
            code = "unavailable"
        return {"service": p.name, "items": [], "error": code}
