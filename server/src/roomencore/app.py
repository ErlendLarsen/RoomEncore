"""FastAPI application factory."""

from __future__ import annotations

from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.responses import JSONResponse

from roomencore import __version__
from roomencore.auth import Unauthorized, load_or_create_token, require_token
from roomencore.config import Settings


def create_app(settings: Settings, backend=None) -> FastAPI:
    app = FastAPI(title="RoomEncore", version=__version__)
    app.state.settings = settings
    app.state.token = load_or_create_token(settings)

    @app.exception_handler(Unauthorized)
    async def unauthorized(_: Request, __: Unauthorized) -> JSONResponse:
        return JSONResponse({"error": "unauthorized"}, status_code=401)

    public = APIRouter(prefix="/api/v1")

    @public.get("/health")
    async def health() -> dict:
        return {"status": "ok", "version": __version__}

    protected = APIRouter(prefix="/api/v1", dependencies=[Depends(require_token)])

    @protected.get("/state")
    async def state() -> dict:
        return {}

    app.include_router(public)
    app.include_router(protected)
    return app
