"""Fires when a playlist starts: directly (RoomEncore started it) or by track lookup.

The engine uses `new_track_uris` + `matches_track` against the playlist's cached
track URIs to catch playlists started from other apps.
"""
from __future__ import annotations

from roomencore.automations.diff import group_of, track_uri
from roomencore.automations.registry import Field, TypeSpec
from roomencore.model import HouseholdState
from roomencore.state import Event, SourceStarted


def _in_speaker(cfg: dict, state: HouseholdState, group_id: str) -> bool:
    if not cfg.get("speaker"):
        return True
    g = group_of(state, cfg["speaker"])
    return g is not None and g.id == group_id


def on_event(cfg: dict, event: Event, cur: HouseholdState) -> bool:
    if not isinstance(event, SourceStarted):
        return False
    if cfg["playlist_id"] not in (event.item_id, event.uri):
        return False
    return _in_speaker(cfg, cur, event.group_id)


def new_track_uris(cfg: dict, prev: HouseholdState, cur: HouseholdState) -> list[str]:
    out = []
    for g in cur.groups.values():
        uri = track_uri(g)
        if uri and uri != track_uri(prev.groups.get(g.id)) and _in_speaker(cfg, cur, g.id):
            out.append(uri)
    return out


def matches_track(cfg: dict, uri: str | None, items: set[str]) -> bool:
    return uri is not None and uri in items


SPEC = TypeSpec("playlist", "Playlist starts", [
    Field("speaker", "speaker", required=False, label="Speaker"),
    Field("playlist_id", "playlist", label="Playlist"),
    Field("playlist_title", "text", required=False, label="Playlist name"),
])
