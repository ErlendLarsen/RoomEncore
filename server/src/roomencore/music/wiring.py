"""The shipped server's providers: Apple Music, Spotify and Sonos (spec §7).

Spotify is one slot backed by two providers: the user's own Spotify sign-in (web API, full
library) when it works, otherwise the Spotify account linked in the Sonos app (search only).
Albums, artists and track links come from the Sonos link whenever it is connected.
When the web sign-in is revoked the slot drops to the Sonos link and sends a notice.
"""
from __future__ import annotations

import asyncio
from collections.abc import Callable
from pathlib import Path
from typing import Any

from .accounts import AccountStore
from .connect import Build
from .model import Capability, PlayTarget, ProviderStatus, Shelf, parse_ref
from .providers.apple.client import AppleClient
from .providers.apple.devtoken import DevToken
from .providers.apple.provider import AppleProvider
from .providers.base import ProviderBase
from .providers.smapi_provider import SmapiProvider
from .providers.sonos_local import SonosLocalProvider
from .providers.spotify_web.provider import SpotifyWebProvider
from .ref_registry import Registry
from .sonos_accounts import SonosAccounts

Notify = Callable[[dict], None]
FALLBACK = {"type": "notice", "code": "spotify_fallback"}

_DELEGATED = ("search", "library", "sonos_target", "sonos_targets",
              "create_playlist", "rename_playlist", "delete_playlist", "add_to_playlist",
              "remove_from_playlist", "reorder_playlist", "save", "unsave")


class SpotifySlot(ProviderBase):
    """Spotify: the web API when signed in, else the Sonos link."""

    id = "spotify"
    name = "Spotify"

    def __init__(self, web: SpotifyWebProvider, smapi: SmapiProvider, notify: Notify) -> None:
        self.web, self.smapi, self._notify = web, smapi, notify
        web._on_expired = self._web_expired

    def _active(self) -> ProviderBase:
        if self.web.status() == "connected":
            return self.web
        if self.smapi.status() != "not_connected":
            return self.smapi
        return self.web

    def _for(self, ref: str) -> ProviderBase:
        """Albums and artists come from the Sonos link while it is connected."""
        if parse_ref(ref)[1] in ("album", "artist") and self.smapi.status() == "connected":
            return self.smapi
        return self._active()

    async def item(self, ref: str):
        return await self._for(ref).item(ref)

    async def children(self, ref: str, cursor: str | None = None):
        """Discover's genre tiles (`shelf` refs) always browse the Sonos-linked Spotify."""
        target = self.smapi if parse_ref(ref)[1] == "shelf" else self._for(ref)
        return await target.children(ref, cursor)

    async def links(self, ref: str):
        return await self.smapi.links(ref)

    async def artist(self, ref: str):
        return await self.smapi.artist(ref)

    async def radio(self, ref: str):
        return await self.smapi.radio(ref)

    def discover_status(self) -> ProviderStatus:
        return self.smapi.status()

    async def discover(self):
        """Discover is Sonos-linked Spotify's only, whether or not the web API is signed in."""
        return await self.smapi.discover()

    async def home(self) -> list[Shelf]:
        """The web API's recent plays plus the Sonos link's suggestions, whichever are linked.

        The web API has no recommendations for new apps, so those only come from Sonos.
        """
        linked = [p for p in (self.web, self.smapi) if p.status() == "connected"]
        found = await asyncio.gather(*(p.home() for p in linked), return_exceptions=True)
        return [sh for shelves in found if isinstance(shelves, list) for sh in shelves]

    def _web_expired(self) -> None:
        if self.smapi.status() == "connected":
            self._notify(dict(FALLBACK))

    def status(self) -> ProviderStatus:
        return self._active().status()

    @property
    def capabilities(self):  # type: ignore[override]
        linked = self.smapi.status() == "connected"
        extra = {Capability.RECOMMENDATIONS, Capability.LINKS} if linked else set()
        return (self._active().capabilities - {Capability.LINKS}) | extra

    @property
    def library_kinds(self):  # type: ignore[override]
        return self._active().library_kinds

    def ref_for_uri(self, uri: str) -> str | None:
        return self.smapi.ref_for_uri(uri) or self.web.ref_for_uri(uri)

    def __getattribute__(self, name: str) -> Any:
        if name in _DELEGATED:
            return getattr(object.__getattribute__(self, "_active")(), name)
        return object.__getattribute__(self, name)

    async def connect(self, body: dict[str, Any]) -> dict[str, Any]:
        target = self.web if body.get("client_id") else self.smapi
        return await target.connect(body)

    async def complete(self, body: dict[str, Any]) -> dict[str, Any]:
        web = body.get("redirect_url") or self.web._pending is not None
        return await (self.web if web else self.smapi).complete(body)

    async def finish(self, redirect_url: str) -> dict[str, Any]:
        return await self.web.finish(redirect_url)

    @property
    def own_app(self) -> bool:
        """True when the user's own Spotify app is signed in, whichever side the slot uses."""
        return self.web.status() != "not_connected"

    async def disconnect(self, which: str | None = None) -> None:
        await self.web.disconnect(which)
        if self.smapi.status() != "not_connected":
            try:
                await self.smapi.disconnect(which)
            except Exception:  # noqa: BLE001 - the Sonos link is unlinked in the Sonos app
                pass


def real_build(backend: Any, data_dir: Path, registry: Registry, smapi_service: Any,
               notify: Notify, country: Callable[[], str] = lambda: "us") -> dict[str, Build]:
    sonos_accts = SonosAccounts(backend, data_dir / "sonos-accounts.json")
    devs: dict[int, DevToken] = {}

    def apple(acc: AccountStore) -> AppleProvider:
        dev = devs.setdefault(id(acc), DevToken(acc))
        return AppleProvider(acc, sonos_accts, lambda tok: AppleClient(dev, tok), country)

    async def resolve(ref: str) -> PlayTarget:
        return await registry.for_ref(ref).sonos_target(ref)

    def spotify(acc: AccountStore) -> SpotifySlot:
        return SpotifySlot(SpotifyWebProvider(acc, sonos_accts),
                           SmapiProvider(smapi_service, sonos_accts), notify)

    def lists_albums() -> bool:
        found = registry.peek("spotify")
        return found is not None and found.status() == "connected"

    return {"apple": apple, "spotify": spotify,
            "sonos": lambda acc: SonosLocalProvider(backend, resolve, lists_albums)}
