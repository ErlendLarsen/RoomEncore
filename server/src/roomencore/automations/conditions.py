"""Condition types. All must hold for a triggered automation to run."""
from __future__ import annotations

from dataclasses import replace
from datetime import datetime

from roomencore.automations.diff import group_of, is_playing
from roomencore.automations.registry import Field, Registry, TypeSpec
from roomencore.model import HouseholdState


def time_window(cfg: dict, state: HouseholdState, now: datetime) -> bool:
    """Inside [from, to); a window whose end is before its start wraps past midnight."""
    t, start, end = now.strftime("%H:%M"), cfg["from"], cfg["to"]
    if start <= end:
        return start <= t < end
    return t >= start or t < end


def weekdays(cfg: dict, state: HouseholdState, now: datetime) -> bool:
    return now.weekday() in cfg["days"]


def speaker_playing(cfg: dict, state: HouseholdState, now: datetime) -> bool:
    return is_playing(group_of(state, cfg["speaker"])) == cfg["playing"]


SPECS = (
    (TypeSpec("time_window", "Between times", [
        Field("from", "time", label="From"), Field("to", "time", label="To")]), time_window),
    (TypeSpec("weekdays", "On days", [Field("days", "weekdays", label="Days")]), weekdays),
    (TypeSpec("speaker_playing", "Speaker is playing", [
        Field("speaker", "speaker", label="Speaker"), Field("playing", "bool", label="Playing")]),
     speaker_playing),
)


def register(reg: Registry) -> None:
    for spec, fn in SPECS:
        reg.add("conditions", replace(spec, impl=fn))
