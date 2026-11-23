"""Apple Music web client and developer token (spec §7.5)."""
import base64
import json
import time
from pathlib import Path

import aiohttp
import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from roomencore.errors import ProviderAuthExpired, ServiceError
from roomencore.music.accounts import AccountStore
from roomencore.music.providers.apple.client import AppleClient
from roomencore.music.providers.apple.devtoken import DevToken, fetch_dev_token

FIX = Path(__file__).parent / "fixtures" / "apple"
USER = "user-token-secret-123"


def _b64(d: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")


def jwt(iss="AMPWebPlay", days=60.0) -> str:
    exp = int(time.time() + days * 86400)
    return f"{_b64({'alg': 'ES256'})}.{_b64({'iss': iss, 'exp': exp})}.sig"


async def _serve(app: web.Application) -> TestServer:
    server = TestServer(app)
    await server.start_server()
    return server


async def test_dev_token_scraped_from_page_and_bundle():
    good = jwt()
    app = web.Application()
    app.router.add_get("/", lambda r: web.Response(
        text='<html><script type="module" src="/assets/index-abc123.js"></script></html>',
        content_type="text/html"))
    app.router.add_get("/assets/index-abc123.js", lambda r: web.Response(
        text=f'const a="{jwt(iss="Other")}";const b="{good}";',
        content_type="application/javascript"))
    server = await _serve(app)
    try:
        async with aiohttp.ClientSession() as s:
            assert await fetch_dev_token(s, str(server.make_url(""))) == good
    finally:
        await server.close()


async def test_page_without_bundle_is_service_error():
    app = web.Application()
    app.router.add_get("/", lambda r: web.Response(text="<html></html>"))
    server = await _serve(app)
    try:
        async with aiohttp.ClientSession() as s:
            with pytest.raises(ServiceError):
                await fetch_dev_token(s, str(server.make_url("")))
    finally:
        await server.close()


async def test_dev_token_cached_until_near_expiry(tmp_path):
    store = AccountStore(tmp_path / "accounts.json")
    fresh = [jwt(days=60), jwt(days=61)]
    calls = []

    async def fetch():
        calls.append(1)
        return fresh[len(calls) - 1]

    dev = DevToken(store, fetch)
    assert await dev.get() == fresh[0]
    assert await DevToken(store, fetch).get() == fresh[0]  # cached on disk
    assert len(calls) == 1


async def test_near_expiry_dev_token_is_refreshed(tmp_path):
    store = AccountStore(tmp_path / "accounts.json")
    old, new = jwt(days=3), jwt(days=70)
    store.set("apple_dev", {"dev_token": old})

    async def fetch():
        return new

    assert await DevToken(store, fetch).get() == new
    assert store.get("apple_dev")["dev_token"] == new


class Api:
    """A fake amp-api that answers with a queue of statuses and records headers."""

    def __init__(self, statuses):
        self.statuses = list(statuses)
        self.seen = []
        self.app = web.Application()
        self.app.router.add_route("*", "/{tail:.*}", self.handle)

    async def handle(self, request):
        self.seen.append(dict(request.headers))
        status = self.statuses.pop(0) if self.statuses else 200
        if status == 200:
            return web.json_response(json.loads((FIX / "storefront.json").read_text()))
        return web.json_response({"errors": [{"status": str(status)}]}, status=status)


class Dev:
    def __init__(self):
        self.tokens = ["dev-one-secret", "dev-two-secret"]
        self.refreshes = 0

    async def get(self):
        return self.tokens[self.refreshes]

    async def refresh(self):
        self.refreshes += 1
        return self.tokens[self.refreshes]


async def _client(statuses):
    api = Api(statuses)
    server = await _serve(api.app)
    dev = Dev()
    return api, server, dev, AppleClient(dev, USER, base_url=str(server.make_url("")))


async def test_headers_and_storefront():
    api, server, dev, client = await _client([200])
    try:
        assert await client.storefront() == "no"
        h = api.seen[0]
        assert h["Authorization"] == "Bearer dev-one-secret"
        assert h["Music-User-Token"] == USER
        assert h["Origin"] == "https://music.apple.com"
        assert h["Referer"].startswith("https://music.apple.com")
    finally:
        await server.close()


async def test_401_refreshes_dev_token_once_and_retries():
    api, server, dev, client = await _client([401, 200])
    try:
        body = await client.get("/v1/me/storefront")
        assert body["data"][0]["id"] == "no"
        assert dev.refreshes == 1
        assert api.seen[1]["Authorization"] == "Bearer dev-two-secret"
    finally:
        await server.close()


async def test_second_401_is_auth_expired():
    api, server, dev, client = await _client([401, 401])
    try:
        with pytest.raises(ProviderAuthExpired):
            await client.get("/v1/me/storefront")
        assert dev.refreshes == 1
    finally:
        await server.close()


async def test_403_after_refresh_is_auth_expired():
    api, server, dev, client = await _client([401, 403])
    try:
        with pytest.raises(ProviderAuthExpired):
            await client.post("/v1/me/library", {"x": 1})
    finally:
        await server.close()


async def test_server_error_message_has_no_tokens():
    api, server, dev, client = await _client([500])
    try:
        with pytest.raises(ServiceError) as e:
            await client.delete("/v1/me/library")
        assert USER not in str(e.value) and "dev-one-secret" not in str(e.value)
    finally:
        await server.close()


async def test_network_error_is_service_error():
    client = AppleClient(Dev(), USER, base_url="http://127.0.0.1:9")
    with pytest.raises(ServiceError) as e:
        await client.put("/v1/me/x", {})
    assert USER not in str(e.value)
