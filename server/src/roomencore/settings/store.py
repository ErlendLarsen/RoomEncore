"""Typed settings over the `settings` table (JSON values)."""

from __future__ import annotations

import json
import sqlite3
from dataclasses import asdict, dataclass
from typing import Literal

Source = Literal["manual", "device", "ha"]
EXPLICIT: frozenset[str] = frozenset({"manual", "device"})


@dataclass(frozen=True)
class Location:
    lat: float
    lon: float
    tz: str
    source: Source


class SettingsStore:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn

    def location(self) -> Location | None:
        value = self._get("location")
        return Location(**value) if isinstance(value, dict) else None

    def set_location(self, loc: Location) -> bool:
        """Save `loc`. HA never overrides a location the user chose; returns False then."""
        current = self.location()
        if loc.source == "ha" and current is not None and current.source in EXPLICIT:
            return False
        self._put("location", asdict(loc))
        return True

    def country(self) -> str | None:
        value = self._get("country")
        return value if isinstance(value, str) else None

    def set_country(self, country: str | None) -> None:
        self._put("country", country.lower() if country else None)

    def history_enabled(self) -> bool:
        return self._get("history_enabled") is not False

    def set_history_enabled(self, enabled: bool) -> None:
        self._put("history_enabled", enabled)

    def tidy_queue(self) -> bool:
        """Played songs leave the queue by themselves (on unless turned off)."""
        return self._get("tidy_queue") is not False

    def set_tidy_queue(self, enabled: bool) -> None:
        self._put("tidy_queue", enabled)

    def away_mode(self) -> bool:
        return self._get("away_mode") is True

    def set_away_mode(self, enabled: bool) -> None:
        self._put("away_mode", enabled)

    def home_layout(self) -> list[dict] | None:
        """The stored Home sections, or None for the default."""
        value = self._get("home_layout")
        return value if isinstance(value, list) else None

    def set_home_layout(self, sections: list[dict] | None) -> None:
        self._put("home_layout", sections)

    def pins(self) -> dict[str, list[dict]]:
        """The pinned lists, keyed `radio` or a provider id; see music/pins.py."""
        value = self._get("pins")
        return value if isinstance(value, dict) else {}

    def set_pins(self, list_id: str, items: list[dict]) -> None:
        lists = {**self.pins(), list_id: items}
        self._put("pins", {k: v for k, v in lists.items() if v})

    def public_url(self) -> str | None:
        value = self._get("public_url")
        return value if isinstance(value, str) else None

    def set_public_url(self, url: str | None) -> None:
        self._put("public_url", url)

    def _get(self, key: str) -> object:
        row = self._conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
        return json.loads(row[0]) if row else None

    def _put(self, key: str, value: object) -> None:
        with self._conn:
            if value is None:
                self._conn.execute("DELETE FROM settings WHERE key = ?", (key,))
            else:
                self._conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                                   (key, json.dumps(value)))
