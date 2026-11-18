"""Run the server: python -m roomencore. ROOMENCORE_FAKE=1 uses three demo rooms."""

import logging
import os

import uvicorn

from roomencore.app import create_app
from roomencore.config import Settings, tls_files
from roomencore.logs import RedactToken
from roomencore.sonos.fake import FakeBackend
from roomencore.sonos.soco_backend import SocoBackend


def main() -> None:
    settings = Settings.from_env()
    logging.basicConfig(level=settings.log_level.upper())
    if os.environ.get("ROOMENCORE_FAKE") == "1":
        backend = FakeBackend([("RINCON_DEMO_A", "Living Room"), ("RINCON_DEMO_B", "Kitchen"),
                               ("RINCON_DEMO_C", "Bathroom")])
    else:
        backend = SocoBackend(settings)
    logging.getLogger("uvicorn.error").addFilter(RedactToken())  # uvicorn logs WS paths there
    logging.getLogger("uvicorn.access").addFilter(RedactToken())
    tls = tls_files(settings)
    if not tls:
        logging.getLogger("roomencore").info("HTTPS off: certificate not found")
    uvicorn.run(create_app(settings, backend), host=settings.host, port=settings.port,
                log_level=settings.log_level,
                ssl_certfile=tls[0] if tls else None, ssl_keyfile=tls[1] if tls else None)


if __name__ == "__main__":
    main()
