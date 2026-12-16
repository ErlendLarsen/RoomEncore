"""The provider contract, and a base that supports nothing."""
from __future__ import annotations

from typing import Any, Protocol

from ...errors import NotSupported
from ..model import Capability, DirectPlay, Item, Page, PlayTarget, ProviderStatus, Shelf


class Provider(Protocol):
    id: str
    name: str
    capabilities: set[Capability]
    library_kinds: list[str]

    def status(self) -> ProviderStatus: ...
    def ref_for_uri(self, uri: str) -> str | None: ...
    async def search(
        self, q: str, kinds: list[str], limit: int, cursor: str | None = None
    ) -> dict[str, Page]: ...
    async def library(self, kind: str, cursor: str | None = None) -> Page: ...
    async def item(self, ref: str) -> Item: ...
    async def children(self, ref: str, cursor: str | None = None) -> Page: ...
    async def home(self) -> list[Shelf]: ...
    async def links(self, ref: str) -> dict[str, Item | None]: ...
    async def artist(self, ref: str) -> tuple[Item, list[Item], list[Item]]: ...
    async def radio(self, ref: str) -> list[Item]: ...
    async def episode(self, ref: str) -> Item | None:
        """The item if it is a podcast episode (they play outside the queue)."""
        ...
    async def direct_play(self, ref: str) -> DirectPlay | None:
        """The item as a stream address, for speakers that refuse its Sonos uri."""
        ...
    async def sonos_target(self, ref: str) -> PlayTarget: ...
    async def sonos_targets(self, refs: list[str]) -> list[PlayTarget]: ...
    async def create_playlist(self, name: str) -> Item: ...
    async def rename_playlist(self, ref: str, name: str) -> None: ...
    async def delete_playlist(self, ref: str) -> None: ...
    async def add_to_playlist(
        self, ref: str, refs: list[str], position: int | None = None
    ) -> list[str] | None: ...
    async def remove_from_playlist(self, ref: str, entries: list[str]) -> None: ...
    async def reorder_playlist(self, ref: str, entries: list[str]) -> None: ...
    async def save(self, ref: str) -> None: ...
    async def unsave(self, ref: str) -> None: ...
    async def connect(self, body: dict[str, Any]) -> dict[str, Any]: ...
    async def complete(self, body: dict[str, Any]) -> dict[str, Any]: ...
    async def disconnect(self, which: str | None = None) -> None: ...


def _unsupported(what: str) -> NotSupported:
    return NotSupported(f"{what} is not supported by this provider")


class ProviderBase:
    """Every operation raises NotSupported until a provider overrides it."""

    id = ""
    name = ""
    capabilities: set[Capability] = set()
    library_kinds: list[str] = []
    # True when entry ids encode position + version, so every write makes them stale.
    positional_entries = False

    def status(self) -> ProviderStatus:
        return "connected"

    async def sonos_linked(self) -> bool | None:
        """Whether Sonos can play from this account; None when it doesn't apply."""
        return None

    def ref_for_uri(self, uri: str) -> str | None:
        return None

    async def search(self, q, kinds, limit, cursor=None) -> dict[str, Page]:
        raise _unsupported("search")

    async def library(self, kind, cursor=None) -> Page:
        raise _unsupported("library")

    async def item(self, ref) -> Item:
        raise _unsupported("item")

    async def children(self, ref, cursor=None) -> Page:
        raise _unsupported("children")

    async def home(self) -> list[Shelf]:
        raise _unsupported("home")

    async def links(self, ref) -> dict[str, Item | None]:
        raise _unsupported("links")

    async def artist(self, ref) -> tuple[Item, list[Item], list[Item]]:
        raise _unsupported("artist")

    async def episode(self, ref) -> Item | None:
        return None

    async def direct_play(self, ref) -> DirectPlay | None:
        return None

    async def radio(self, ref) -> list[Item]:
        raise _unsupported("radio")

    async def sonos_target(self, ref) -> PlayTarget:
        raise _unsupported("playback")

    async def sonos_targets(self, refs: list[str]) -> list[PlayTarget]:
        return [await self.sonos_target(ref) for ref in refs]

    async def create_playlist(self, name) -> Item:
        raise _unsupported("create_playlist")

    async def rename_playlist(self, ref, name) -> None:
        raise _unsupported("rename_playlist")

    async def delete_playlist(self, ref) -> None:
        raise _unsupported("delete_playlist")

    async def add_to_playlist(self, ref, refs, position=None) -> list[str] | None:
        raise _unsupported("add_to_playlist")

    async def remove_from_playlist(self, ref, entries) -> None:
        raise _unsupported("remove_from_playlist")

    async def reorder_playlist(self, ref, entries) -> None:
        raise _unsupported("reorder_playlist")

    async def save(self, ref) -> None:
        raise _unsupported("save")

    async def unsave(self, ref) -> None:
        raise _unsupported("unsave")

    async def connect(self, body) -> dict[str, Any]:
        raise _unsupported("connect")

    async def complete(self, body) -> dict[str, Any]:
        raise _unsupported("complete")

    async def disconnect(self, which=None) -> None:
        raise _unsupported("disconnect")
