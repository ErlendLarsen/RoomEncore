"""Speaker artwork through the server.

Speakers serve art over plain http on port 1400, which an https page may not load.
<img> can't send a bearer header, so the token comes as a query parameter (as for the
WebSocket), and only URLs on a known speaker are fetched.
"""

from __future__ import annotations

import asyncio
import logging
from collections import OrderedDict
from collections.abc import Callable
from urllib.parse import urlsplit

import requests
from fastapi import APIRouter, HTTPException, Query, Request, Response

from roomencore.auth import Unauthorized, _matches

router = APIRouter()
log = logging.getLogger(__name__)
TIMEOUT_S = 5
CACHE_SIZE = 128
Art = tuple[bytes, str]


def fetch(url: str) -> tuple[bytes, str]:
    response = requests.get(url, timeout=TIMEOUT_S)
    response.raise_for_status()
    return response.content, response.headers.get("content-type", "image/jpeg")


class ArtCache:
    """Recent artwork in memory, so paging back and forth never asks the speaker again.
    Simultaneous requests for one URL share a single fetch; failures are not kept."""

    def __init__(self, limit: int = CACHE_SIZE) -> None:
        self._limit = limit
        self._done: OrderedDict[str, Art] = OrderedDict()
        self._pending: dict[str, asyncio.Future[Art]] = {}

    def __iter__(self):
        return iter(self._done)

    async def get(self, url: str, load: Callable[[str], Art]) -> Art:
        if url in self._done:
            self._done.move_to_end(url)
            return self._done[url]
        if url in self._pending:
            return await asyncio.shield(self._pending[url])
        future = asyncio.get_running_loop().create_future()
        self._pending[url] = future
        try:
            art = await asyncio.to_thread(load, url)
        except asyncio.CancelledError:
            future.cancel()
            raise
        except Exception as exc:
            future.set_exception(exc)
            future.exception()  # mark retrieved when nobody else waits
            raise
        finally:
            self._pending.pop(url, None)
        future.set_result(art)
        self._done[url] = art
        while len(self._done) > self._limit:
            self._done.popitem(last=False)
        return art


cache = ArtCache()


@router.get("/art")
async def speaker_art(request: Request, u: str = Query(...), token: str = Query("")) -> Response:
    if not _matches(token, request.app.state.token):
        raise Unauthorized()
    parts = urlsplit(u)
    speakers = {speaker.ip for speaker in request.app.state.store.snapshot().speakers.values()}
    if parts.scheme != "http" or parts.port != 1400 or parts.hostname not in speakers:
        raise HTTPException(400, "not a speaker artwork URL")
    try:
        body, kind = await cache.get(u, lambda url: fetch(url))
    except requests.RequestException as exc:
        log.warning("speaker artwork failed for %s: %s: %s", parts.hostname,
                    type(exc).__name__, exc)
        raise HTTPException(502, "speaker did not return the artwork") from exc
    return Response(body, media_type=kind, headers={"Cache-Control": "private, max-age=86400"})
