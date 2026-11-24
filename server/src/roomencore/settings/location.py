"""Time zone resolution and validation for the saved location."""

from __future__ import annotations

from datetime import datetime
from functools import cache
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones

from roomencore.settings.store import SettingsStore


def tz(settings: SettingsStore) -> ZoneInfo | object:
    """The saved location's time zone, else the server's local one."""
    loc = settings.location()
    if loc is not None:
        try:
            return ZoneInfo(loc.tz)
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return datetime.now().astimezone().tzinfo


@cache
def timezones() -> list[str]:
    return sorted(available_timezones())


def valid_tz(name: str) -> bool:
    return name in timezones()
