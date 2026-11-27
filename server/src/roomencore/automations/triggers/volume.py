"""Fires when a speaker's volume crosses from at-or-below a level to above it."""
from __future__ import annotations

from roomencore.automations.registry import Field, TypeSpec
from roomencore.model import HouseholdState


def _vol(state: HouseholdState, speaker_id: str) -> int | None:
    r = state.speakers.get(speaker_id)
    return r.volume if r is not None else None


def on_state(cfg: dict, prev: HouseholdState, cur: HouseholdState) -> bool:
    before, after = _vol(prev, cfg["speaker"]), _vol(cur, cfg["speaker"])
    if before is None or after is None:
        return False
    return before <= cfg["level"] < after


SPEC = TypeSpec("volume_above", "Volume goes above", [
    Field("speaker", "speaker", label="Speaker"),
    Field("level", "number", min=0, max=100, label="Level"),
])
