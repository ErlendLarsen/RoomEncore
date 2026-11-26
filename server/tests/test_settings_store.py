from zoneinfo import ZoneInfo

from roomencore.db import open_db
from roomencore.settings.location import tz
from roomencore.settings.store import Location, SettingsStore

OSLO = Location(59.9, 10.7, "Europe/Oslo", "manual")


def _store(tmp_path):
    return SettingsStore(open_db(tmp_path / "db.sqlite"))


def test_empty(tmp_path):
    store = _store(tmp_path)
    assert store.location() is None and store.country() is None


def test_ha_does_not_override_manual(tmp_path):
    store = _store(tmp_path)
    assert store.set_location(OSLO) is True
    assert store.set_location(Location(1.0, 2.0, "UTC", "ha")) is False
    assert store.location() == OSLO


def test_ha_accepted_when_nothing_saved_or_ha(tmp_path):
    store = _store(tmp_path)
    ha = Location(1.0, 2.0, "UTC", "ha")
    assert store.set_location(ha) is True
    assert store.set_location(Location(3.0, 4.0, "UTC", "ha")) is True
    assert store.location().lat == 3.0


def test_country_round_trip_and_persists(tmp_path):
    store = _store(tmp_path)
    store.set_country("no")
    assert SettingsStore(store._conn).country() == "no"
    store.set_country(None)
    assert store.country() is None


def test_tz_uses_location_else_local(tmp_path):
    store = _store(tmp_path)
    assert tz(store) is not None
    store.set_location(OSLO)
    assert tz(store) == ZoneInfo("Europe/Oslo")


def test_history_enabled_default_and_round_trip(tmp_path):
    s = _store(tmp_path)
    assert s.history_enabled() is True
    s.set_history_enabled(False)
    assert SettingsStore(s._conn).history_enabled() is False  # persisted


def test_away_mode_default_and_round_trip(tmp_path):
    s = _store(tmp_path)
    assert s.away_mode() is False
    s.set_away_mode(True)
    assert SettingsStore(s._conn).away_mode() is True  # persisted


def test_home_layout_round_trip(tmp_path):
    store = _store(tmp_path)
    assert store.home_layout() is None
    store.set_home_layout([{"kind": "recent", "provider": "apple"}])
    assert store.home_layout() == [{"kind": "recent", "provider": "apple"}]
    store.set_home_layout(None)
    assert store.home_layout() is None
