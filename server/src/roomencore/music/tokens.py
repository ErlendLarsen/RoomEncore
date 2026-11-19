"""Private JSON token file implementing SoCo's token-store interface."""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path

from soco.music_services.token_store import TokenStoreBase

log = logging.getLogger(__name__)


class TokenFile(TokenStoreBase):
    """Service tokens on disk, mode 600. Never logged."""

    def __init__(self, path: Path, token_collection: str = "roomencore") -> None:
        super().__init__(token_collection=token_collection)
        self._path = Path(path)

    def _read(self) -> dict:
        try:
            return json.loads(self._path.read_text())
        except FileNotFoundError:
            return {}
        except ValueError:
            log.warning("music token file is corrupt; treating it as empty")
            return {}

    @staticmethod
    def _key(music_service_id, household_id) -> str:
        return f"{music_service_id}#{household_id}"

    def has_token(self, music_service_id, household_id) -> bool:
        return self._key(music_service_id, household_id) in self._read()

    def has_service(self, music_service_id) -> bool:
        prefix = f"{music_service_id}#"
        return any(k.startswith(prefix) for k in self._read())

    def load_token_pair(self, music_service_id, household_id):
        return self._read()[self._key(music_service_id, household_id)]

    def save_token_pair(self, music_service_id, household_id, token_pair) -> None:
        data = self._read()
        data[self._key(music_service_id, household_id)] = list(token_pair)
        self._write(data)

    def drop_service(self, music_service_id) -> None:
        """Forget a service's tokens so it shows as unlinked and can be relinked."""
        prefix = f"{music_service_id}#"
        data = self._read()
        kept = {k: v for k, v in data.items() if not k.startswith(prefix)}
        if kept != data:
            self._write(kept)

    def _write(self, data: dict) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._path.with_name(self._path.name + ".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(data, f)
        os.chmod(tmp, 0o600)
        os.replace(tmp, self._path)
