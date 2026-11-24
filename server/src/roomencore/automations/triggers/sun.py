"""Fires at sunrise or sunset plus an offset, at the configured location."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from astral import LocationInfo
from astral.sun import sunrise, sunset

from roomencore.automations.registry import Field, TypeSpec
from roomencore.settings.store import Location


def sun_time(loc: Location, day: date, event: str) -> datetime | None:
    """Sunrise/sunset in the location's timezone, or None when the sun never does it."""
    tz = ZoneInfo(loc.tz)
    info = LocationInfo(timezone=loc.tz, latitude=loc.lat, longitude=loc.lon)
    fn = sunrise if event == "sunrise" else sunset
    try:
        return fn(info.observer, date=day, tzinfo=tz)
    except ValueError:
        return None


def on_minute(cfg: dict, now: datetime, loc: Location | None) -> bool:
    if loc is None:
        return False
    local = now.astimezone(ZoneInfo(loc.tz))
    at = sun_time(loc, local.date(), cfg["event"])
    if at is None:
        return False
    at += timedelta(minutes=cfg.get("offset_min") or 0)
    return at.strftime("%Y-%m-%d %H:%M") == local.strftime("%Y-%m-%d %H:%M")


SPEC = TypeSpec("sun", "Sunrise or sunset", [
    Field("event", "enum", options=("sunrise", "sunset"), label="Event"),
    Field("offset_min", "number", required=False, min=-720, max=720, label="Offset (minutes)"),
], needs_location=True)
