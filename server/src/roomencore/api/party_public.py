"""Joining a party: the one party route that needs no token (the code is the credential)."""
from __future__ import annotations

import hmac
import unicodedata

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from roomencore.errors import InvalidRequest, NotFound, RateLimited

router = APIRouter(prefix="/party")


class JoinIn(BaseModel):
    code: str = Field(max_length=200)
    name: str = Field(max_length=200)


@router.post("/join")
async def join(body: JoinIn, request: Request) -> dict:
    app = request.app
    host = request.client.host if request.client else "unknown"
    if not app.state.join_limiter.hit(host):
        raise RateLimited("Too many join attempts, try again in a minute")
    name = body.name.strip()
    if not 1 <= len(name) <= 30:
        raise InvalidRequest("name must be 1-30 characters")
    if any(unicodedata.category(ch) in ("Cc", "Cf") and ch != "\u200d" for ch in name):
        raise InvalidRequest("name must not contain control characters")
    party = app.state.party.get()
    if party is None or not hmac.compare_digest(party.code.encode(), body.code.encode()):
        raise NotFound("no such party")
    guest, token = app.state.party.add_guest(name)
    app.state.store.party_changed()
    return {"token": token, "guest": {"id": guest.id, "name": guest.name}}
