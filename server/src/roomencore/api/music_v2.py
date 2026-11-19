"""M3 music routes (spec §7.7), mounted under /api/v1 behind the token."""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from roomencore.api.deps import get_registry
from roomencore.errors import InvalidRequest, NotSupported
from roomencore.music.model import KINDS, Capability
from roomencore.music.ref_registry import Registry
from roomencore.music.search import search_all

router = APIRouter()
Reg = Annotated[Registry, Depends(get_registry)]
Q = Annotated[str, Query(min_length=1, max_length=200)]

SEARCH_KINDS = ["track", "album", "artist", "playlist", "station"]


def _csv(raw: str | None) -> list[str] | None:
    return [s for s in (raw or "").split(",") if s] or None


def _kinds(raw: str | None) -> list[str]:
    kinds = _csv(raw) or SEARCH_KINDS
    bad = [k for k in kinds if k not in KINDS]
    if bad:
        raise InvalidRequest(f"unknown kind: {bad[0]}")
    return kinds


@router.get("/search")
async def search(request: Request, q: Q, registry: Reg, kinds: str | None = None,
                 providers: str | None = None,
                 limit: Annotated[int, Query(ge=1, le=50)] = 10) -> dict:
    return await search_all(registry, q, _kinds(kinds), _csv(providers), limit,
                            cache=request.app.state.search_cache)


@router.get("/search/more")
async def search_more(provider: str, kind: str, q: Q, registry: Reg,
                      cursor: str | None = None,
                      limit: Annotated[int, Query(ge=1, le=50)] = 50) -> dict:
    [kind] = _kinds(kind)
    p = registry.require(provider, Capability.SEARCH)
    pages = await p.search(q, [kind], limit, cursor)
    page = pages.get(kind)
    if page is None:
        raise NotSupported(f"{provider} cannot search {kind}")
    return {"items": [i.to_json() for i in page.items], "next": page.next}
