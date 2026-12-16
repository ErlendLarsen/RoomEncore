"""Connecting, finishing and dropping music accounts (spec §7.7).

Every known provider gets a registry slot at startup, connected or not, so the accounts UI
can list it with a Connect button. Providers read their own status from the AccountStore.
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

from ..errors import InvalidRequest, NotFound
from ..state import StateStore
from .accounts import AccountStore
from .providers.base import Provider
from .ref_registry import Registry

Build = Callable[[AccountStore], Provider]
CHANGED = {"type": "music_accounts_changed"}


class ProviderFactory:
    def __init__(self, accounts: AccountStore, registry: Registry,
                 build: dict[str, Build], store: StateStore) -> None:
        self._accounts = accounts
        self._registry = registry
        self._build = build
        self._store = store

    def restore(self) -> None:
        for pid in self._build:
            if self._registry.peek(pid) is None:
                self._registry.set_slot(pid, self._build[pid](self._accounts))

    async def connect(self, pid: str, body: dict[str, Any]) -> dict[str, Any]:
        return self._after(await self._slot(pid).connect(body))

    async def complete(self, pid: str, body: dict[str, Any]) -> dict[str, Any]:
        return self._after(await self._slot(pid).complete(body))

    async def finish(self, pid: str, body: dict[str, Any]) -> dict[str, Any]:
        finish = getattr(self._slot(pid), "finish", None)
        if finish is None:
            raise InvalidRequest(f"{pid} has no sign-in to finish")
        return self._after(await finish(str((body or {}).get("redirect_url") or "")))

    async def disconnect(self, pid: str, which: str | None = None) -> None:
        await self._slot(pid).disconnect(which)
        if which is None:
            self._accounts.delete(pid)
        self._store.music_event(dict(CHANGED))

    def fall_back(self, pid: str, fallback: Provider, code: str) -> None:
        """Put a stand-in provider in pid's slot when the primary loses its sign-in."""
        if fallback.status() == "not_connected":
            return
        self._registry.set_slot(pid, fallback)
        self._store.music_event({"type": "notice", "code": code})

    def _slot(self, pid: str) -> Provider:
        provider = self._registry.peek(pid)
        if provider is None:
            if pid not in self._build:
                raise NotFound(f"unknown provider: {pid}")
            provider = self._build[pid](self._accounts)
            self._registry.set_slot(pid, provider)
        return provider

    def _after(self, step: dict[str, Any]) -> dict[str, Any]:
        if step.get("step") == "done":
            self._store.music_event(dict(CHANGED))
        return step
