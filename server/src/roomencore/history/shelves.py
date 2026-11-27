"""History-backed lookups shared by the history API and the Home shelves.

Items come from stored rows, never a provider, so Home never waits on one.
"""

from __future__ import annotations

from roomencore.history.store import HistoryStore, Play
from roomencore.history.suggest import WINDOW_S, Suggestion, suggest
from roomencore.music.model import Shelf
from roomencore.music.ref_registry import Registry
from roomencore.settings import location

SHELF_LIMIT = 12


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
    usually = [s.play for s in suggestions(history, settings_store, store, registry,
                                           now, SHELF_LIMIT)]
    seen = {p.ref for p in usually}
    recent: list[Play] = [p for p in history.recent(SHELF_LIMIT + len(usually), None)
                          if p.ref not in seen][:SHELF_LIMIT]
    shelves = [("Usually played now", usually, "suggestions"),
               ("Recently played", recent, "recent")]
    return [Shelf(title, "roomencore", [p.to_item() for p in plays], section)
            for title, plays, section in shelves if plays]
