"""Sonos favourites and playlists, and adding tracks to playlists."""

from __future__ import annotations

from typing import Annotated, Self

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field, field_validator, model_validator

from roomencore.api.deps import get_backend, get_registry
from roomencore.errors import NotSupported
from roomencore.model import to_jsonable
from roomencore.music.ref_registry import Registry
from roomencore.music.streams import is_stream
from roomencore.sonos.backend import SonosBackend

router = APIRouter(prefix="/library")
Backend = Annotated[SonosBackend, Depends(get_backend)]
Reg = Annotated[Registry, Depends(get_registry)]


class NewPlaylist(BaseModel):
    title: str

    @field_validator("title")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("title must not be blank")
        return v


class AddItem(BaseModel):
    """Either a uri (with optional metadata) or a queue position to copy from."""

    uri: str | None = Field(default=None, min_length=1)
    metadata: str | None = None
    group_id: str | None = None
    queue_position: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def _one_form(self) -> Self:
        by_uri = self.uri is not None
        by_queue = self.group_id is not None and self.queue_position is not None
        partial = (self.group_id is None) != (self.queue_position is None)
        if partial or by_uri == by_queue or (by_queue and self.metadata is not None):
            raise ValueError("give either uri (+ metadata) or group_id + queue_position")
        return self


@router.get("/favorites")
async def favorites(backend: Backend, registry: Reg) -> dict:
    items = to_jsonable(await backend.get_favorites())
    album_ref = getattr(registry.peek("sonos"), "album_ref", None)
    for item in items if album_ref else []:
        if ref := album_ref(item["uri"]):
            item["album_ref"] = ref
    return {"items": items}


@router.get("/playlists")
async def playlists(backend: Backend) -> dict:
    return {"items": to_jsonable(await backend.get_playlists())}


@router.post("/playlists", status_code=201)
async def create_playlist(body: NewPlaylist, backend: Backend) -> dict:
    return {"id": await backend.create_playlist(body.title)}


@router.get("/playlists/{playlist_id}/items")
async def playlist_items(playlist_id: str, backend: Backend,
                         offset: Annotated[int, Query(ge=0)] = 0,
                         limit: Annotated[int, Query(ge=1, le=500)] = 100) -> dict:
    items, total = await backend.get_playlist_items(playlist_id, offset, limit)
    return {"items": to_jsonable(items), "total": total}


@router.post("/playlists/{playlist_id}/items", status_code=204)
async def add_item(playlist_id: str, body: AddItem, backend: Backend) -> Response:
    if body.uri is not None:
        uri, metadata = body.uri, body.metadata
    else:
        uri, metadata = await backend.queue_item_didl(body.group_id, body.queue_position)
    if is_stream(uri):
        raise NotSupported("a station cannot be added to a playlist")
    await backend.add_to_playlist(playlist_id, uri, metadata)
    return Response(status_code=204)
