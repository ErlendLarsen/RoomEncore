"""The web player's developer token: scraped from its bundle, cached with its expiry."""
from __future__ import annotations

import asyncio
import base64
import json
import re
import time
from collections.abc import Awaitable, Callable

import aiohttp

from ....errors import ServiceError
from ...accounts import AccountStore

KEY = "apple_dev"
REFRESH_BEFORE_S = 7 * 86400
_SCRIPT = re.compile(r'src="(/assets/index[^"]*\.js)"')
_JWT = re.compile(r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")


def claims(token: str) -> dict:
    try:
        part = token.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
    except (IndexError, ValueError):
        return {}


async def fetch_dev_token(session: aiohttp.ClientSession,
                          base: str = "https://music.apple.com") -> str:
    base = base.rstrip("/")
    try:
        async with session.get(base + "/") as resp:
            html = await resp.text()
        for path in _SCRIPT.findall(html):
            async with session.get(base + path) as resp:
                js = await resp.text()
            for token in _JWT.findall(js):
                if claims(token).get("iss") == "AMPWebPlay":
                    return token
    except (TimeoutError, aiohttp.ClientError) as e:
        raise ServiceError(f"Apple Music web player unreachable: {type(e).__name__}") from None
    raise ServiceError("no developer token found in the Apple Music web player")


async def _default_fetch() -> str:
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15)) as s:
        return await fetch_dev_token(s)


class DevToken:
    def __init__(self, accounts: AccountStore,
                 fetch: Callable[[], Awaitable[str]] = _default_fetch) -> None:
        self._accounts = accounts
        self._fetch = fetch
        self._lock = asyncio.Lock()

    async def get(self) -> str:
        token = self._accounts.get(KEY).get("dev_token")
        if token and claims(token).get("exp", 0) - time.time() > REFRESH_BEFORE_S:
            return token
        return await self.refresh()

    async def refresh(self) -> str:
        async with self._lock:
            token = await self._fetch()
            self._accounts.set(KEY, {"dev_token": token})
            return token
