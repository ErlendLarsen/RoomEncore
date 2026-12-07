"""Pairing a phone: the host makes a short code, the phone trades it for the API token."""
from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from roomencore.errors import NotFound, RateLimited
from roomencore.settings.public_url import link_base

router = APIRouter(prefix="/pairing")
public_router = APIRouter(prefix="/pairing")


class ClaimIn(BaseModel):
    code: str = Field(max_length=20)


@router.post("")
async def create(request: Request) -> dict:
    code, expires_at = request.app.state.pairing.create()
    base = link_base(request.app.state.settings_store.public_url(), str(request.base_url))
    return {"code": code, "expires_at": expires_at, "pair_url": f"{base}/#pair={code}"}


@public_router.post("/claim")
async def claim(body: ClaimIn, request: Request) -> dict:
    app = request.app
    host = request.client.host if request.client else "unknown"
    if app.state.pair_limiter.full(host):
        raise RateLimited("Too many wrong codes, try again in a minute")
    if not app.state.pairing.claim(body.code.strip()):
        app.state.pair_limiter.hit(host)
        raise NotFound("no such pairing code")
    return {"token": app.state.token}
