"""Keep secrets out of logs: API token (query string, Bearer header), account secrets."""

import logging
import re
from collections.abc import Callable

_TOKEN = re.compile(r"(token=)[^&\s\"]+")
_BEARER = re.compile(r"(Bearer )[^\s\"']+", re.IGNORECASE)
MIN_SECRET = 8


class RedactToken(logging.Filter):
    """Redact inside msg and args, keeping args' shape: uvicorn's access formatter unpacks them."""

    def __init__(self) -> None:
        super().__init__()
        self._sources: list[Callable[[], list[str]]] = []

    def add_secrets(self, source: Callable[[], list[str]]) -> None:
        self._sources.append(source)

    def _secrets(self) -> list[str]:
        out: list[str] = []
        for source in self._sources:
            try:
                out.extend(s for s in source() if len(s) >= MIN_SECRET)
            except Exception:  # noqa: BLE001 - logging must never fail on a bad source
                continue
        return out

    def _redact(self, value, secrets):
        if not isinstance(value, str):
            return value
        if "token=" in value:
            value = _TOKEN.sub(r"\1***", value)
        value = _BEARER.sub(r"\1***", value)
        for secret in secrets:
            if secret in value:
                value = value.replace(secret, "***")
        return value

    def filter(self, record: logging.LogRecord) -> bool:
        secrets = self._secrets()
        record.msg = self._redact(record.msg, secrets)
        if isinstance(record.args, tuple):
            record.args = tuple(self._redact(a, secrets) for a in record.args)
        elif isinstance(record.args, dict):
            record.args = {k: self._redact(v, secrets) for k, v in record.args.items()}
        return True
