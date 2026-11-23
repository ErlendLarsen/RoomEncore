"""Fires at a wall-clock minute, optionally on given weekdays (Mon=0)."""
from __future__ import annotations

from datetime import datetime

from roomencore.automations.registry import Field, TypeSpec
from roomencore.settings.store import Location


def on_minute(cfg: dict, now: datetime, loc: Location | None) -> bool:
    days = cfg.get("weekdays") or []
    if days and now.weekday() not in days:
        return False
    return now.strftime("%H:%M") == cfg["at"]


SPEC = TypeSpec("time", "At a time", [
    Field("at", "time", label="Time"),
    Field("weekdays", "weekdays", required=False, label="Days"),
])
