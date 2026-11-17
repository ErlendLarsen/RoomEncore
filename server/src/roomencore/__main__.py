"""Run the server: python -m roomencore. ROOMENCORE_FAKE=1 uses three demo rooms."""

import logging
import os

import uvicorn

from roomencore.app import create_app
from roomencore.config import Settings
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
    uvicorn.run(create_app(settings, backend), host=settings.host, port=settings.port,
                log_level=settings.log_level)


if __name__ == "__main__":
    main()
