"""Home layout endpoints: which sections Home shows, in what order, from which provider."""
from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from roomencore.api.music_v2 import Reg
from roomencore.api.settings import Settings, Store
from roomencore.music.home_layout import (
    Section,
    SectionKind,
    default_layout,
    options,
    stored_layout,
    validate,
)

router = APIRouter(prefix="/settings/home")
MAX_SECTIONS = 20


class SectionIn(BaseModel):
    kind: SectionKind
    provider: str = Field(min_length=1, max_length=64)


class HomeLayoutIn(BaseModel):
    sections: list[SectionIn] = Field(max_length=MAX_SECTIONS)


def _layout_json(settings: Settings, registry: Reg) -> dict:
    stored = stored_layout(settings.home_layout())
    sections = default_layout(registry) if stored is None else stored
    return {"sections": [s.to_json() for s in sections], "custom": stored is not None,
            "options": options(registry)}


@router.get("")
async def get_home_layout(settings: Settings, registry: Reg) -> dict:
    return _layout_json(settings, registry)


@router.put("")
async def put_home_layout(body: HomeLayoutIn, settings: Settings, registry: Reg,
                          store: Store) -> dict:
    sections = [Section(s.kind, s.provider) for s in body.sections]
    validate(sections, registry)
    settings.set_home_layout([s.to_json() for s in sections])
    store.settings_changed()
    return _layout_json(settings, registry)


@router.delete("")
async def reset_home_layout(settings: Settings, registry: Reg, store: Store) -> dict:
    settings.set_home_layout(None)
    store.settings_changed()
    return _layout_json(settings, registry)
