"""Playback, volume and grouping endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field

from roomencore.api.deps import get_backend, get_registry, get_store
from roomencore.errors import InvalidRequest
from roomencore.model import Repeat, to_jsonable
from roomencore.music.ref_registry import Registry
from roomencore.music.refs import annotate_refs
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore

router = APIRouter()
Backend = Annotated[SonosBackend, Depends(get_backend)]


class Volume(BaseModel):
    volume: int = Field(ge=0, le=100)


class Mute(BaseModel):
    muted: bool


class Seek(BaseModel):
    position_s: int = Field(ge=0)


class PlayMode(BaseModel):
    shuffle: bool | None = None
    repeat: Repeat | None = None


class Crossfade(BaseModel):
    on: bool


class SleepTimer(BaseModel):
    minutes: int | None = Field(..., ge=0, le=1439)


class Eq(BaseModel):
    bass: int | None = Field(default=None, ge=-10, le=10)
    treble: int | None = Field(default=None, ge=-10, le=10)
    loudness: bool | None = None
    sub_gain: int | None = Field(default=None, ge=-15, le=15)
    surround_tv: int | None = Field(default=None, ge=-15, le=15)
    surround_music: int | None = Field(default=None, ge=-15, le=15)


class Regroup(BaseModel):
    coordinator_id: str
    member_ids: list[str]


@router.get("/state")
async def get_state(store: Annotated[StateStore, Depends(get_store)],
                    registry: Annotated[Registry, Depends(get_registry)]) -> dict:
    return annotate_refs(to_jsonable(store.snapshot()), registry.ref_for_uri)


@router.post("/groups/{group_id}/play", status_code=204)
async def play(group_id: str, backend: Backend) -> Response:
    await backend.play(group_id)
    return Response(status_code=204)


@router.post("/groups/{group_id}/pause", status_code=204)
async def pause(group_id: str, backend: Backend) -> Response:
    await backend.pause(group_id)
    return Response(status_code=204)


@router.post("/groups/{group_id}/next", status_code=204)
async def next_track(group_id: str, backend: Backend) -> Response:
    await backend.next(group_id)
    return Response(status_code=204)


@router.post("/groups/{group_id}/previous", status_code=204)
async def previous_track(group_id: str, backend: Backend) -> Response:
    await backend.previous(group_id)
    return Response(status_code=204)


@router.post("/groups/{group_id}/seek", status_code=204)
async def seek(group_id: str, body: Seek, backend: Backend) -> Response:
    await backend.seek(group_id, body.position_s)
    return Response(status_code=204)


@router.post("/groups/{group_id}/volume", status_code=204)
async def group_volume(group_id: str, body: Volume, backend: Backend) -> Response:
    await backend.set_group_volume(group_id, body.volume)
    return Response(status_code=204)


@router.post("/groups/{group_id}/play-mode", status_code=204)
async def play_mode(group_id: str, body: PlayMode, backend: Backend) -> Response:
    await backend.set_play_mode(group_id, body.shuffle, body.repeat)
    return Response(status_code=204)


@router.post("/groups/{group_id}/crossfade", status_code=204)
async def crossfade(group_id: str, body: Crossfade, backend: Backend) -> Response:
    await backend.set_crossfade(group_id, body.on)
    return Response(status_code=204)


@router.post("/groups/{group_id}/sleep-timer", status_code=204)
async def sleep_timer(group_id: str, body: SleepTimer, backend: Backend) -> Response:
    seconds = body.minutes * 60 if body.minutes else None
    await backend.set_sleep_timer(group_id, seconds)
    return Response(status_code=204)


@router.post("/speakers/{speaker_id}/eq", status_code=204)
async def speaker_eq(speaker_id: str, body: Eq, backend: Backend) -> Response:
    if all(v is None for v in body.model_dump().values()):
        raise InvalidRequest(
            "eq needs bass, treble, loudness, sub_gain, surround_tv or surround_music")
    await backend.set_speaker_eq(speaker_id, body.bass, body.treble, body.loudness,
                              body.sub_gain, body.surround_tv, body.surround_music)
    return Response(status_code=204)


@router.post("/speakers/{speaker_id}/volume", status_code=204)
async def speaker_volume(speaker_id: str, body: Volume, backend: Backend) -> Response:
    await backend.set_speaker_volume(speaker_id, body.volume)
    return Response(status_code=204)


@router.post("/speakers/{speaker_id}/mute", status_code=204)
async def speaker_mute(speaker_id: str, body: Mute, backend: Backend) -> Response:
    await backend.set_speaker_mute(speaker_id, body.muted)
    return Response(status_code=204)


@router.put("/groups")
async def regroup(body: Regroup, backend: Backend) -> dict:
    return {"group_id": await backend.regroup(body.coordinator_id, body.member_ids)}


@router.post("/speakers/{speaker_id}/ungroup", status_code=204)
async def ungroup(speaker_id: str, backend: Backend) -> Response:
    await backend.ungroup(speaker_id)
    return Response(status_code=204)
