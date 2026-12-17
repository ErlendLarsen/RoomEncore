"""FastAPI application factory."""

from __future__ import annotations

import asyncio
import logging
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.responses import FileResponse, JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from roomencore import __version__
from roomencore.api import (
    art,
    guest,
    home_settings,
    library,
    music_v2,
    pairing,
    party,
    party_public,
    queue,
    rest,
    scenes,
    services,
    spotify_public,
    ws,
)
from roomencore.api import automations as automations_api
from roomencore.api import history as history_api
from roomencore.api import media as media_api
from roomencore.api import music as music_api
from roomencore.api import settings as settings_api
from roomencore.auth import Unauthorized, load_or_create_token, require_token
from roomencore.automations.build import build_registry as automation_registry
from roomencore.automations.engine import Engine
from roomencore.automations.store import AutomationStore
from roomencore.certificate import Tls
from roomencore.config import Settings
from roomencore.db import open_db
from roomencore.errors import RoomEncoreError, error_code
from roomencore.history.recorder import HistoryRecorder
from roomencore.history.store import HistoryStore
from roomencore.https_url import https_address
from roomencore.music.accounts import AccountStore
from roomencore.music.catalog import ServiceShelf
from roomencore.music.connect import Build, ProviderFactory
from roomencore.music.playlist_edits import PlaylistEditor
from roomencore.music.ref_registry import Registry
from roomencore.music.registry import Music
from roomencore.music.search import SearchCache
from roomencore.music.sonos_accounts import SonosAccounts
from roomencore.pairing import PairingCodes
from roomencore.party.ratelimit import SlidingLimiter
from roomencore.party.store import PartyStore
from roomencore.queue_tidy import QueueTidy
from roomencore.scenes.store import SceneStore
from roomencore.settings.store import SettingsStore
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore
from roomencore.supervisor import announce, core_location

log = logging.getLogger(__name__)


def create_app(settings: Settings, backend: SonosBackend | None = None,
               music: Music | None = None, registry: Registry | None = None,
               build: dict[str, Build] | None = None, shelf: ServiceShelf | None = None,
               sonos_accounts: SonosAccounts | None = None) -> FastAPI:
    store = StateStore()
    db = open_db(settings.data_dir / "roomencore.db")
    settings_store = SettingsStore(db)
    history = HistoryStore(db)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        try:
            history.prune(time.time())
        except Exception:
            log.exception("history: startup prune failed")
        if backend is not None:
            await backend.start(store)
            await engine.start()
        if recorder is not None:
            await recorder.start()
        if tidy is not None:
            await tidy.start()
        # Fire and forget: a slow or absent Supervisor must never delay startup.
        announcing = asyncio.create_task(announce(settings, app.state.token))
        locating = asyncio.create_task(_ha_location(settings, settings_store, store))
        try:
            yield
        finally:
            announcing.cancel()
            locating.cancel()
            if backend is not None:
                if recorder is not None:
                    await recorder.stop()
                if tidy is not None:
                    await tidy.stop()
                await engine.stop()
                await backend.stop()
            db.close()

    app = FastAPI(title="RoomEncore", version=__version__, lifespan=lifespan)
    app.state.settings = settings
    app.state.tls = tls = Tls(settings)
    app.state.token = load_or_create_token(settings)
    app.state.store = store
    app.state.backend = backend
    app.state.music = music if music is not None else Music([])
    app.state.scenes = SceneStore(db)
    app.state.settings_store = settings_store
    app.state.party = PartyStore(db)
    app.state.join_limiter = SlidingLimiter(10, 60)
    app.state.pairing = PairingCodes()
    app.state.pair_limiter = SlidingLimiter(5, 60)
    app.state.guest_locks = {}
    app.state.automations = AutomationStore(db, automation_registry())
    engine = Engine(store, backend, app.state.scenes, app.state.automations, settings_store)
    app.state.engine = engine if backend is not None else None
    app.state.registry = registry if registry is not None else Registry()
    if hasattr(backend, "art_for_uri"):  # the real speakers: station logos they lack
        backend.art_for_uri = app.state.registry.art_for_uri
    if hasattr(backend, "episode_for_uri"):
        backend.episode_for_uri = app.state.registry.episode_for_uri
    if hasattr(backend, "direct"):  # speakers that refuse a service's Sonos uri
        backend.direct.lookup = app.state.registry.direct_for_uri
    app.state.history = history
    recorder = (HistoryRecorder(store, history, settings_store, app.state.registry)
                if backend is not None else None)
    app.state.history_recorder = recorder
    tidy = QueueTidy(store, backend, settings_store) if backend is not None else None
    # One AccountStore per file: it caches, so a second one would overwrite the first.
    app.state.accounts = (shelf.store if shelf is not None
                          else AccountStore(settings.data_dir / "music-accounts.json"))
    app.state.shelf = shelf
    app.state.sonos_accounts = sonos_accounts
    app.state.search_cache = SearchCache()
    app.state.playlist_editor = PlaylistEditor(app.state.registry, app.state.store)
    app.state.accounts_factory = ProviderFactory(app.state.accounts, app.state.registry,
                                                 build or {}, store)
    app.state.accounts_factory.restore()
    if shelf is not None:
        shelf.restore()

    @app.exception_handler(Unauthorized)
    async def unauthorized(_: Request, __: Unauthorized) -> JSONResponse:
        return JSONResponse({"error": "unauthorized"}, status_code=401)

    @app.exception_handler(RoomEncoreError)
    async def roomencore_error(_: Request, exc: RoomEncoreError) -> JSONResponse:
        status, code = error_code(exc)
        return JSONResponse({"error": code, "detail": str(exc)}, status_code=status)

    @app.exception_handler(StarletteHTTPException)
    async def not_found(request: Request, exc: StarletteHTTPException):
        if exc.status_code == 404 and request.url.path.startswith("/api/"):
            return JSONResponse({"error": "not_found", "detail": request.url.path},
                                status_code=404)
        return await http_exception_handler(request, exc)

    public = APIRouter(prefix="/api/v1")

    @public.api_route("/health", methods=["GET", "HEAD"])
    async def health(request: Request) -> dict:
        # What the server loaded, not the files now: a renewal may be half-written.
        info = tls.info if tls.serving else None
        url = info and https_address(settings_store.public_url(), info.names, request.url.port)
        return {"status": "ok", "version": __version__, "https_url": url}

    protected = APIRouter(prefix="/api/v1", dependencies=[Depends(require_token)])
    protected.include_router(rest.router)
    protected.include_router(queue.router)
    protected.include_router(queue.radio_router)
    protected.include_router(music_api.router)
    protected.include_router(library.router)
    protected.include_router(scenes.router)
    protected.include_router(music_v2.router)
    protected.include_router(services.router)
    protected.include_router(home_settings.router)
    protected.include_router(settings_api.router)
    protected.include_router(automations_api.router)
    protected.include_router(history_api.router)
    protected.include_router(media_api.router)
    protected.include_router(party.router)
    protected.include_router(pairing.router)

    public.include_router(art.router)
    public.include_router(spotify_public.router)
    public.include_router(party_public.router)
    public.include_router(pairing.public_router)
    public.include_router(guest.router)
    app.include_router(public)
    app.include_router(protected)
    app.include_router(ws.router)
    if settings.web_dir and settings.web_dir.is_dir():
        _serve_web(app, settings.web_dir)
    return app


async def _ha_location(settings: Settings, settings_store: SettingsStore,
                       store: StateStore) -> None:
    """In the add-on, take HA's home location when nothing is saved yet."""
    if not settings.supervisor_token or settings_store.location() is not None:
        return
    loc = await core_location(settings.supervisor_token)
    if loc is not None and settings_store.set_location(loc):
        store.settings_changed()


def _serve_web(app: FastAPI, web_dir: Path) -> None:
    """Static files at /, with index.html for app routes; /api keeps its JSON 404s."""
    index = web_dir / "index.html"

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    async def web(path: str) -> FileResponse:
        if path.startswith("api/"):
            raise HTTPException(status_code=404)
        file = (web_dir / path).resolve()
        if path and file.is_file() and file.is_relative_to(web_dir.resolve()):
            # The browser must always check for a new service worker, or updates never land.
            headers = {"Cache-Control": "no-cache"} if path == "sw.js" else None
            return FileResponse(file, headers=headers)
        return FileResponse(index)
