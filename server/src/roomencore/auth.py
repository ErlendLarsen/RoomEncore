"""API token: created on first run, required on every /api/v1 route except /health."""

from __future__ import annotations

import hmac
import logging
import os
import secrets

from fastapi import Request, WebSocket

from roomencore.config import Settings

log = logging.getLogger(__name__)


class Unauthorized(Exception):
    """Missing or wrong API token."""


def load_or_create_token(settings: Settings) -> str:
    if settings.token:
        return settings.token
    path = settings.data_dir / "token"
    if path.exists():
        existing = path.read_text().strip()
        if existing:
            return existing
        path.unlink()  # empty (interrupted write): never accept "" as a token
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    token = secrets.token_urlsafe(32)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(token)
    log.warning("RoomEncore API token created: %s", token)
    return token


def _matches(given: str | None, expected: str) -> bool:
    return bool(given) and hmac.compare_digest(given.encode(), expected.encode())


async def require_token(request: Request) -> None:
    header = request.headers.get("authorization", "")
    given = header[7:] if header.lower().startswith("bearer ") else None
    if not _matches(given, request.app.state.token):
        raise Unauthorized()


def check_ws_token(websocket: WebSocket) -> bool:
    return _matches(websocket.query_params.get("token"), websocket.app.state.token)
