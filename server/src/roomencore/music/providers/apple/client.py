"""amp-api.music.apple.com with the web player's developer token and the user's token.

An empty user token makes an anonymous client, which can only read the catalogue.

Error messages never include either token.
"""
from __future__ import annotations

from typing import Any, Protocol

import aiohttp

from ....errors import NotFound, ProviderAuthExpired, ServiceError

WEB = "https://music.apple.com"


class Dev(Protocol):
    async def get(self) -> str: ...
    async def refresh(self) -> str: ...


class AppleClient:
    def __init__(self, dev: Dev, user_token: str,
                 base_url: str = "https://amp-api.music.apple.com") -> None:
        self._dev = dev
        self._user = user_token
        self._base = base_url.rstrip("/")

    async def get(self, path: str, params: dict | None = None) -> dict:
        return await self._call("GET", path, params=params)

    async def post(self, path: str, body: Any = None, params: dict | None = None) -> dict:
        return await self._call("POST", path, params=params, body=body)

    async def put(self, path: str, body: Any = None, params: dict | None = None) -> dict:
        return await self._call("PUT", path, params=params, body=body)

    async def patch(self, path: str, body: Any = None, params: dict | None = None) -> dict:
        return await self._call("PATCH", path, params=params, body=body)

    async def delete(self, path: str, params: dict | None = None) -> dict:
        return await self._call("DELETE", path, params=params)

    async def storefront(self) -> str:
        data = (await self.get("/v1/me/storefront")).get("data") or []
        if not data:
            raise ServiceError("Apple Music returned no storefront")
        return data[0]["id"]

    async def _call(self, method: str, path: str, params: dict | None = None,
                    body: Any = None) -> dict:
        dev = await self._dev.get()
        status, data = await self._send(method, path, params, body, dev)
        if status == 401:
            dev = await self._dev.refresh()
            status, data = await self._send(method, path, params, body, dev)
            if status in (401, 403) and self._user:
                raise ProviderAuthExpired("Apple Music sign-in expired; reconnect")
        if status == 404:
            raise NotFound(f"Apple Music has no {path}")
        if status >= 400:
            raise ServiceError(f"Apple Music returned {status} for {method} {path}")
        return data

    async def _send(self, method: str, path: str, params: dict | None, body: Any,
                    dev: str) -> tuple[int, dict]:
        headers = {"Authorization": f"Bearer {dev}", "Origin": WEB, "Referer": WEB + "/"}
        if self._user:
            headers["Music-User-Token"] = self._user
        timeout = aiohttp.ClientTimeout(total=10)
        try:
            async with aiohttp.ClientSession(timeout=timeout) as s:
                async with s.request(method, self._base + path, params=params, json=body,
                                     headers=headers) as resp:
                    if resp.status == 204 or resp.status >= 400:
                        return resp.status, {}
                    return resp.status, await resp.json(content_type=None) or {}
        except (TimeoutError, aiohttp.ClientError, ValueError) as e:
            raise ServiceError(f"Apple Music unreachable: {type(e).__name__}") from None
