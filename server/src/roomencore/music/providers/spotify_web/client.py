"""Spotify Web API calls with the stored refresh token. Errors never include tokens."""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any

import aiohttp

from ....errors import NotFound, ProviderAuthExpired, ProviderNotConnected, ServiceError
from ...accounts import AccountStore
from .pkce import TOKEN_URL

log = logging.getLogger(__name__)
ACCOUNT = "spotify_web"
MAX_WAIT_S = 5


class SpotifyHTTPError(ServiceError):
    """Spotify answered with an error status the client doesn't handle itself."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


class SpotifyClient:
    def __init__(self, accounts: AccountStore, client_id: str,
                 base_url: str = "https://api.spotify.com", token_url: str = TOKEN_URL,
                 sleep: Callable[[float], Awaitable[Any]] | None = None) -> None:
        self._accounts = accounts
        self._client_id = client_id
        self._base = base_url.rstrip("/")
        self._token_url = token_url
        self._sleep = sleep or asyncio.sleep

    async def get(self, path: str, params: dict | None = None) -> dict:
        return await self._call("GET", path, params=params)

    async def post(self, path: str, body: Any = None, params: dict | None = None) -> dict:
        return await self._call("POST", path, params=params, body=body)

    async def put(self, path: str, body: Any = None, params: dict | None = None) -> dict:
        return await self._call("PUT", path, params=params, body=body)

    async def delete(self, path: str, body: Any = None, params: dict | None = None) -> dict:
        return await self._call("DELETE", path, params=params, body=body)

    async def _call(self, method: str, path: str, params: dict | None = None,
                    body: Any = None) -> dict:
        token = self._accounts.get(ACCOUNT).get("access_token") or await self._refresh()
        status, data, retry = await self._send(method, path, params, body, token)
        if status == 401:
            status, data, retry = await self._send(method, path, params, body,
                                                   await self._refresh())
            if status == 401:
                raise ProviderAuthExpired("Spotify sign-in expired; reconnect")
        if status == 429:
            await self._sleep(min(retry, MAX_WAIT_S))
            status, data, _ = await self._send(method, path, params, body,
                                               self._accounts.get(ACCOUNT)["access_token"])
            if status == 429:
                raise ServiceError("Spotify is rate-limiting; try again shortly")
        if status == 404:
            raise NotFound(f"Spotify has no {path}")
        if status >= 400:
            log.warning("Spotify answered %s to %s %s: %s", status, method, path,
                        data.get("error_text"))
            raise SpotifyHTTPError(status, f"Spotify returned {status} for {method} {path}")
        return data

    async def _refresh(self) -> str:
        acc = self._accounts.get(ACCOUNT)
        if not acc.get("refresh_token"):
            raise ProviderNotConnected("Spotify developer app is not connected")
        form = {"grant_type": "refresh_token", "refresh_token": acc["refresh_token"],
                "client_id": self._client_id}
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)) as s:
                async with s.post(self._token_url, data=form) as resp:
                    status = resp.status
                    data = await resp.json(content_type=None) or {}
        except (TimeoutError, aiohttp.ClientError, ValueError) as e:
            raise ServiceError(f"Spotify unreachable: {type(e).__name__}") from None
        if status == 400 and data.get("error") == "invalid_grant":
            raise ProviderAuthExpired("Spotify sign-in was revoked; reconnect")
        if status >= 400 or not data.get("access_token"):
            raise ServiceError(f"Spotify token refresh returned {status}")
        acc["access_token"] = data["access_token"]
        if data.get("refresh_token"):
            acc["refresh_token"] = data["refresh_token"]
        self._accounts.set(ACCOUNT, acc)
        return acc["access_token"]

    async def _send(self, method: str, path: str, params: dict | None, body: Any,
                    token: str) -> tuple[int, dict, float]:
        headers = {"Authorization": f"Bearer {token}"}
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)) as s:
                async with s.request(method, self._base + path, params=params, json=body,
                                     headers=headers) as resp:
                    retry = _seconds(resp.headers.get("Retry-After"))
                    if resp.status == 204:
                        return resp.status, {}, retry
                    if resp.status >= 400:  # Spotify's reason, on one line, for the log
                        why = " ".join((await resp.text(errors="replace")).split())[:200]
                        return resp.status, {"error_text": why}, retry
                    return resp.status, await resp.json(content_type=None) or {}, retry
        except (TimeoutError, aiohttp.ClientError, ValueError) as e:
            raise ServiceError(f"Spotify unreachable: {type(e).__name__}") from None


def _seconds(value: str | None) -> float:
    try:
        return max(float(value or 1), 0)
    except ValueError:
        return 1
