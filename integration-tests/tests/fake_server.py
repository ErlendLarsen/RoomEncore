"""A fake RoomEncore server for integration tests (aiohttp, 127.0.0.1, random port).

Built in: public `GET /api/v1/health`, bearer-checked `GET /api/v1/state`, and the
WebSocket `/api/v1/ws?token=` (sends the state first, closes with 4401 on a bad token).

Extend it per test with `server.on(method, path, handler)`. `path` may hold `{name}`
placeholders; the handler gets `(request, body, **params)` and returns `(status, body)`;
`body` may be JSON-able, bytes (served as image/jpeg) or a ready `web.Response`.
Every request (except the WebSocket) lands in `server.requests`.
"""

from __future__ import annotations

import json
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from aiohttp import WSMsgType, web
from aiohttp.test_utils import TestServer

Reply = tuple[int, Any]
Handler = Callable[..., Reply | Awaitable[Reply]]


@dataclass
class Recorded:
    method: str
    path: str  # path plus query string
    body: Any


class FakeServer:
    def __init__(self, token: str = "test-token", version: str = "0.24.0") -> None:
        self.token = token
        self.version = version
        self.state: dict[str, Any] = {"speakers": {}, "groups": {}, "version": 1}
        self.requests: list[Recorded] = []
        self.ws_connects = 0
        self._sockets: set[web.WebSocketResponse] = set()
        self._routes: list[tuple[str, re.Pattern[str], Handler]] = []
        self._server: TestServer | None = None
        self._closing = False
        self.on("GET", "/api/v1/state", lambda request, body: (200, self.state))

    # ---- extension points -------------------------------------------------------------
    def on(self, method: str, path: str, handler: Handler) -> None:
        """Add or replace a route. Later registrations win."""
        pattern = re.compile("^" + re.sub(r"\{(\w+)\}", r"(?P<\1>[^/]+)", path) + "$")
        self._routes.insert(0, (method.upper(), pattern, handler))

    def reply(self, method: str, path: str, status: int, body: Any = None) -> None:
        """Shortcut for a canned response."""
        self.on(method, path, lambda request, _body, **_: (status, body))

    async def send(self, message: dict[str, Any]) -> None:
        """Push one message to every open WebSocket."""
        for ws in list(self._sockets):
            await ws.send_json(message)

    async def drop_ws(self) -> None:
        """Close every open WebSocket, as a restarting server would."""
        for ws in list(self._sockets):
            await ws.close(code=1012)

    # ---- lifecycle --------------------------------------------------------------------
    @property
    def url(self) -> str:
        assert self._server is not None
        return str(self._server.make_url("")).rstrip("/")

    @property
    def port(self) -> int:
        assert self._server is not None and self._server.port is not None
        return self._server.port

    async def start(self) -> None:
        app = web.Application()
        app.router.add_get("/api/v1/health", self._health)
        app.router.add_get("/api/v1/ws", self._ws)
        app.router.add_route("*", "/{tail:.*}", self._dispatch)
        self._server = TestServer(app, host="127.0.0.1")
        await self._server.start_server()

    async def close(self) -> None:
        self._closing = True  # refuse reconnects so shutdown doesn't wait on a live socket
        await self.drop_ws()
        if self._server is not None:
            await self._server.close()

    # ---- handlers ---------------------------------------------------------------------
    def _authorised(self, request: web.Request) -> bool:
        if request.path == "/api/v1/art":  # like the real server: <img> can't send headers
            return request.query.get("token") == self.token
        return request.headers.get("Authorization") == f"Bearer {self.token}"

    async def _health(self, request: web.Request) -> web.Response:
        self.requests.append(Recorded("GET", request.path_qs, None))
        return web.json_response({"status": "ok", "version": self.version})

    async def _dispatch(self, request: web.Request) -> web.Response:
        body = await request.json() if request.can_read_body else None
        self.requests.append(Recorded(request.method, request.path_qs, body))
        if not self._authorised(request):
            return web.json_response({"error": "unauthorized"}, status=401)
        for method, pattern, handler in self._routes:
            match = pattern.match(request.path)
            if method == request.method and match:
                result = handler(request, body, **match.groupdict())
                status, payload = await result if isinstance(result, Awaitable) else result
                if isinstance(payload, web.StreamResponse):
                    return payload
                if payload is None:
                    return web.Response(status=status)
                if isinstance(payload, bytes):
                    return web.Response(status=status, body=payload, content_type="image/jpeg")
                return web.Response(status=status, text=json.dumps(payload),
                                    content_type="application/json")
        return web.json_response({"error": "not_found"}, status=404)

    async def _ws(self, request: web.Request) -> web.StreamResponse:
        if self._closing:
            return web.Response(status=503)
        ws = web.WebSocketResponse()
        await ws.prepare(request)
        if request.query.get("token") != self.token:
            await ws.close(code=4401)
            return ws
        self.ws_connects += 1
        self._sockets.add(ws)
        try:
            await ws.send_json({"type": "state", "state": self.state})
            async for msg in ws:
                if msg.type == WSMsgType.TEXT and json.loads(msg.data).get("type") == "ping":
                    await ws.send_json({"type": "pong"})
        finally:
            self._sockets.discard(ws)
        return ws
