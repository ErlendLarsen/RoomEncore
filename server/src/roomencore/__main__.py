"""Run the server: python -m roomencore."""

import logging

import uvicorn

from roomencore.app import create_app
from roomencore.config import Settings


def main() -> None:
    settings = Settings.from_env()
    logging.basicConfig(level=settings.log_level.upper())
    uvicorn.run(create_app(settings), host=settings.host, port=settings.port,
                log_level=settings.log_level)


if __name__ == "__main__":
    main()
