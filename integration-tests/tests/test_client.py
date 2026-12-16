from __future__ import annotations

import asyncio
from unittest.mock import patch

import aiohttp
import pytest
from aiohttp import web

from custom_components.roomencore import client as client_mod
from custom_components.roomencore.client import CannotConnect, InvalidAuth, RoomEncoreClient
from tests.conftest import wait_for
from tests.fake_server import FakeServer


@pytest.fixture
async def session():
    async with aiohttp.ClientSession() as s:
        yield s


def statuses(messages: list[dict]) -> list[str]:
    return [m["status"] for m in messages if m["type"] == "status"]


async def test_health_and_state(fake_server: FakeServer, session) -> None:
    client = RoomEncoreClient(session, fake_server.url, fake_server.token)
    assert await client.health() == {"status": "ok", "version": "0.25.0"}
    assert await client.get_state() == fake_server.state


async def test_bad_token_is_invalid_auth(fake_server: FakeServer, session) -> None:
    client = RoomEncoreClient(session, fake_server.url, "wrong")
    with pytest.raises(InvalidAuth):
        await client.get_state()


async def test_unreachable_is_cannot_connect(fake_server: FakeServer, session) -> None:
    url = fake_server.url
    await fake_server.close()
    client = RoomEncoreClient(session, url, "t")
    with pytest.raises(CannotConnect):
        await client.health()


async def test_request_returns_status_and_body(fake_server: FakeServer, session) -> None:
    fake_server.reply("POST", "/api/v1/speakers/{speaker}/play", 409, {"error": "busy"})
    client = RoomEncoreClient(session, fake_server.url, fake_server.token)
    assert await client.request("POST", "/api/v1/speakers/kitchen/play", {"a": 1}) == (
        409, {"error": "busy"})
    assert fake_server.requests[-1].body == {"a": 1}
    assert await client.request("POST", "/api/v1/nope") == (404, {"error": "not_found"})


async def test_undecodable_body_is_cannot_connect(fake_server: FakeServer, session) -> None:
    fake_server.reply("GET", "/api/v1/state", 200, b"\xff\xfe\xfa")
    client = RoomEncoreClient(session, fake_server.url, fake_server.token)
    with pytest.raises(CannotConnect):
        await client.get_state()


async def test_art_returns_bytes_and_type_or_none(fake_server: FakeServer, session) -> None:
    seen = {}

    def art(request, body):
        seen.update(request.query)
        return 200, web.Response(body=b"png", content_type="image/png")

    fake_server.on("GET", "/api/v1/art", art)
    client = RoomEncoreClient(session, fake_server.url, fake_server.token)
    assert await client.art("http://10.0.0.5:1400/getaa?x=1") == (b"png", "image/png")
    assert seen == {"u": "http://10.0.0.5:1400/getaa?x=1", "token": fake_server.token}
    fake_server.reply("GET", "/api/v1/art", 400, {"error": "bad"})
    assert await client.art("http://elsewhere/") is None


async def test_listen_reconnects_and_reports_status(fake_server: FakeServer, session) -> None:
    messages: list[dict] = []
    client = RoomEncoreClient(session, fake_server.url, fake_server.token)
    with patch.object(client_mod, "BACKOFF", (0.01, 0.02)):
        stop = client.listen(messages.append)
        try:
            await wait_for(lambda: any(m["type"] == "state" for m in messages))
            assert messages[0] == {"type": "status", "status": "open"}
            assert messages[1] == {"type": "state", "state": fake_server.state}
            await fake_server.send({"type": "scenes_changed"})
            await wait_for(lambda: messages[-1] == {"type": "scenes_changed"})

            await fake_server.drop_ws()
            await wait_for(lambda: statuses(messages) == ["open", "closed", "open"])
            await wait_for(lambda: [m["type"] for m in messages].count("state") == 2)
            assert fake_server.ws_connects == 2
        finally:
            stop()


async def test_listen_bad_token_stays_closed(fake_server: FakeServer, session) -> None:
    messages: list[dict] = []
    client = RoomEncoreClient(session, fake_server.url, "wrong")
    with patch.object(client_mod, "BACKOFF", (0.01,)):
        stop = client.listen(messages.append)
        try:
            await wait_for(lambda: statuses(messages) == ["closed"])
            await asyncio.sleep(0.1)  # several retries happen meanwhile
            assert fake_server.ws_connects == 0
            assert "open" not in statuses(messages)
            assert not any(m["type"] == "state" for m in messages)
        finally:
            stop()
