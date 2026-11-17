"""FastAPI application factory."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.responses import JSONResponse

from roomencore import __version__
from roomencore.api import rest
from roomencore.auth import Unauthorized, load_or_create_token, require_token
from roomencore.config import Settings
from roomencore.errors import InvalidRequest, NotFound, RoomEncoreError, SpeakerError
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore

ERROR_CODES: dict[type[RoomEncoreError], tuple[int, str]] = {
    NotFound: (404, "not_found"),
    InvalidRequest: (400, "invalid_request"),
    SpeakerError: (502, "speaker_error"),
}


def error_code(exc: Exception) -> tuple[int, str]:
    for cls, code in ERROR_CODES.items():
        if isinstance(exc, cls):
            return code
    return 500, "internal_error"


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

    app.include_router(public)
    app.include_router(protected)
    return app
