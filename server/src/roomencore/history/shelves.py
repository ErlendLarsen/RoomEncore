"""History-backed lookups shared by the history API and the Home shelves.

Items come from stored rows, never a provider, so Home never waits on one.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import replace

from roomencore.history.store import HistoryStore, Play
from roomencore.history.suggest import WINDOW_S, Suggestion, suggest
from roomencore.music.model import Capability, Item, Shelf
from roomencore.music.ref_registry import Registry
from roomencore.settings import location

log = logging.getLogger(__name__)
SHELF_LIMIT = 12
LOOKUP_TIMEOUT_S = 5


def now_playing_refs(store, registry: Registry, speaker_id: str | None = None) -> set[str]:
    refs: set[str] = set()
    for group in store.snapshot().groups.values():
        if group.playback != "playing" or group.track is None or not group.track.uri:
            continue
        if speaker_id is not None and speaker_id not in group.member_ids:
            continue
        ref = registry.ref_for_uri(group.track.uri)
        if ref is not None:
            refs.add(ref)
    return refs


def suggestions(history: HistoryStore, settings_store, store, registry: Registry,
                now: float, limit: int, speaker_id: str | None = None) -> list[Suggestion]:
    plays = history.plays_since(now - WINDOW_S)
    return suggest(plays, now, location.tz(settings_store), limit, speaker_id,
                   exclude_refs=now_playing_refs(store, registry, speaker_id))


def local_shelves(history: HistoryStore, settings_store, store, registry: Registry,
                  now: float) -> list[Shelf]:
    if not settings_store.history_enabled():
        return []
    usually = [s.play for s in suggestions(history, settings_store, store, registry,
                                           now, SHELF_LIMIT)]
    seen = {p.ref for p in usually}
    recent: list[Play] = [p for p in history.recent(SHELF_LIMIT + len(usually), None)
                          if p.ref not in seen][:SHELF_LIMIT]
    shelves = [("Usually played now", usually, "suggestions"),
               ("Recently played", recent, "recent")]
    return [Shelf(title, "roomencore", [_openable(p.to_item(), registry) for p in plays], section)
            for title, plays, section in shelves if plays]


def _openable(item: Item, registry: Registry) -> Item:
    """Albums and listable playlists open while their service is connected.

    A Sonos favourite has no track list. Playlists are listable where they are editable: the
    Sonos link alone has neither.
    """
    if item.kind not in ("album", "playlist"):
        return item
    if item.provider == "sonos" and (item.kind == "album" or ":fav:" in item.ref):
        return item
    found = registry.peek(item.provider)
    if found is None or found.status() != "connected":
        return item
    if item.kind == "playlist" and Capability.PLAYLIST_EDIT not in found.capabilities:
        return item
    return replace(item, browsable=True)


async def with_album_refs(shelves: list[Shelf], registry: Registry) -> list[Shelf]:
    """Name the Spotify album behind a played Sonos favourite, as the favourites listing does."""
    sonos = registry.peek("sonos")
    if sonos is None or not any(i.kind == "album" and i.provider == "sonos"
                                for s in shelves for i in s.items):
        return shelves
    try:
        page = await asyncio.wait_for(sonos.library("favourites"), LOOKUP_TIMEOUT_S)
    except Exception as exc:  # noqa: BLE001 - without it the tile just plays
        log.debug("favourites lookup failed: %s", type(exc).__name__)
        return shelves
    refs = {i.ref: i.album_ref for i in page.items if i.album_ref}
    return [replace(s, items=[replace(i, album_ref=refs[i.ref]) if i.ref in refs else i
                              for i in s.items]) for s in shelves]
