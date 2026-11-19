"""Per-provider account data on disk, mode 600. Secret values are never logged."""
from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)

SECRET_KEYS = {"user_token", "dev_token", "refresh_token", "access_token", "key", "token"}


class AccountStore:
    def __init__(self, path: Path) -> None:
        self._path = Path(path)
        self._cache: dict[str, dict[str, Any]] | None = None

    def _read(self) -> dict[str, dict[str, Any]]:
        # Cached: the log filter asks for secrets on every record.
        if self._cache is None:
            self._cache = self._load()
        return dict(self._cache)

    def _load(self) -> dict[str, dict[str, Any]]:
        try:
            data = json.loads(self._path.read_text())
        except FileNotFoundError:
            return {}
        except ValueError:
            log.warning("music account file is corrupt; treating it as empty")
            return {}
        return data if isinstance(data, dict) else {}

    def _write(self, data: dict) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._path.with_name(self._path.name + ".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(data, f)
        os.chmod(tmp, 0o600)
        os.replace(tmp, self._path)
        self._cache = data

    def get(self, provider: str) -> dict[str, Any]:
        return dict(self._read().get(provider, {}))

    def set(self, provider: str, data: dict[str, Any]) -> None:
        all_ = self._read()
        all_[provider] = dict(data)
        self._write(all_)

    def delete(self, provider: str) -> None:
        all_ = self._read()
        if all_.pop(provider, None) is not None:
            self._write(all_)

    def secrets(self) -> list[str]:
        return [
            v for account in self._read().values() if isinstance(account, dict)
            for k, v in account.items() if k in SECRET_KEYS and isinstance(v, str) and v
        ]
