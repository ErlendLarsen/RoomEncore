"""Run the server: python -m roomencore. ROOMENCORE_FAKE=1 uses three demo speakers."""

import asyncio
import contextlib
import logging
import os
import sys

import uvicorn

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.logs import RedactToken
from roomencore.model import MediaItem
from roomencore.music.accounts import AccountStore
from roomencore.music.apple import AppleCatalog
from roomencore.music.catalog import ServiceShelf, SonosCatalogue
from roomencore.music.fake import FakeCatalogue, FakeProvider
from roomencore.music.providers.fake import FakeProvider as FakeV2
from roomencore.music.ref_registry import Registry
from roomencore.music.registry import Music
from roomencore.music.smapi import SmapiService
from roomencore.music.sonos_accounts import SonosAccounts
from roomencore.music.tokens import TokenFile
from roomencore.music.wiring import real_build
from roomencore.serve import DualServer
from roomencore.sonos.fake import FakeBackend
from roomencore.sonos.soco_backend import SocoBackend
from roomencore.supervisor import core_country


def _demo_providers() -> list[FakeProvider]:
    def item(service: str, id: str, title: str, kind: str, sub: str) -> MediaItem:
        return MediaItem(id=id, title=title, subtitle=sub, art_url=None, kind=kind,  # type: ignore[arg-type]
                         service=service, uri=f"demo:{id}", metadata=None)

    def provider(service: str, linkable: bool) -> FakeProvider:
        album = item(service, "demo-album", "Demo Album", "album", "Demo Artist")
        tracks = [item(service, f"demo-t{n}", f"Demo Track {n}", "track", "Demo Artist")
                  for n in (1, 2, 3)]
        return FakeProvider(service, [album, *tracks,
                                      item(service, "demo-pl", "Demo Mix", "playlist", "Playlist")],
                            albums={"demo-album": tracks}, linkable=linkable)
    return [provider("Apple Music", False), provider("Spotify", True)]


def _country(settings: Settings) -> str:
    """The env wins; else Home Assistant's country; else "us"."""
    if settings.country:
        return settings.country
    ha = asyncio.run(core_country(settings.supervisor_token)) if settings.supervisor_token else None
    return ha or "us"


def configure_logging(level: str) -> None:
    logging.basicConfig(level=level.upper())
    # aiohttp logs every speaker NOTIFY at INFO; keep only problems.
    logging.getLogger("aiohttp.access").setLevel(logging.WARNING)
    # SoCo's debug lines carry what we send the speakers, stream addresses with tokens included.
    logging.getLogger("soco").setLevel(logging.INFO)


def main() -> None:
    settings = Settings.from_env()
    configure_logging(settings.log_level)
    registry = Registry()
    build = None
    holder: dict = {}
    tokens = TokenFile(settings.data_dir / "music-tokens.json")
    fake = os.environ.get("ROOMENCORE_FAKE") == "1"
    if fake:
        backend = FakeBackend([("RINCON_DEMO_A", "Living Room"), ("RINCON_DEMO_B", "Kitchen"),
                               ("RINCON_DEMO_C", "Bathroom")])
        music = Music(_demo_providers())
        registry.add(FakeV2())
    else:
        backend = SocoBackend(settings)
    sonos_accounts = SonosAccounts(backend, settings.data_dir / "sonos-accounts.json")
    if fake:
        catalogue = FakeCatalogue(tokens, sonos_accounts)
    else:
        catalogue = SonosCatalogue(backend.any_speaker, tokens, sonos_accounts)
        smapi = {n: SmapiService(n, device=backend.any_speaker, tokens=tokens)
                 for n in settings.smapi_services}
        spotify = smapi.get("Spotify") or SmapiService("Spotify", device=backend.any_speaker,
                                                       tokens=tokens)
        country = _country(settings)
        def storefront() -> str:  # the Settings choice wins, and applies without a restart
            return holder["app"].state.settings_store.country() or country

        music = Music([AppleCatalog(storefront), *smapi.values()])
        build = real_build(backend, sonos_accounts, registry, spotify,
                           lambda ev: holder["app"].state.store.music_event(ev),
                           storefront)
    shelf = ServiceShelf(catalogue, AccountStore(settings.data_dir / "music-accounts.json"),
                         registry)
    app = create_app(settings, backend, music, registry=registry, build=build, shelf=shelf,
                     sonos_accounts=sonos_accounts)
    holder["app"] = app
    redact = RedactToken()
    redact.add_secrets(app.state.accounts.secrets)
    redact.add_secrets(lambda: [app.state.token, settings.supervisor_token or ""])
    # uvicorn logs WS paths on its own loggers; everything else reaches the root handlers.
    for target in (logging.getLogger("uvicorn.error"), logging.getLogger("uvicorn.access"),
                   *logging.getLogger().handlers):
        target.addFilter(redact)
    tls = app.state.tls
    if not tls.serving:
        reason = tls.problem
        if reason in (None, "cert_missing", "key_missing"):
            reason = "certificate not found"
        logging.getLogger("roomencore").info("HTTPS off: %s", reason)
    options = {"host": settings.host, "port": settings.port, "log_level": settings.log_level}
    if not tls.serving:
        uvicorn.run(app, **options)
        return
    server = DualServer(uvicorn.Config(app, ssl_certfile=settings.certfile,
                                       ssl_keyfile=settings.keyfile, **options), tls=tls)
    with contextlib.suppress(KeyboardInterrupt):  # as uvicorn.run does
        server.run()
    if not server.started:
        sys.exit(3)  # as uvicorn.run does when the app fails to start


if __name__ == "__main__":
    main()
