"""The Sonos service catalogue, and which of its services the household has added."""
from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Any, Protocol
from xml.etree import ElementTree

from ..errors import NotFound, SpeakerError
from .accounts import AccountStore
from .providers.base import Provider
from .providers.service_provider import ServiceProvider
from .ref_registry import Registry
from .service_items import ServiceInfo
from .smapi import SmapiService
from .sonos_accounts import SonosAccounts
from .tokens import TokenFile

KEY = "services"  # in the AccountStore: {str(sid): {"name", "auth"}}
OFFERED_AUTH = ("Anonymous", "DeviceLink", "AppLink")  # sign-ins we can do
OWN_PROVIDERS = {9, 204}  # Spotify and Apple Music have their own providers


class Catalogue(Protocol):
    def all(self) -> list[ServiceInfo]: ...
    def provider(self, info: ServiceInfo) -> ServiceProvider: ...
    def forget(self, sid: int) -> None:
        """Drop the service's saved sign-in (works with no speaker)."""


def _parse(xml: str) -> list[ServiceInfo]:
    found = []
    for service in ElementTree.fromstring(xml).iter("Service"):
        try:
            sid, name = int(service.get("Id", "")), service.get("Name")
            auth = service.find("Policy").get("Auth")
        except (ValueError, AttributeError):  # one junk entry must not sink the list
            continue
        if name and auth:
            found.append(ServiceInfo(sid, name, auth))
    return found


class SonosCatalogue:
    def __init__(self, device: Callable[[], Any], tokens: TokenFile,
                 accounts: SonosAccounts) -> None:
        self._device, self._tokens, self._accounts = device, tokens, accounts
        self._all: list[ServiceInfo] = []

    def all(self) -> list[ServiceInfo]:
        """Blocking until a read gives services: it asks a configured speaker (no discovery)."""
        if not self._all:
            try:
                res = self._device().musicServices.ListAvailableServices()
                self._all = _parse(res["AvailableServiceDescriptorList"])
            except Exception as exc:  # also no speaker at all
                raise SpeakerError("could not read the service list from Sonos") from exc
        return self._all

    def provider(self, info: ServiceInfo) -> ServiceProvider:
        service = SmapiService(info.name, device=self._device, tokens=self._tokens,
                               anonymous=info.anonymous)
        return ServiceProvider(info, service, self._accounts)

    def forget(self, sid: int) -> None:
        self._tokens.drop_service(str(sid))


def provider_row(p: Provider) -> dict[str, Any]:
    """A provider as the API lists it; `sonos_account` is filled in by the listing."""
    row = {"id": p.id, "name": p.name, "status": p.status(),
           "capabilities": sorted(c.value for c in p.capabilities),
           "library_kinds": list(p.library_kinds), "sonos_account": None}
    if hasattr(p, "service_id"):
        row["service_id"] = p.service_id
    return row


class ServiceShelf:
    def __init__(self, catalogue: Catalogue, store: AccountStore, registry: Registry) -> None:
        self.catalogue, self.store, self._registry = catalogue, store, registry

    def restore(self) -> None:
        """Register the added services; needs no network."""
        for sid, saved in self.store.get(KEY).items():
            info = ServiceInfo(int(sid), saved["name"], saved["auth"])
            self._registry.add(self.catalogue.provider(info))

    async def _offered(self) -> dict[int, ServiceInfo]:
        # Off the loop: reading asks a speaker. An empty result is not cached, so read once.
        infos = await asyncio.to_thread(self.catalogue.all)
        return {i.id: i for i in infos
                if i.auth in OFFERED_AUTH and i.id not in OWN_PROVIDERS}

    async def listing(self, seen: set[int]) -> list[dict]:
        offered = await self._offered()
        added = self.store.get(KEY)
        rows = [{"id": i.id, "name": i.name, "login": not i.anonymous,
                 "added": str(i.id) in added, "suggested": i.id in seen}
                for i in offered.values()]
        return sorted(rows, key=lambda r: (not r["suggested"], r["name"].lower()))

    async def add(self, sid: int) -> dict:
        if str(sid) not in self.store.get(KEY):
            info = (await self._offered()).get(sid)
            if info is None:
                raise NotFound(f"unknown music service: {sid}")
            added = self.store.get(KEY)  # after the await: another add may have finished
            self.store.set(KEY, {**added, str(sid): {"name": info.name, "auth": info.auth}})
            self._registry.add(self.catalogue.provider(info))
        return provider_row(self._registry.peek(f"s{sid}"))

    def remove(self, sid: int) -> None:
        added = self.store.get(KEY)
        if added.pop(str(sid), None) is None:
            raise NotFound(f"music service {sid} is not added")
        self.store.set(KEY, added)
        self.catalogue.forget(sid)
        self._registry.remove(f"s{sid}")
