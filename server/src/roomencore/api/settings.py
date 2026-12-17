"""Settings endpoints: location (for sun triggers and local time) and country.

Async handlers so SettingsStore runs on the event loop (shared SQLite connection).
"""

from __future__ import annotations

import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, StrictBool

from roomencore.api.deps import get_store
from roomencore.errors import InvalidRequest
from roomencore.https_status import https_status
from roomencore.settings.location import timezones, valid_tz
from roomencore.settings.public_url import normalize
from roomencore.settings.store import Location, SettingsStore
from roomencore.state import StateStore

router = APIRouter(prefix="/settings")


def get_settings_store(request: Request) -> SettingsStore:
    return request.app.state.settings_store


Settings = Annotated[SettingsStore, Depends(get_settings_store)]
Store = Annotated[StateStore, Depends(get_store)]


class LocationIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    tz: str
    source: Literal["manual", "device", "ha"] = "manual"


class CountryIn(BaseModel):
    country: str | None = Field(default=None, pattern=r"^[A-Za-z]{2}$")


class PublicUrlIn(BaseModel):
    url: str | None = Field(max_length=500)


class EnabledIn(BaseModel):
    enabled: StrictBool


def _settings_json(settings: SettingsStore) -> dict:
    loc = settings.location()
    return {"location": None if loc is None else loc.__dict__.copy(),
            "country": settings.country(), "history_enabled": settings.history_enabled(),
            "tidy_queue": settings.tidy_queue(),
            "away_mode": settings.away_mode(), "public_url": settings.public_url()}


@router.get("")
async def get_settings(settings: Settings) -> dict:
    return _settings_json(settings)


@router.put("/location")
async def put_location(body: LocationIn, settings: Settings, store: Store) -> dict:
    if not valid_tz(body.tz):
        raise InvalidRequest(f"unknown time zone: {body.tz}")
    accepted = settings.set_location(Location(body.lat, body.lon, body.tz, body.source))
    if accepted:
        store.settings_changed()
    return {"accepted": accepted}


@router.put("/country")
async def put_country(body: CountryIn, settings: Settings, store: Store) -> dict:
    settings.set_country(body.country)
    store.settings_changed()
    return _settings_json(settings)


@router.put("/history")
async def put_history(body: EnabledIn, settings: Settings, store: Store) -> dict:
    settings.set_history_enabled(body.enabled)
    store.settings_changed()
    return _settings_json(settings)


@router.put("/tidy-queue")
async def put_tidy_queue(body: EnabledIn, settings: Settings, store: Store) -> dict:
    settings.set_tidy_queue(body.enabled)
    store.settings_changed()
    return _settings_json(settings)


@router.put("/away")
async def put_away(body: EnabledIn, settings: Settings, store: Store) -> dict:
    settings.set_away_mode(body.enabled)
    store.settings_changed()
    return _settings_json(settings)


@router.put("/public-url")
async def put_public_url(body: PublicUrlIn, settings: Settings, store: Store) -> dict:
    settings.set_public_url(None if body.url is None else normalize(body.url))
    store.settings_changed()
    return _settings_json(settings)


@router.get("/https")
async def get_https(request: Request, settings: Settings) -> dict:
    # The store is read here on the loop: its SQLite connection is not for other threads.
    # The rest runs in a thread because of the DNS lookup.
    return await asyncio.to_thread(
        https_status, request.app.state.tls, settings.public_url(), request.url.port,
        request.app.state.settings.port)


@router.get("/timezones")
async def get_timezones() -> list[str]:
    return timezones()
