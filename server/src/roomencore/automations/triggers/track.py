"""Fires once per track change when title/artist/album contains some text."""
from __future__ import annotations

from roomencore.automations.diff import group_of, track_uri
from roomencore.automations.registry import Field, TypeSpec
from roomencore.errors import InvalidRequest
from roomencore.model import Group, HouseholdState


def _groups(cfg: dict, state: HouseholdState) -> list[Group]:
    if cfg.get("speaker"):
        g = group_of(state, cfg["speaker"])
        return [g] if g else []
    return list(state.groups.values())


def on_state(cfg: dict, prev: HouseholdState, cur: HouseholdState) -> bool:
    needle = cfg["match"].casefold()
    for g in _groups(cfg, cur):
        if g.track is None or track_uri(prev.groups.get(g.id)) == g.track.uri:
            continue
        if needle in (getattr(g.track, cfg["field"]) or "").casefold():
            return True
    return False


def _check(cfg: dict) -> None:
    if not cfg["match"].strip():
        raise InvalidRequest("track: match text is empty")


SPEC = TypeSpec("track", "Song matches", [
    Field("speaker", "speaker", required=False, label="Speaker"),
    Field("field", "enum", options=("title", "artist", "album"), label="Match on"),
    Field("match", "text", label="Contains"),
], extra_check=_check)
