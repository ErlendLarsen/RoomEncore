"""The card's websocket commands: request (through the policy), subscribe, info."""

from __future__ import annotations

from typing import Any
from unittest.mock import patch

import pytest
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.roomencore import client as client_mod
from custom_components.roomencore.const import DOMAIN
from tests.conftest import wait_for
from tests.fake_server import FakeServer
from tests.test_init import make_entry
from tests.test_media_player import household


@pytest.fixture
async def loaded(hass: HomeAssistant, fake_server: FakeServer):
    fake_server.state = household()
    fake_server.reply("GET", "/api/v1/scenes", 200, [])
    with patch.object(client_mod, "BACKOFF", (0.01,)):
        entry = make_entry(hass, fake_server)
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        await wait_for(lambda: fake_server.ws_connects >= 1)
        yield entry
        if hass.config_entries.async_get_entry(entry.entry_id):  # a test may remove it
            await hass.config_entries.async_unload(entry.entry_id)


@pytest.fixture
async def ws(hass: HomeAssistant, hass_ws_client, loaded):
    return await hass_ws_client(hass)


@pytest.fixture
async def ws_user(hass: HomeAssistant, hass_ws_client, hass_read_only_access_token, loaded):
    return await hass_ws_client(hass, access_token=hass_read_only_access_token)


async def request(ws, **msg: Any) -> dict:
    await ws.send_json_auto_id({"type": "roomencore/request", **msg})
    return await ws.receive_json()


def forwarded(server: FakeServer) -> list[str]:
    return [f"{r.method} {r.path}" for r in server.requests
            if r.path not in ("/api/v1/health", "/api/v1/state", "/api/v1/scenes",
                                     "/api/v1/automations", "/api/v1/settings/location",
                                     "/api/v1/settings", "/api/v1/party")]


async def test_request_forwards_with_token(hass, ws, fake_server: FakeServer) -> None:
    seen: list[Any] = []

    def volume(request, body, g):
        seen.append((request.headers.get("Authorization"), g, body))
        return 204, None

    fake_server.on("POST", "/api/v1/groups/{g}/volume", volume)
    reply = await request(ws, method="POST", path="/api/v1/groups/RINCON_A%3A1/volume",
                          body={"volume": 30})
    assert reply["success"], reply
    assert reply["result"] == {"status": 204, "body": None}
    assert seen == [("Bearer test-token", "RINCON_A:1", {"volume": 30})]


async def test_request_returns_4xx_as_result(hass, ws, fake_server: FakeServer) -> None:
    fake_server.reply("GET", "/api/v1/music/search", 422, {"detail": "bad query"})
    reply = await request(ws, method="GET", path="/api/v1/music/search?q=a%2Fb&limit=5")
    assert reply["success"]
    assert reply["result"] == {"status": 422, "body": {"detail": "bad query"}}
    assert forwarded(fake_server) == ["GET /api/v1/music/search?q=a%2Fb&limit=5"]


async def test_request_returns_json_body(hass, ws, fake_server: FakeServer) -> None:
    fake_server.reply("GET", "/api/v1/library/favorites", 200, {"items": [1]})
    reply = await request(ws, method="GET", path="/api/v1/library/favorites")
    assert reply["result"] == {"status": 200, "body": {"items": [1]}}


@pytest.mark.parametrize("path", [
    "/api/v1/../x", "/api/v1/%2e%2e/x", "/api/v1/ws", "/api/v1/state?/../ws",
    "/api/v1/music/search?q=x&next=/api/v1/ws", "/api/v1/settings/secret",
])
async def test_denied_never_reaches_server(hass, ws, fake_server: FakeServer, path) -> None:
    before = len(fake_server.requests)
    reply = await request(ws, method="GET", path=path)
    assert not reply["success"]
    assert reply["error"]["code"] == "forbidden"
    assert len(fake_server.requests) == before


@pytest.mark.parametrize(("method", "path"), [
    ("POST", "/api/v1/music/services/spotify/link"),
    ("POST", "/api/v1/music/services/spotify/link/complete"),
    ("POST", "/api/v1/scenes"),
    ("PUT", "/api/v1/scenes/s1"),
    ("DELETE", "/api/v1/scenes/s1"),
])
async def test_admin_routes_forbidden_for_users(hass, ws_user, fake_server: FakeServer,
                                                method, path) -> None:
    before = len(fake_server.requests)
    reply = await request(ws_user, method=method, path=path, body={})
    assert reply["error"]["code"] == "forbidden"
    assert len(fake_server.requests) == before


async def test_admin_route_allowed_for_admin(hass, ws, fake_server: FakeServer) -> None:
    fake_server.reply("DELETE", "/api/v1/scenes/{s}", 204)
    reply = await request(ws, method="DELETE", path="/api/v1/scenes/s1")
    assert reply["result"] == {"status": 204, "body": None}


async def test_user_can_use_ordinary_routes(hass, ws_user, fake_server: FakeServer) -> None:
    fake_server.reply("POST", "/api/v1/scenes/{s}/play", 202, {"accepted": True})
    reply = await request(ws_user, method="POST", path="/api/v1/scenes/s1/play")
    assert reply["result"] == {"status": 202, "body": {"accepted": True}}


async def test_unreachable_server_is_an_error(hass, ws, fake_server: FakeServer) -> None:
    async def boom(*_args, **_kwargs):
        raise client_mod.CannotConnect("x")

    with patch.object(client_mod.RoomEncoreClient, "request", boom):
        reply = await request(ws, method="GET", path="/api/v1/state")
    assert reply["error"]["code"] == "unavailable"


async def test_unknown_entry(hass, ws, fake_server: FakeServer) -> None:
    reply = await request(ws, entry_id="nope", method="GET", path="/api/v1/state")
    assert reply["error"]["code"] == "not_found"


async def test_explicit_entry(hass, ws, loaded, fake_server: FakeServer) -> None:
    reply = await request(ws, entry_id=loaded.entry_id, method="GET", path="/api/v1/state")
    assert reply["result"]["status"] == 200


async def test_two_entries_need_entry_id(hass, ws, fake_server: FakeServer) -> None:
    MockConfigEntry(domain=DOMAIN, state=ConfigEntryState.LOADED).add_to_hass(hass)
    reply = await request(ws, method="GET", path="/api/v1/state")
    assert reply["error"]["code"] == "not_found"
    assert reply["error"]["message"] == "several RoomEncore servers; pass entry_id"


async def test_bad_method_rejected(hass, ws, fake_server: FakeServer) -> None:
    reply = await request(ws, method="OPTIONS", path="/api/v1/groups")
    assert not reply["success"]


async def next_event(ws) -> dict:
    msg = await ws.receive_json(timeout=5)
    assert msg["type"] == "event", msg
    return msg["event"]


async def test_subscribe_streams_messages(hass, ws, fake_server: FakeServer, loaded) -> None:
    await ws.send_json_auto_id({"type": "roomencore/subscribe"})
    assert (await ws.receive_json())["success"]
    assert await next_event(ws) == {"type": "state", "state": fake_server.state}

    for message in ({"type": "queue_changed", "group_id": "RINCON_A", "queue_version": 4},
                    {"type": "scenes_changed"}):
        await fake_server.send(message)
        assert await next_event(ws) == message

    # Review Focus #2: server restart while the card is open
    await fake_server.drop_ws()
    assert await next_event(ws) == {"type": "status", "status": "closed"}
    assert await next_event(ws) == {"type": "status", "status": "open"}
    assert await next_event(ws) == {"type": "state", "state": fake_server.state}


async def test_unsubscribe_removes_listener(hass, ws, loaded) -> None:
    listeners = loaded.runtime_data.listeners
    before = len(listeners)
    await ws.send_json_auto_id({"type": "roomencore/subscribe"})
    sub = await ws.receive_json()
    await next_event(ws)
    assert len(listeners) == before + 1
    await ws.send_json_auto_id({"type": "unsubscribe_events", "subscription": sub["id"]})
    assert (await ws.receive_json())["success"]
    assert len(listeners) == before


async def test_subscribe_while_server_down_says_closed(hass, ws, loaded) -> None:
    loaded.runtime_data.connected = False
    await ws.send_json_auto_id({"type": "roomencore/subscribe"})
    assert (await ws.receive_json())["success"]
    assert (await next_event(ws))["type"] == "state"
    assert await next_event(ws) == {"type": "status", "status": "closed"}


async def test_info_returns_art_key_not_token(hass, ws_user, loaded,
                                              fake_server: FakeServer) -> None:
    await ws_user.send_json_auto_id({"type": "roomencore/info"})
    reply = await ws_user.receive_json()
    assert reply["result"] == {"art_key": loaded.runtime_data.art_key,
                               "entry_id": loaded.entry_id}
    assert len(loaded.runtime_data.art_key) >= 32
    assert fake_server.token not in str(reply)
    assert loaded.runtime_data.art_key not in repr(loaded.runtime_data)


async def test_reload_keeps_subscribers_and_art_key(hass, ws, loaded, hass_client_no_auth,
                                                    fake_server: FakeServer) -> None:
    """Reloads happen unaided (server too old, token rotation); an open card must recover."""
    key = loaded.runtime_data.art_key
    await ws.send_json_auto_id({"type": "roomencore/subscribe"})
    assert (await ws.receive_json())["success"]
    await next_event(ws)

    assert await hass.config_entries.async_reload(loaded.entry_id)
    await hass.async_block_till_done()
    assert await next_event(ws) == {"type": "status", "status": "closed"}
    assert await next_event(ws) == {"type": "status", "status": "open"}
    assert await next_event(ws) == {"type": "state", "state": fake_server.state}

    assert loaded.runtime_data.art_key == key
    fake_server.reply("GET", "/api/v1/art", 200, b"img")
    client = await hass_client_no_auth()
    resp = await client.get("/api/roomencore/art", params={"u": "http://x:1400/a", "key": key})
    assert resp.status == 200


async def test_remove_drops_shared_state(hass, loaded) -> None:
    assert loaded.entry_id in hass.data[DOMAIN]
    assert await hass.config_entries.async_remove(loaded.entry_id)
    assert loaded.entry_id not in hass.data.get(DOMAIN, {})
