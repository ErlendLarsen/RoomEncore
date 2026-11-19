"""The art view: no HA auth (an <img> can't send it), a per-entry art key instead."""

from __future__ import annotations

import pytest
from aiohttp import web
from homeassistant.core import HomeAssistant

from tests.fake_server import FakeServer
from tests.test_websocket import loaded  # noqa: F401  (fixture)

SPEAKER = "http://192.168.1.10:1400/getaa?s=1&u=x"
PNG = b"\x89PNG fake"


@pytest.fixture
def art(fake_server: FakeServer) -> list[str]:
    seen: list[str] = []

    def handler(request, _body):
        seen.append(request.query.get("u"))
        return 200, web.Response(body=PNG, content_type="image/png")

    fake_server.on("GET", "/api/v1/art", handler)
    return seen


async def test_right_key_streams_bytes(hass: HomeAssistant, hass_client_no_auth, loaded,  # noqa: F811
                                       art) -> None:
    client = await hass_client_no_auth()
    resp = await client.get("/api/roomencore/art",
                            params={"u": SPEAKER, "key": loaded.runtime_data.art_key})
    assert resp.status == 200
    assert await resp.read() == PNG
    assert resp.content_type == "image/png"
    assert resp.headers["X-Content-Type-Options"] == "nosniff"
    assert art == [SPEAKER]


@pytest.mark.parametrize("key", [None, "", "wrong"])
async def test_wrong_or_missing_key_is_401(hass: HomeAssistant, hass_client_no_auth,
                                           loaded, art, key) -> None:  # noqa: F811
    client = await hass_client_no_auth()
    params = {"u": SPEAKER} if key is None else {"u": SPEAKER, "key": key}
    resp = await client.get("/api/roomencore/art", params=params)
    assert resp.status == 401
    assert art == []


async def test_server_refusal_is_404(hass: HomeAssistant, hass_client_no_auth, loaded,  # noqa: F811
                                     fake_server: FakeServer) -> None:
    fake_server.reply("GET", "/api/v1/art", 400, {"detail": "not a speaker artwork URL"})
    client = await hass_client_no_auth()
    resp = await client.get("/api/roomencore/art",
                            params={"u": "http://evil/x", "key": loaded.runtime_data.art_key})
    assert resp.status == 404


async def test_non_image_is_refused(hass: HomeAssistant, hass_client_no_auth, loaded,  # noqa: F811
                                    fake_server: FakeServer) -> None:
    fake_server.on("GET", "/api/v1/art", lambda _r, _b: (
        200, web.Response(text="<script>", content_type="text/html")))
    client = await hass_client_no_auth()
    resp = await client.get("/api/roomencore/art",
                            params={"u": SPEAKER, "key": loaded.runtime_data.art_key})
    assert resp.status == 502


async def test_missing_url_is_400(hass: HomeAssistant, hass_client_no_auth, loaded) -> None:  # noqa: F811
    client = await hass_client_no_auth()
    resp = await client.get("/api/roomencore/art", params={"key": loaded.runtime_data.art_key})
    assert resp.status == 400
