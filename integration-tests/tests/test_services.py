from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
import voluptuous as vol
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.util.yaml import load_yaml

from custom_components.roomencore import services
from custom_components.roomencore.art_url import cover_url
from custom_components.roomencore.const import DOMAIN
from tests.conftest import wait_for
from tests.fake_server import FakeServer
from tests.test_init import make_entry
from tests.test_media_player import KITCHEN, LIVING, household

ITEM = {"id": "fav1", "title": "Jazz FM", "subtitle": None, "art_url": None,
        "kind": "favorite", "service": "sonos", "uri": "x-sonosapi-radio:jazz",
        "metadata": "<DIDL-Lite/>", "queueable": True}
SECTIONS = [{"kind": "track", "items": [ITEM]}]
QUEUE = {"items": [{"position": 0, "track": {"title": "Song"}}], "total": 1,
         "queue_version": 3}
HISTORY = {"items": [{"ref": "spotify:track:1", "title": "Song"}]}


async def setup(hass: HomeAssistant, server: FakeServer):
    entry = make_entry(hass, server)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await wait_for(lambda: server.ws_connects >= 1)
    return entry


@pytest.fixture
async def loaded(hass: HomeAssistant, fake_server: FakeServer):
    fake_server.state = household()
    fake_server.reply("GET", "/api/v1/scenes", 200, [])
    fake_server.reply("GET", "/api/v1/music/search", 200, {"sections": SECTIONS})
    fake_server.reply("GET", "/api/v1/library/playlists", 200, {"items": [ITEM]})
    fake_server.reply("GET", "/api/v1/library/favorites", 200, {"items": [ITEM]})
    fake_server.reply("GET", "/api/v1/groups/{g}/queue", 200, QUEUE)
    fake_server.reply("GET", "/api/v1/history/recent", 200, HISTORY)
    fake_server.reply("GET", "/api/v1/suggestions", 200, HISTORY)
    fake_server.reply("POST", "/api/v1/groups/{g}/queue", 202, {"accepted": True})
    fake_server.reply("POST", "/api/v1/library/playlists/{p}/items", 204)
    fake_server.reply("POST", "/api/v1/scenes/{s}/play", 202, {"accepted": True})
    fake_server.reply("POST", "/api/v1/groups/{g}/crossfade", 204)
    fake_server.reply("POST", "/api/v1/groups/{g}/sleep-timer", 204)
    fake_server.reply("POST", "/api/v1/speakers/{r}/eq", 204)
    entry = await setup(hass, fake_server)
    yield entry
    await hass.config_entries.async_unload(entry.entry_id)


async def act(hass: HomeAssistant, service: str, response: bool = False, **data: Any):
    return await hass.services.async_call(DOMAIN, service, data, blocking=True,
                                          return_response=response)


def sent(server: FakeServer) -> list[tuple[str, str, Any]]:
    return [(r.method, r.path, r.body) for r in server.requests
            if r.method in ("POST", "PUT", "DELETE") and r.path != "/api/v1/settings/location"]


def got(server: FakeServer, prefix: str) -> list[str]:
    return [r.path for r in server.requests if r.method == "GET" and r.path.startswith(prefix)]


async def test_search_returns_sections(hass: HomeAssistant, fake_server: FakeServer,
                                       loaded) -> None:
    result = await act(hass, "search", True, query="miles davis", kinds=["track", "album"],
                       limit=5)
    assert result == {"sections": SECTIONS}
    assert got(fake_server, "/api/v1/music/search") == [
        "/api/v1/music/search?q=miles+davis&kinds=track,album&limit=5"]


async def test_search_defaults_to_server_kinds(hass: HomeAssistant, fake_server: FakeServer,
                                               loaded) -> None:
    await act(hass, "search", True, query="x")
    assert got(fake_server, "/api/v1/music/search") == ["/api/v1/music/search?q=x"]


async def test_library_lists(hass: HomeAssistant, loaded) -> None:
    assert await act(hass, "get_playlists", True) == {"items": [ITEM]}
    assert await act(hass, "get_favorites", True) == {"items": [ITEM]}


async def test_get_queue_resolves_the_speakers_group(hass: HomeAssistant,
                                                  fake_server: FakeServer, loaded) -> None:
    # Kitchen (RINCON_B) is a member of RINCON_A's group.
    assert await act(hass, "get_queue", True, entity_id=KITCHEN) == QUEUE
    assert got(fake_server, "/api/v1/groups/") == ["/api/v1/groups/RINCON_A/queue"]


@pytest.mark.parametrize(("service", "path"), [("get_recent", "/api/v1/history/recent"),
                                               ("get_suggestions", "/api/v1/suggestions")])
async def test_history_lists(hass: HomeAssistant, fake_server: FakeServer, loaded,
                             service: str, path: str) -> None:
    assert await act(hass, service, True) == HISTORY
    assert await act(hass, service, True, entity_id=KITCHEN, limit=3) == HISTORY
    assert got(fake_server, path) == [f"{path}?limit=10", f"{path}?limit=3&speaker_id=RINCON_B"]
    with pytest.raises(vol.Invalid):
        await act(hass, service, True, limit=0)
    with pytest.raises(vol.Invalid):
        await act(hass, service, True, limit=51)


async def test_play_and_enqueue(hass: HomeAssistant, fake_server: FakeServer, loaded) -> None:
    await act(hass, "play", entity_id=KITCHEN, item=ITEM)
    await act(hass, "enqueue", entity_id=LIVING, uri="x-file:a", metadata="<d/>", mode="next")
    await act(hass, "enqueue", entity_id=LIVING, item=ITEM, mode="add")
    await act(hass, "enqueue", entity_id=LIVING, uri="x-file:b", mode="replace")
    path = "/api/v1/groups/RINCON_A/queue"
    assert sent(fake_server) == [
        ("POST", path, {"uri": ITEM["uri"], "metadata": ITEM["metadata"], "mode": "play_now"}),
        ("POST", path, {"uri": "x-file:a", "metadata": "<d/>", "mode": "next"}),
        ("POST", path, {"uri": ITEM["uri"], "metadata": ITEM["metadata"], "mode": "end"}),
        ("POST", path, {"uri": "x-file:b", "metadata": None, "mode": "replace"}),
    ]


async def test_add_to_playlist(hass: HomeAssistant, fake_server: FakeServer, loaded) -> None:
    await act(hass, "add_to_playlist", playlist_id="SQ:12", item=ITEM)
    assert sent(fake_server) == [("POST", "/api/v1/library/playlists/SQ:12/items",
                                  {"uri": ITEM["uri"], "metadata": ITEM["metadata"]})]


async def test_play_scene_by_id(hass: HomeAssistant, fake_server: FakeServer, loaded) -> None:
    await act(hass, "play_scene", scene_id="evening-jazz")
    assert sent(fake_server) == [("POST", "/api/v1/scenes/evening-jazz/play", None)]


async def test_play_scene_by_entity(hass: HomeAssistant, fake_server: FakeServer) -> None:
    fake_server.state = household()
    fake_server.reply("GET", "/api/v1/scenes", 200, [
        {"id": "evening-jazz", "name": "Evening Jazz", "speakers": [], "source": None,
         "coordinator_speaker_id": "RINCON_A", "shuffle": False, "repeat": "off"}])
    fake_server.reply("POST", "/api/v1/scenes/{s}/play", 202, {"accepted": True})
    entry = await setup(hass, fake_server)
    await act(hass, "play_scene", entity_id="scene.roomencore_evening_jazz")
    assert sent(fake_server) == [("POST", "/api/v1/scenes/evening-jazz/play", None)]
    await hass.config_entries.async_unload(entry.entry_id)


async def test_server_4xx_becomes_validation_error(hass: HomeAssistant,
                                                   fake_server: FakeServer, loaded) -> None:
    fake_server.reply("POST", "/api/v1/scenes/{s}/play", 404,
                      {"error": "not_found", "detail": "no scene called nope"})
    with pytest.raises(ServiceValidationError, match="no scene called nope"):
        await act(hass, "play_scene", scene_id="nope")


async def test_validation_detail_list_joins_messages(hass: HomeAssistant,
                                                     fake_server: FakeServer, loaded) -> None:
    fake_server.reply("POST", "/api/v1/scenes/{s}/play", 422, {"detail": [
        {"loc": ["body", "a"], "msg": "field required", "type": "missing"},
        {"loc": ["body", "b"], "msg": "not a number", "type": "int_parsing"}]})
    with pytest.raises(ServiceValidationError) as err:
        await act(hass, "play_scene", scene_id="nope")
    assert str(err.value) == "field required; not a number"


async def test_item_or_uri_required(hass: HomeAssistant, loaded) -> None:
    with pytest.raises(vol.Invalid):
        await act(hass, "play", entity_id=LIVING)
    with pytest.raises(vol.Invalid):
        await act(hass, "play", entity_id=LIVING, item=ITEM, uri="x-file:a")
    with pytest.raises(vol.Invalid):
        await act(hass, "enqueue", entity_id=LIVING, item=ITEM, mode="sideways")


async def test_set_sleep_timer_targets_the_group(hass: HomeAssistant, fake_server: FakeServer,
                                                 loaded) -> None:
    await act(hass, "set_sleep_timer", entity_id=KITCHEN, minutes=45)
    await act(hass, "set_sleep_timer", entity_id=LIVING, minutes=0)
    path = "/api/v1/groups/RINCON_A/sleep-timer"
    assert sent(fake_server) == [("POST", path, {"minutes": 45}), ("POST", path, {"minutes": 0})]
    for minutes in (-1, 1440):
        with pytest.raises(vol.Invalid):
            await act(hass, "set_sleep_timer", entity_id=LIVING, minutes=minutes)


async def test_set_crossfade_targets_the_group(hass: HomeAssistant, fake_server: FakeServer,
                                               loaded) -> None:
    await act(hass, "set_crossfade", entity_id=KITCHEN, enabled=True)
    await act(hass, "set_crossfade", entity_id=LIVING, enabled=False)
    path = "/api/v1/groups/RINCON_A/crossfade"
    assert sent(fake_server) == [("POST", path, {"on": True}), ("POST", path, {"on": False})]


async def test_set_eq_targets_the_speaker_with_only_given_keys(hass: HomeAssistant,
                                                            fake_server: FakeServer,
                                                            loaded) -> None:
    await act(hass, "set_eq", entity_id=KITCHEN, bass=-3)
    await act(hass, "set_eq", entity_id=LIVING, bass=2, treble=10, loudness=False)
    assert sent(fake_server) == [
        ("POST", "/api/v1/speakers/RINCON_B/eq", {"bass": -3}),
        ("POST", "/api/v1/speakers/RINCON_A/eq", {"bass": 2, "treble": 10, "loudness": False}),
    ]


async def test_set_eq_needs_a_value_in_range(hass: HomeAssistant, loaded) -> None:
    with pytest.raises(vol.Invalid):
        await act(hass, "set_eq", entity_id=LIVING)
    for field in ("bass", "treble"):
        for value in (-11, 11):
            with pytest.raises(vol.Invalid):
                await act(hass, "set_eq", entity_id=LIVING, **{field: value})


def test_services_yaml_matches_schemas() -> None:
    described = load_yaml(str(Path(services.__file__).with_name("services.yaml")))
    assert set(described) == set(services.SCHEMAS)
    strings = json.loads(Path(services.__file__).with_name("strings.json").read_text())
    for name, spec in described.items():
        assert set(spec["fields"]) == set(strings["services"][name]["fields"]), name
    assert described["enqueue"]["fields"]["mode"]["required"] is True


async def test_entity_from_another_integration(hass: HomeAssistant, loaded) -> None:
    with pytest.raises(ServiceValidationError):
        await act(hass, "play", entity_id="media_player.someone_else", item=ITEM)


async def test_entry_choice_with_two_servers(hass: HomeAssistant, fake_server: FakeServer,
                                             loaded) -> None:
    other = FakeServer(token="other")
    await other.start()
    try:
        other.reply("GET", "/api/v1/scenes", 200, [])
        other.reply("GET", "/api/v1/library/favorites", 200, {"items": []})
        second = await setup(hass, other)
        with pytest.raises(ServiceValidationError):
            await act(hass, "get_favorites", True)
        assert await act(hass, "get_favorites", True,
                         config_entry_id=second.entry_id) == {"items": []}
        # An entity picks its own server without config_entry_id.
        assert await act(hass, "get_queue", True, entity_id=KITCHEN) == QUEUE
        await hass.config_entries.async_unload(second.entry_id)
    finally:
        await other.close()


MEDIA_ITEMS = [
    {"title": "A", "subtitle": None, "art_url": "http://10.0.0.5:1400/getaa?s=1&u=x",
     "kind": "favorite", "queueable": True, "ref": "sonos:fav:3"},
    {"title": "B", "subtitle": None, "art_url": None, "kind": "track", "queueable": True},
]


def test_cover_url() -> None:
    assert cover_url(None, "k") is None
    assert cover_url("https://x/a.jpg", "k") == "https://x/a.jpg"
    url = cover_url("http://10.0.0.5:1400/getaa?s=1&u=x", "k")
    assert url.startswith("/api/roomencore/art?u=")
    assert "%26" in url
    assert "key=k" in url


async def test_get_media_adds_cover(hass: HomeAssistant, fake_server: FakeServer,
                                    loaded) -> None:
    fake_server.reply("GET", "/api/v1/media", 200, {"sections": [
        {"id": "favorites", "title": "Favourites", "items": MEDIA_ITEMS},
        {"id": "recent", "title": "Recently played", "items": [], "error": "unavailable"}]})
    result = await act(hass, "get_media", True, sections=["favorites", "recent"], limit=5)
    key = loaded.runtime_data.art_key
    first, second = result["sections"][0]["items"]
    assert first["cover"] == cover_url(MEDIA_ITEMS[0]["art_url"], key)
    assert key in first["cover"]
    assert first["art_url"] == MEDIA_ITEMS[0]["art_url"]
    assert second["cover"] is None
    assert result["sections"][1]["error"] == "unavailable"
    assert got(fake_server, "/api/v1/media") == [
        "/api/v1/media?sections=favorites%2Crecent&limit=5"]


async def test_get_media_entity_maps_speaker(hass: HomeAssistant, fake_server: FakeServer,
                                          loaded) -> None:
    fake_server.reply("GET", "/api/v1/media", 200, {"sections": []})
    await act(hass, "get_media", True, entity_id=KITCHEN)
    assert got(fake_server, "/api/v1/media") == ["/api/v1/media?speaker_id=RINCON_B"]


async def test_get_media_rejects_unknown_section(hass: HomeAssistant, loaded) -> None:
    with pytest.raises(vol.Invalid):
        await act(hass, "get_media", True, sections=["bogus"])


async def test_play_with_ref_posts_queue_items(hass: HomeAssistant, fake_server: FakeServer,
                                               loaded) -> None:
    fake_server.reply("POST", "/api/v1/groups/{g}/queue/items", 202, {"accepted": True})
    await act(hass, "play", entity_id=KITCHEN, item={"ref": "sonos:fav:3", "title": "x"})
    assert sent(fake_server) == [("POST", "/api/v1/groups/RINCON_A/queue/items",
                                  {"ref": "sonos:fav:3", "mode": "play_now"})]


async def test_item_needs_ref_or_uri(hass: HomeAssistant, loaded) -> None:
    with pytest.raises(vol.Invalid):
        await act(hass, "play", entity_id=KITCHEN, item={"title": "x"})
