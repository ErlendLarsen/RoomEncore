"""FastAPI application factory."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.responses import JSONResponse

from roomencore import __version__
from roomencore.api import queue, rest, ws
from roomencore.auth import Unauthorized, load_or_create_token, require_token
from roomencore.config import Settings
from roomencore.errors import RoomEncoreError, error_code
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore


def create_app(settings: Settings, backend: SonosBackend | None = None) -> FastAPI:
    store = StateStore()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        if backend is not None:
            await backend.start(store)
        try:
            yield
        finally:
            if backend is not None:
                await backend.stop()

    app = FastAPI(title="RoomEncore", version=__version__, lifespan=lifespan)
    app.state.settings = settings
    app.state.token = load_or_create_token(settings)
    app.state.store = store
    app.state.backend = backend

    @app.exception_handler(Unauthorized)
    async def unauthorized(_: Request, __: Unauthorized) -> JSONResponse:
        return JSONResponse({"error": "unauthorized"}, status_code=401)

    @app.exception_handler(RoomEncoreError)
    async def roomencore_error(_: Request, exc: RoomEncoreError) -> JSONResponse:
        status, code = error_code(exc)
        return JSONResponse({"error": code, "detail": str(exc)}, status_code=status)

    public = APIRouter(prefix="/api/v1")

    @public.get("/health")
    async def health() -> dict:
        return {"status": "ok", "version": __version__}

    protected = APIRouter(prefix="/api/v1", dependencies=[Depends(require_token)])
    protected.include_router(rest.router)
    protected.include_router(queue.router)

    app.include_router(public)
    app.include_router(protected)
    app.include_router(ws.router)
    return app
