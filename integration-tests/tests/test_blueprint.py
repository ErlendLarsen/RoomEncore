"""The presence blueprint: zone.home occupancy drives away mode and optional automations."""

from __future__ import annotations

import shutil
from datetime import timedelta
from pathlib import Path

from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from tests.fake_server import FakeServer
from tests.test_automations import calls, loaded  # noqa: F401  (fixture)

BLUEPRINT = (Path(__file__).resolve().parents[2]
             / "blueprints/automation/roomencore/presence_away_mode.yaml")
AWAY = ("PUT", "/api/v1/settings/away")
RUN = ("POST", "/api/v1/automations/a1/run")


async def use_blueprint(hass: HomeAssistant, **inputs: str) -> None:
    target = Path(hass.config.path("blueprints/automation/roomencore"))
    target.mkdir(parents=True, exist_ok=True)
    shutil.copy(BLUEPRINT, target)
    hass.states.async_set("zone.home", "1")
    assert await async_setup_component(hass, "automation", {"automation": {
        "use_blueprint": {"path": "roomencore/presence_away_mode.yaml", "input": inputs}}})
    await hass.async_block_till_done()


async def elapse(hass: HomeAssistant, minutes: int) -> None:
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(minutes=minutes))
    await hass.async_block_till_done()


def seen(server: FakeServer) -> list[tuple[str, str, object]]:
    return [(m, p, b) for m, p, b in calls(server, "/api/v1/") if (m, p) in (AWAY, RUN)]


async def test_leave_after_delay(hass, loaded, fake_server) -> None:  # noqa: F811
    await use_blueprint(hass, leave_automation="button.roomencore_run_a1")
    hass.states.async_set("zone.home", "0")
    await hass.async_block_till_done()
    assert seen(fake_server) == []
    await elapse(hass, 11)
    assert seen(fake_server) == [(*RUN, None), (*AWAY, {"enabled": True})]


async def test_arrive(hass, loaded, fake_server) -> None:  # noqa: F811
    await use_blueprint(hass, arrive_automation="button.roomencore_run_a1")
    hass.states.async_set("zone.home", "0")
    await hass.async_block_till_done()
    hass.states.async_set("zone.home", "1")
    await hass.async_block_till_done()
    assert seen(fake_server) == [(*AWAY, {"enabled": False}), (*RUN, None)]


async def test_only_away_switch_without_optional_inputs(hass, loaded, fake_server) -> None:  # noqa: F811
    await use_blueprint(hass)
    hass.states.async_set("zone.home", "0")
    await elapse(hass, 11)
    hass.states.async_set("zone.home", "1")
    await hass.async_block_till_done()
    assert seen(fake_server) == [(*AWAY, {"enabled": True}), (*AWAY, {"enabled": False})]


async def test_short_absence_does_nothing(hass, loaded, fake_server) -> None:  # noqa: F811
    await use_blueprint(hass, leave_automation="button.roomencore_run_a1")
    hass.states.async_set("zone.home", "0")
    await elapse(hass, 5)
    hass.states.async_set("zone.home", "1")
    await elapse(hass, 20)
    assert (*AWAY, {"enabled": True}) not in seen(fake_server)
    assert (*RUN, None) not in seen(fake_server)
