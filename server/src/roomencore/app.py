"""FastAPI application factory."""

from __future__ import annotations

from fastapi import APIRouter, FastAPI

from roomencore import __version__
from roomencore.config import Settings


def create_app(settings: Settings, backend=None) -> FastAPI:
    app = FastAPI(title="RoomEncore", version=__version__)
    app.state.settings = settings

    public = APIRouter(prefix="/api/v1")

    @public.get("/health")
    async def health() -> dict:
        return {"status": "ok", "version": __version__}

    app.include_router(public)
    return app
