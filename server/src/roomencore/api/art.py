"""Speaker artwork through the server.

Speakers serve art over plain http on port 1400, which an https page may not load.
<img> can't send a bearer header, so the token comes as a query parameter (as for the
WebSocket), and only URLs on a known speaker are fetched.
"""

from __future__ import annotations

import asyncio
from urllib.parse import urlsplit

import requests
from fastapi import APIRouter, HTTPException, Query, Request, Response

from roomencore.auth import Unauthorized, _matches

router = APIRouter()
TIMEOUT_S = 5


def fetch(url: str) -> tuple[bytes, str]:
    response = requests.get(url, timeout=TIMEOUT_S)
    response.raise_for_status()
    return response.content, response.headers.get("content-type", "image/jpeg")


@router.get("/art")
async def speaker_art(request: Request, u: str = Query(...), token: str = Query("")) -> Response:
    if not _matches(token, request.app.state.token):
        raise Unauthorized()
    parts = urlsplit(u)
    speakers = {room.ip for room in request.app.state.store.snapshot().rooms.values()}
    if parts.scheme != "http" or parts.port != 1400 or parts.hostname not in speakers:
        raise HTTPException(400, "not a speaker artwork URL")
    try:
        body, kind = await asyncio.to_thread(fetch, u)
    except requests.RequestException as exc:
        raise HTTPException(502, "speaker did not return the artwork") from exc
    return Response(body, media_type=kind, headers={"Cache-Control": "private, max-age=86400"})
