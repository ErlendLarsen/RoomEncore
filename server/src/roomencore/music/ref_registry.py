"""Connected providers, looked up by id or by ref."""
from __future__ import annotations

from ..errors import NotSupported, ProviderNotConnected, RoomEncoreError
from .model import Capability, DirectPlay, Item, parse_ref
from .providers.base import Provider

ORDER = ("apple", "spotify", "sonos")


class Registry:
    def __init__(self) -> None:
        self._providers: dict[str, Provider] = {}

    def add(self, provider: Provider) -> None:
        self._providers[provider.id] = provider

    def set_slot(self, id_: str, provider: Provider) -> None:
        self._providers[id_] = provider

    def remove(self, id_: str) -> None:
        self._providers.pop(id_, None)

    def peek(self, id_: str) -> Provider | None:
        """The provider in this slot, connected or not."""
        return self._providers.get(id_)

    def get(self, id_: str) -> Provider:
        provider = self._providers.get(id_)
        if provider is None or provider.status() == "not_connected":
            raise ProviderNotConnected(f"{id_} is not connected")
        return provider

    def for_ref(self, ref: str) -> Provider:
        """Apple answers for its refs even signed out: its catalogue needs no account."""
        id_ = parse_ref(ref)[0]
        found = self._providers.get(id_)
        if getattr(found, "works_signed_out", False):
            return found
        return self.get(id_)

    def require(self, ref_or_id: str, cap: Capability) -> Provider:
        provider = self.for_ref(ref_or_id) if ":" in ref_or_id else self.get(ref_or_id)
        if cap not in provider.capabilities:
            if provider.status() == "not_connected":
                raise ProviderNotConnected(f"{provider.id} is not connected")
            raise NotSupported(f"{provider.name} does not support {cap.value}")
        return provider

    def providers(self) -> list[Provider]:
        known = [self._providers[i] for i in ORDER if i in self._providers]
        others = [p for i, p in self._providers.items() if i not in ORDER]
        return known + others

    def ref_for_uri(self, uri: str) -> str | None:
        for provider in self.providers():
            ref = provider.ref_for_uri(uri)
            if ref is not None:
                return ref
        return None

    async def episode_for_uri(self, uri: str) -> Item | None:
        """The podcast episode a speaker uri points at, when a service knows it is one.
        Raises when a service that has episodes can't say."""
        ref = self.ref_for_uri(uri)
        if ref is None or parse_ref(ref)[1] != "track":
            return None
        if not getattr(self.peek(parse_ref(ref)[0]), "has_episodes", False):
            return None
        return await self.for_ref(ref).episode(ref)

    async def direct_for_uri(self, uri: str) -> DirectPlay | None:
        """The stream address of the item a speaker uri points at, when its service has one."""
        try:
            ref = self.ref_for_uri(uri)
            return await self.for_ref(ref).direct_play(ref) if ref else None
        except RoomEncoreError:
            return None

    async def art_for_uri(self, uri: str) -> str | None:
        """The picture of the item a speaker uri points at, when a service knows it."""
        ref = self.ref_for_uri(uri)
        return (await self.for_ref(ref).item(ref)).art_url if ref else None
