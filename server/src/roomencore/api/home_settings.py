"""Home layout endpoints: which sections Home shows, in what order, from which provider."""
from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from roomencore.api.music_v2 import Reg
from roomencore.api.settings import Settings, Store
from roomencore.music import pins
from roomencore.music.home_layout import (
    LOCAL,
    Section,
    SectionKind,
    default_layout,
    options,
    stored_layout,
    validate,
)
from roomencore.music.model import Kind

router = APIRouter(prefix="/settings/home")
MAX_SECTIONS = 50  # every added service can bring a pins section


class SectionIn(BaseModel):
    kind: SectionKind
    provider: str = Field(min_length=1, max_length=64)


class HomeLayoutIn(BaseModel):
    sections: list[SectionIn] = Field(max_length=MAX_SECTIONS)


class PinIn(BaseModel):
    """An item as the API lists it; other item fields are ignored."""
    ref: str = Field(min_length=1, max_length=500)
    kind: Kind
    title: str = Field(max_length=500)
    subtitle: str | None = Field(default=None, max_length=500)
    art_url: str | None = Field(default=None, max_length=2000)
    playable: bool = True
    browsable: bool = False
    provider: str = Field(min_length=1, max_length=64)


class PinsIn(BaseModel):
    items: list[PinIn] = Field(max_length=pins.MAX_PINS)


def _pins_json(settings: Settings) -> dict:
    return {"lists": {pins.RADIO: [], **settings.pins()}}


def _show_section(settings: Settings, section: Section) -> None:
    """A list that gets its first item also gets its place in a custom layout."""
    stored = stored_layout(settings.home_layout())
    if stored is not None and section not in stored:
        settings.set_home_layout([s.to_json() for s in [*stored, section]])


def _layout_json(settings: Settings, registry: Reg) -> dict:
    stored = stored_layout(settings.home_layout())
    sections = default_layout(registry, settings.pins()) if stored is None else stored
    return {"sections": [s.to_json() for s in sections], "custom": stored is not None,
            "options": options(registry)}


@router.get("")
async def get_home_layout(settings: Settings, registry: Reg) -> dict:
    return _layout_json(settings, registry)


@router.put("")
async def put_home_layout(body: HomeLayoutIn, settings: Settings, registry: Reg,
                          store: Store) -> dict:
    sections = [Section(s.kind, s.provider) for s in body.sections]
    validate(sections, registry, stored_layout(settings.home_layout()) or [])
    settings.set_home_layout([s.to_json() for s in sections])
    store.settings_changed()
    return _layout_json(settings, registry)


@router.delete("")
async def reset_home_layout(settings: Settings, registry: Reg, store: Store) -> dict:
    settings.set_home_layout(None)
    store.settings_changed()
    return _layout_json(settings, registry)


@router.get("/pins")
async def get_pins(settings: Settings) -> dict:
    return _pins_json(settings)


@router.put("/pins/{list_id}")
async def put_pins(list_id: str, body: PinsIn, settings: Settings, registry: Reg,
                   store: Store) -> dict:
    items = [pins.snapshot(i.model_dump()) for i in body.items]
    pins.check(list_id, items, registry)
    first = bool(items) and not settings.pins().get(list_id)
    settings.set_pins(list_id, items)
    if first:
        _show_section(settings, Section("pins", LOCAL if list_id == pins.RADIO else list_id))
    store.settings_changed()
    return _pins_json(settings)
