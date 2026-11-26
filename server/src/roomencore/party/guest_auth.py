"""Guest bearer tokens: a separate credential that never opens host routes."""
from __future__ import annotations

from fastapi import Request

from roomencore.auth import Unauthorized
from roomencore.errors import Blocked
from roomencore.party.model import Guest


async def require_guest(request: Request) -> Guest:
    header = request.headers.get("authorization", "")
    token = header[7:] if header.lower().startswith("bearer ") else ""
    guest = request.app.state.party.guest_by_token(token) if token else None
    if guest is None:
        raise Unauthorized()
    if guest.blocked:
        raise Blocked("You have been blocked from this party")
    return guest
