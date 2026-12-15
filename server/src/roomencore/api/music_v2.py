"""M3 music routes (spec §7.7), mounted under /api/v1 behind the token."""
from __future__ import annotations

import logging
import time
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field

from roomencore.api.deps import get_editor, get_factory, get_registry
from roomencore.errors import InvalidRequest, NotSupported, ProviderAuthExpired
from roomencore.history.shelves import local_shelves, with_album_refs
from roomencore.music.artist_page import artist_page
from roomencore.music.connect import ProviderFactory
from roomencore.music.home import build_home, provider_home
from roomencore.music.home_layout import stored_layout
from roomencore.music.model import KINDS, Capability, Page, Shelf, parse_ref
from roomencore.music.playlist_edits import PlaylistEditor
from roomencore.music.ref_registry import Registry
from roomencore.music.search import search_all

logger = logging.getLogger(__name__)
router = APIRouter()
Reg = Annotated[Registry, Depends(get_registry)]
Q = Annotated[str, Query(min_length=1, max_length=200)]
Ed = Annotated[PlaylistEditor, Depends(get_editor)]
Fac = Annotated[ProviderFactory, Depends(get_factory)]
Ids = Annotated[list[str], Field(min_length=1, max_length=1000)]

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
    out = []
    for p in registry.providers():
        row = {"id": p.id, "name": p.name, "status": p.status(),
               "capabilities": sorted(c.value for c in p.capabilities),
               "library_kinds": list(p.library_kinds),
               "sonos_account": await _sonos_linked(p)}
        if hasattr(p, "own_app"):
            row["own_app"] = p.own_app
        out.append(row)
    return out


async def _sonos_linked(p) -> bool | None:
    try:
        return await p.sonos_linked() if hasattr(p, "sonos_linked") else None
    except Exception:  # noqa: BLE001 - an offline speaker must not break the list
        return None


@router.get("/music/home")
async def home(request: Request, registry: Reg) -> dict:
    st = request.app.state
    try:
        local = local_shelves(st.history, st.settings_store, st.store, registry, time.time())
        local = await with_album_refs(local, registry)
    except Exception:  # noqa: BLE001 - history trouble must not sink Home
        logger.exception("local history shelves failed")
        local = []
    layout = stored_layout(st.settings_store.home_layout())
    return _shelves(await build_home(registry, layout, local))


def _shelves(shelves: list[Shelf]) -> dict:
    return {"shelves": [{"title": s.title, "provider": s.provider, "section": s.section,
                         "items": [i.to_json() for i in s.items]} for s in shelves]}


@router.get("/music/{provider}/home")
async def service_home(provider: str, registry: Reg) -> dict:
    return _shelves(await provider_home(registry.get(provider)))


@router.get("/music/{provider}/discover")
async def service_discover(provider: str, registry: Reg) -> dict:
    p = registry.get(provider)
    fn = getattr(p, "discover", None)
    if fn is None:
        return _shelves([])
    status = getattr(p, "discover_status", p.status)()
    if status == "needs_reconnect":
        raise ProviderAuthExpired(f"relink {p.name} in RoomEncore")
    if status != "connected":
        return _shelves([])
    try:
        return _shelves([sh for sh in await fn() if sh.items])
    except ProviderAuthExpired:
        raise
    except Exception:  # noqa: BLE001 - discover is a bonus page, never a 500
        logger.exception("discover failed for %s", provider)
        return _shelves([])


@router.get("/music/items/{ref:path}/children")
async def children(ref: str, registry: Reg, cursor: str | None = None) -> dict:
    parse_ref(ref)
    return _page(await registry.for_ref(ref).children(ref, cursor))


@router.get("/music/items/{ref:path}/links")
async def links(ref: str, registry: Reg) -> dict:
    parse_ref(ref)
    found = await registry.for_ref(ref).links(ref)
    return {kind: item.to_json() if item else None for kind, item in found.items()}


@router.get("/music/artists/{ref:path}")
async def artist(ref: str, registry: Reg) -> dict:
    parse_ref(ref)
    return await artist_page(registry.for_ref(ref), ref)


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


class NameBody(BaseModel):
    name: Annotated[str, Field(min_length=1, max_length=200)]


class AddBody(BaseModel):
    refs: Ids
    position: Annotated[int | None, Field(ge=0)] = None


class EntriesBody(BaseModel):
    entries: Ids


def _done() -> Response:
    return Response(status_code=204)


@router.post("/music/{provider}/playlists", status_code=201)
async def create_playlist(provider: str, body: NameBody, editor: Ed) -> dict:
    return (await editor.create(provider, body.name)).to_json()


# The /items and /order routes must come before the bare {ref:path} ones, which would
# otherwise swallow the suffix into the ref.
@router.post("/music/playlists/{ref:path}/items")
async def add_items(ref: str, body: AddBody, editor: Ed) -> dict:
    return await editor.add(ref, body.refs, body.position)


@router.delete("/music/playlists/{ref:path}/items", status_code=204)
async def remove_items(ref: str, body: EntriesBody, editor: Ed) -> Response:
    await editor.remove(ref, body.entries)
    return _done()


@router.put("/music/playlists/{ref:path}/order", status_code=204)
async def reorder(ref: str, body: EntriesBody, editor: Ed) -> Response:
    await editor.reorder(ref, body.entries)
    return _done()


@router.patch("/music/playlists/{ref:path}", status_code=204)
async def rename_playlist(ref: str, body: NameBody, editor: Ed) -> Response:
    await editor.rename(ref, body.name)
    return _done()


@router.delete("/music/playlists/{ref:path}", status_code=204)
async def delete_playlist(ref: str, editor: Ed) -> Response:
    await editor.delete(ref)
    return _done()


@router.put("/music/library/{ref:path}", status_code=204)
async def save(ref: str, registry: Reg) -> Response:
    parse_ref(ref)
    await registry.require(ref, Capability.SAVE).save(ref)
    return _done()


@router.delete("/music/library/{ref:path}", status_code=204)
async def unsave(ref: str, registry: Reg) -> Response:
    parse_ref(ref)
    await registry.require(ref, Capability.SAVE).unsave(ref)
    return _done()


async def _body(request: Request) -> dict:
    # Read raw so a rejected paste never comes back in a validation error.
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise InvalidRequest("body must be a JSON object")
    return body


@router.post("/music/accounts/{provider}/connect")
async def connect(provider: str, request: Request, factory: Fac) -> dict:
    return await factory.connect(provider, await _body(request))


@router.post("/music/accounts/{provider}/complete")
async def complete(provider: str, request: Request, factory: Fac) -> dict:
    return await factory.complete(provider, await _body(request))


@router.delete("/music/accounts/{provider}", status_code=204)
async def disconnect(provider: str, factory: Fac, which: str | None = None) -> Response:
    await factory.disconnect(provider, which)
    return _done()
