"""Fires when a speaker starts or stops playing. `for_min` is handled by the engine."""
from __future__ import annotations

from typing import Literal

from roomencore.automations.diff import group_of, is_playing
from roomencore.automations.registry import Field, TypeSpec
from roomencore.model import HouseholdState

Edge = Literal["start", "stop"]


def edge(cfg: dict, prev: HouseholdState, cur: HouseholdState) -> Edge | None:
    was = is_playing(group_of(prev, cfg["speaker"]))
    now = is_playing(group_of(cur, cfg["speaker"]))
    if was == now:
        return None
    return "start" if now else "stop"


def wanted(cfg: dict) -> Edge:
    return "start" if cfg["state"] == "started" else "stop"


def on_state(cfg: dict, prev: HouseholdState, cur: HouseholdState) -> bool:
    if cfg.get("for_min"):
        return False
    return edge(cfg, prev, cur) == wanted(cfg)


SPEC = TypeSpec("playback", "Speaker starts or stops", [
    Field("speaker", "speaker", label="Speaker"),
    Field("state", "enum", options=("started", "stopped"), label="When it"),
    Field("for_min", "number", required=False, min=1, max=1440, label="For (minutes)"),
])
