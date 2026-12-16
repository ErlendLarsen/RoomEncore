"""Adding and removing Sonos music services."""
from __future__ import annotations

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from roomencore.api.deps import get_shelf, get_store
from roomencore.music.catalog import ServiceShelf
from roomencore.music.connect import CHANGED
from roomencore.state import StateStore

router = APIRouter(prefix="/music/catalog")
Shelf = Annotated[ServiceShelf, Depends(get_shelf)]
Store = Annotated[StateStore, Depends(get_store)]


async def _read_catalogue(shelf: ServiceShelf) -> None:
    """The first read asks a speaker, so it runs off the loop; later ones are cached."""
    await asyncio.to_thread(shelf.catalogue.all)


@router.get("")
async def catalogue(request: Request, shelf: Shelf) -> list[dict]:
    await _read_catalogue(shelf)
    try:
        seen = await request.app.state.sonos_accounts.seen_sids()
    except Exception:  # noqa: BLE001 - an offline speaker only costs the suggestions
        seen = set()
    return shelf.listing(seen)


@router.post("/{sid}", status_code=201)
async def add(sid: int, shelf: Shelf, store: Store) -> dict:
    await _read_catalogue(shelf)
    row = shelf.add(sid)
    store.music_event(dict(CHANGED))
    return row


@router.delete("/{sid}", status_code=204)
async def remove(sid: int, shelf: Shelf, store: Store) -> Response:
    shelf.remove(sid)
    store.music_event(dict(CHANGED))
    return Response(status_code=204)
