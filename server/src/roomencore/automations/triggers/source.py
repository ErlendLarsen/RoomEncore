"""Fires when a speaker switches to a kind of source: TV, line-in, radio or a service."""
from __future__ import annotations

from roomencore.automations.diff import group_of, track_uri
from roomencore.automations.registry import Field, TypeSpec
from roomencore.automations.sources import kind_of
from roomencore.model import HouseholdState


def on_state(cfg: dict, prev: HouseholdState, cur: HouseholdState) -> bool:
    before = kind_of(track_uri(group_of(prev, cfg["speaker"])))
    after = kind_of(track_uri(group_of(cur, cfg["speaker"])))
    return after == cfg["kind"] and before != after


SPEC = TypeSpec("source", "Source switches to", [
    Field("speaker", "speaker", label="Speaker"),
    Field("kind", "enum", options=("tv", "line_in", "radio", "service"), label="Source"),
])
