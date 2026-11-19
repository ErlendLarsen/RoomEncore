"""REST + WebSocket client for one RoomEncore server. Knows nothing about Home Assistant.

The token goes in the Authorization header (REST) or the `token` query parameter (WS,
art). It is never logged; failures log only the exception type.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import Callable
from typing import Any

import aiohttp
from yarl import URL

_LOGGER = logging.getLogger(__name__)

API = "/api/v1"
TIMEOUT = aiohttp.ClientTimeout(total=10)
BACKOFF: tuple[float, ...] = (1, 2, 5, 10, 30)  # seconds between WS reconnect attempts
HEARTBEAT_S = 30


class CannotConnect(Exception):
    """The server could not be reached or answered with something unexpected."""


class InvalidAuth(Exception):
    """The server refused the token."""


class RoomEncoreClient:
    def __init__(self, session: aiohttp.ClientSession, url: str, token: str) -> None:
        self._session = session
        self.url = url.rstrip("/")
        self._token = token

    @property
    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token}"}

    async def request(self, method: str, path: str, body: Any = None) -> tuple[int, Any]:
        """One REST call. Returns (status, parsed JSON or None); raises CannotConnect.
        `path` must already be percent-encoded; it is sent exactly as given."""
        try:
            async with self._session.request(
                method, URL(self.url + path, encoded=True), json=body, headers=self._headers,
                timeout=TIMEOUT,
            ) as resp:
                text = await resp.text()
                try:
                    payload = await resp.json(content_type=None) if text else None
                except ValueError:
                    payload = text
                return resp.status, payload
        except (aiohttp.ClientError, TimeoutError, UnicodeDecodeError) as exc:
            raise CannotConnect(type(exc).__name__) from None

    async def health(self) -> dict:
        status, body = await self.request("GET", f"{API}/health")
        if status != 200 or not isinstance(body, dict):
            raise CannotConnect(f"health returned {status}")
        return body

    async def get_state(self) -> dict:
        status, body = await self.request("GET", f"{API}/state")
        if status == 401:
            raise InvalidAuth
        if status != 200 or not isinstance(body, dict):
            raise CannotConnect(f"state returned {status}")
        return body

    async def art(self, url: str) -> tuple[bytes, str] | None:
        """Speaker artwork through the server as (bytes, content type), or None."""
        params = {"u": url, "token": self._token}
        try:
            async with self._session.get(f"{self.url}{API}/art", params=params,
                                         timeout=TIMEOUT) as resp:
                if resp.status != 200:
                    return None
                return await resp.read(), resp.content_type
        except (aiohttp.ClientError, TimeoutError):
            return None

    def listen(self, on_message: Callable[[dict], None]) -> Callable[[], None]:
        """Keep one WebSocket open, reconnecting with backoff. Every server message goes to
        `on_message` unchanged, plus `{"type": "status", "status": "open" | "closed"}` when
        the connection state changes. Returns a function that stops listening."""
        task = asyncio.get_running_loop().create_task(self._run(on_message),
                                                      name="roomencore websocket")

        def stop() -> None:
            task.cancel()

        return stop

    async def _run(self, on_message: Callable[[dict], None]) -> None:
        last: str | None = None

        def status(value: str) -> None:
            nonlocal last
            if value != last:
                last = value
                on_message({"type": "status", "status": value})

        attempt = 0
        try:
            while True:
                try:
                    async with self._session.ws_connect(
                        f"{self.url}{API}/ws", params={"token": self._token},
                        heartbeat=HEARTBEAT_S,
                    ) as ws:
                        async for msg in ws:
                            if msg.type is not aiohttp.WSMsgType.TEXT:
                                break
                            data = msg.json()
                            if isinstance(data, dict):
                                if last != "open":
                                    status("open")
                                    attempt = 0
                                on_message(data)
                        if ws.close_code == 4401 and attempt == 0:
                            _LOGGER.warning("RoomEncore server refused the token")
                except (aiohttp.ClientError, TimeoutError, ValueError) as exc:
                    _LOGGER.debug("RoomEncore websocket failed (%s)", type(exc).__name__)
                status("closed")
                await asyncio.sleep(BACKOFF[min(attempt, len(BACKOFF) - 1)])
                attempt += 1
        finally:
            with contextlib.suppress(Exception):
                status("closed")
