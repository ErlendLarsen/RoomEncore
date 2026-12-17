import pytest

URL = "/api/v1/settings"
OSLO = {"lat": 59.9, "lon": 10.7, "tz": "Europe/Oslo", "source": "device"}


def test_empty_settings(client):
    # The test client turns tidy_queue off; the store's default (on) is in test_queue_tidy.
    assert client.get(URL).json() == {"location": None, "country": None, "history_enabled": True,
                                      "tidy_queue": False, "away_mode": False, "public_url": None}


def test_tidy_queue_round_trip(client):
    assert client.put(f"{URL}/tidy-queue", json={"enabled": True}).json()["tidy_queue"] is True
    assert client.put(f"{URL}/tidy-queue", json={"enabled": "yes"}).status_code == 422
    assert client.get(URL).json()["tidy_queue"] is True


def test_set_location_round_trip(client):
    response = client.put(f"{URL}/location", json=OSLO)
    assert response.status_code == 200
    assert client.get(URL).json()["location"] == OSLO


def test_invalid_tz_is_400(client):
    response = client.put(f"{URL}/location", json={**OSLO, "tz": "Mars/Base"})
    assert response.status_code == 400


def test_lat_out_of_range_rejected(client):
    assert client.put(f"{URL}/location", json={**OSLO, "lat": 91}).status_code in (400, 422)


def test_ha_push_does_not_override_device(client):
    client.put(f"{URL}/location", json=OSLO)
    response = client.put(f"{URL}/location", json={**OSLO, "lat": 1.0, "source": "ha"})
    assert response.status_code == 200 and response.json() == {"accepted": False}
    assert client.get(URL).json()["location"]["lat"] == 59.9


def test_country(client):
    assert client.put(f"{URL}/country", json={"country": "NO"}).status_code == 200
    assert client.get(URL).json()["country"] == "no"
    client.put(f"{URL}/country", json={"country": None})
    assert client.get(URL).json()["country"] is None


def test_timezones(client):
    zones = client.get(f"{URL}/timezones").json()
    assert "Europe/Oslo" in zones and zones == sorted(zones)


def test_settings_needs_token(client):
    assert client.get(URL, headers={"Authorization": ""}).status_code == 401


async def test_startup_takes_ha_location_only_when_unset(tmp_path, monkeypatch):
    from roomencore import app as app_module
    from roomencore.config import Settings
    from roomencore.db import open_db
    from roomencore.settings.store import Location, SettingsStore
    from roomencore.state import StateStore

    ha = Location(1.0, 2.0, "UTC", "ha")

    async def fake_core_location(token):
        return ha
    monkeypatch.setattr(app_module, "core_location", fake_core_location)
    store = SettingsStore(open_db(tmp_path / "db.sqlite"))
    settings = Settings(data_dir=tmp_path, token="t", supervisor_token="sup")
    await app_module._ha_location(settings, store, StateStore())
    assert store.location() == ha
    store.set_location(Location(3.0, 4.0, "UTC", "device"))
    await app_module._ha_location(settings, store, StateStore())
    assert store.location().source == "device"


def test_history_toggle(client):
    r = client.put(f"{URL}/history", json={"enabled": False})
    assert r.status_code == 200 and r.json()["history_enabled"] is False
    assert client.get(URL).json()["history_enabled"] is False


def test_history_toggle_needs_bool(client):
    assert client.put(f"{URL}/history", json={"enabled": "nope"}).status_code in (400, 422)


def test_away_toggle(client):
    assert client.get(URL).json()["away_mode"] is False
    r = client.put(f"{URL}/away", json={"enabled": True})
    assert r.status_code == 200 and r.json()["away_mode"] is True
    assert client.get(URL).json()["away_mode"] is True


def test_away_toggle_needs_bool(client):
    assert client.put(f"{URL}/away", json={"enabled": "nope"}).status_code in (400, 422)


def test_public_url_round_trip(client):
    assert client.get(URL).json()["public_url"] is None
    events = []
    client.app.state.store.settings_changed = lambda: events.append(1)
    r = client.put(f"{URL}/public-url", json={"url": "https://music.example.com/"})
    assert r.status_code == 200 and r.json()["public_url"] == "https://music.example.com"
    assert client.get(URL).json()["public_url"] == "https://music.example.com"
    assert events == [1]
    client.put(f"{URL}/public-url", json={"url": "http://192.168.1.5:8099"})
    assert client.get(URL).json()["public_url"] == "http://192.168.1.5:8099"
    client.put(f"{URL}/public-url", json={"url": None})
    assert client.get(URL).json()["public_url"] is None


@pytest.mark.parametrize("url", ["ftp://x.com", "music.example.com", "https://x.com/path",
                                 "https://x.com?a=1", "https://x.com/#f", "http://"])
def test_public_url_rejects_bad_urls(client, url):
    r = client.put(f"{URL}/public-url", json={"url": url})
    assert r.status_code == 400 and r.json()["error"] == "invalid_request"
