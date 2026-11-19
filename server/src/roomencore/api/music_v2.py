"""M3 music routes (spec §7.7), mounted under /api/v1 behind the token."""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from roomencore.api.deps import get_registry
from roomencore.errors import InvalidRequest, NotSupported
from roomencore.music.home import build_home
from roomencore.music.model import KINDS, Capability, Page, parse_ref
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
    return _page(page)


def _page(page: Page) -> dict:
    return {"items": [i.to_json() for i in page.items], "next": page.next}


@router.get("/music/providers")
async def providers(registry: Reg) -> list[dict]:
    return [{"id": p.id, "name": p.name, "status": p.status(),
             "capabilities": sorted(c.value for c in p.capabilities),
             "library_kinds": list(p.library_kinds)} for p in registry.providers()]


@router.get("/music/home")
async def home(registry: Reg) -> dict:
    return {"shelves": [{"title": s.title, "provider": s.provider,
                         "items": [i.to_json() for i in s.items]}
                        for s in await build_home(registry)]}


@router.get("/music/items/{ref:path}/children")
async def children(ref: str, registry: Reg, cursor: str | None = None) -> dict:
    parse_ref(ref)
    return _page(await registry.for_ref(ref).children(ref, cursor))


@router.get("/music/items/{ref:path}")
async def item(ref: str, registry: Reg) -> dict:
    parse_ref(ref)
    return (await registry.for_ref(ref).item(ref)).to_json()


@router.get("/music/{provider}/library/{kind}")
async def library(provider: str, kind: str, registry: Reg, cursor: str | None = None) -> dict:
    p = registry.require(provider, Capability.LIBRARY)
    if kind not in p.library_kinds:
        raise NotSupported(f"{p.name} has no {kind} library")
    return _page(await p.library(kind, cursor))
