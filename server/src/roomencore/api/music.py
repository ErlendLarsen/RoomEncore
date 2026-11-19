"""Music search, albums and service linking."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable
from typing import Annotated, Any, get_args

from fastapi import APIRouter, Depends, HTTPException, Query

from roomencore.api.deps import get_music
from roomencore.errors import InvalidRequest, RoomEncoreError, SpeakerError
from roomencore.model import MediaKind, to_jsonable
from roomencore.music.registry import Music

log = logging.getLogger(__name__)
router = APIRouter(prefix="/music")
Registry = Annotated[Music, Depends(get_music)]
KINDS = set(get_args(MediaKind))


def _parse_kinds(raw: str) -> list[MediaKind]:
    kinds = [k.strip() for k in raw.split(",") if k.strip()]
    if not kinds or any(k not in KINDS for k in kinds):
        raise HTTPException(status_code=422, detail="unknown kind")
    return kinds  # type: ignore[return-value]


@router.get("/search")
async def search(music: Registry, q: Annotated[str, Query(min_length=1, max_length=200)],
                 kinds: str = "track,album,playlist",
                 limit: Annotated[int, Query(ge=1, le=50)] = 20) -> dict:
    return {"sections": to_jsonable(await music.search(q, _parse_kinds(kinds), limit))}


@router.get("/albums/{service}/{album_id}")
async def album(service: str, album_id: str, music: Registry) -> dict:
    provider = music.provider(service)
    try:
        head, tracks = await provider.album(album_id)
    except RoomEncoreError:
        raise
    except Exception as exc:  # noqa: BLE001 - never leak provider internals
        log.warning("album lookup failed: service=%s error=%s", service, type(exc).__name__)
        raise SpeakerError("could not reach the music service") from None
    return {"album": to_jsonable(head), "tracks": to_jsonable(tracks)}


@router.get("/services")
async def services(music: Registry) -> list[dict]:
    out = []
    for p in music.providers():
        smapi = hasattr(p, "begin_link")
        linked = await asyncio.to_thread(p.linked) if smapi else True  # may block on first call
        out.append({"name": p.name, "kind": "smapi" if smapi else "catalogue", "linked": linked})
    return out


def _linkable(music: Music, name: str) -> Any:
    p = music.provider(name)
    if not hasattr(p, "begin_link"):
        raise InvalidRequest(f"{name} does not need linking")
    return p


async def _link_call(coro: Awaitable[Any]) -> Any:
    try:
        return await coro
    except RoomEncoreError:
        raise
    except Exception as exc:  # noqa: BLE001 - never leak link codes or tokens
        log.warning("service link failed: error=%s", type(exc).__name__)
        raise SpeakerError("could not reach the service to link it") from None


@router.post("/services/{name}/link")
async def begin_link(name: str, music: Registry) -> dict:
    return {"url": await _link_call(_linkable(music, name).begin_link())}


@router.post("/services/{name}/link/complete")
async def complete_link(name: str, music: Registry) -> dict:
    await _link_call(_linkable(music, name).complete_link())
    return {"linked": True}
