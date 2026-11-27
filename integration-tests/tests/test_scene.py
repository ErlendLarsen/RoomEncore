from __future__ import annotations

import logging
from typing import Any

import pytest
from homeassistant.const import STATE_UNAVAILABLE
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from tests.conftest import wait_for
from tests.fake_server import FakeServer
from tests.test_init import make_entry

JAZZ = "scene.roomencore_evening_jazz"
MORNING = "scene.roomencore_morning"


def scene(sid: str, name: str) -> dict[str, Any]:
    return {"id": sid, "name": name, "coordinator_speaker_id": "RINCON_A",
            "speakers": [{"speaker_id": "RINCON_A", "volume": 20}], "source": None,
            "shuffle": False, "repeat": "off"}


@pytest.fixture
async def scenes(hass: HomeAssistant, fake_server: FakeServer):
    listed = [scene("evening-jazz", "Evening Jazz")]
    fake_server.on("GET", "/api/v1/scenes", lambda request, body: (200, listed))
    fake_server.reply("POST", "/api/v1/scenes/{sid}/play", 202, {"accepted": True})
    entry = make_entry(hass, fake_server)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await wait_for(lambda: fake_server.ws_connects == 1)
    yield listed
    await hass.config_entries.async_unload(entry.entry_id)


async def changed(hass: HomeAssistant, server: FakeServer, check) -> None:
    await server.send({"type": "scenes_changed"})
    await wait_for(check)
    await hass.async_block_till_done()


async def test_one_entity_per_scene_with_slug_id(hass: HomeAssistant, scenes) -> None:
    # Server ids are slugs ("evening-jazz"); the entity id is HA's slug of it.
    state = hass.states.get(JAZZ)
    assert state is not None
    assert state.name == "Evening Jazz"


async def test_scenes_follow_scenes_changed(hass: HomeAssistant, fake_server: FakeServer,
                                           scenes) -> None:
    scenes.append(scene("morning", "Morning"))
    await changed(hass, fake_server, lambda: hass.states.get(MORNING) is not None)

    scenes[0] = scene("evening-jazz", "Late Jazz")
    await changed(hass, fake_server, lambda: hass.states.get(JAZZ).name == "Late Jazz")
    assert hass.states.get(JAZZ).name == "Late Jazz"  # same entity id after a rename

    del scenes[0]
    await changed(hass, fake_server, lambda: hass.states.get(JAZZ) is None)
    assert er.async_get(hass).async_get(JAZZ) is None
    assert hass.states.get(MORNING) is not None


async def test_failed_fetch_warns_once_per_outage(hass: HomeAssistant, fake_server: FakeServer,
                                                 scenes, caplog) -> None:
    def fetches() -> int:
        return sum(1 for r in fake_server.requests if (r.method, r.path) == (
            "GET", "/api/v1/scenes"))

    def warnings() -> list[logging.LogRecord]:
        return [r for r in caplog.records
                if r.name == "custom_components.roomencore.scene"
                and r.levelno == logging.WARNING]

    fake_server.reply("GET", "/api/v1/scenes", 500, {"detail": "boom"})
    caplog.set_level(logging.DEBUG)
    for _ in range(2):
        before = fetches()
        await changed(hass, fake_server, lambda b=before: fetches() > b)
    assert len(warnings()) == 1
    assert fake_server.token not in caplog.text

    fake_server.on("GET", "/api/v1/scenes", lambda request, body: (200, scenes))
    before = fetches()
    await changed(hass, fake_server, lambda: fetches() > before)
    fake_server.reply("GET", "/api/v1/scenes", 500, {"detail": "boom"})
    before = fetches()
    await changed(hass, fake_server, lambda: fetches() > before)
    assert len(warnings()) == 2  # a new outage warns again


async def test_activate_plays_the_scene(hass: HomeAssistant, fake_server: FakeServer,
                                        scenes) -> None:
    await hass.services.async_call("scene", "turn_on", {"entity_id": JAZZ}, blocking=True)
    assert [(r.method, r.path) for r in fake_server.requests if r.method == "POST"] == [
        ("POST", "/api/v1/scenes/evening-jazz/play")]


async def test_unavailable_while_disconnected(hass: HomeAssistant, fake_server: FakeServer,
                                              scenes) -> None:
    scenes.append(scene("morning", "Morning"))  # changed while we were away
    await fake_server.drop_ws()
    await wait_for(lambda: hass.states.get(JAZZ).state == STATE_UNAVAILABLE)
    await wait_for(lambda: hass.states.get(JAZZ).state != STATE_UNAVAILABLE, timeout=10)
    await wait_for(lambda: hass.states.get(MORNING) is not None)  # refetched on reconnect
