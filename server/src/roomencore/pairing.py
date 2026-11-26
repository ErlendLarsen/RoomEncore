"""Short-lived pairing codes that hand a new phone the API token (decisions 155, 156)."""
from __future__ import annotations

import hmac
import secrets
import time
from collections.abc import Callable

TTL_S = 300
MAX_LIVE = 5
MAX_FAILURES = 20


class PairingCodes:
    """In memory on purpose: a restart cancels every code."""

    def __init__(self, clock: Callable[[], float] = time.time) -> None:
        self._clock = clock
        self._codes: dict[str, float] = {}  # code -> expires_at, oldest first
        self._failures = 0

    def create(self) -> tuple[str, float]:
        self._expire()
        code = f"{secrets.randbelow(10**6):06d}"
        while code in self._codes:
            code = f"{secrets.randbelow(10**6):06d}"
        while len(self._codes) >= MAX_LIVE:
            del self._codes[next(iter(self._codes))]
        expires_at = self._clock() + TTL_S
        self._codes[code] = expires_at
        return code, expires_at

    def claim(self, code: str) -> bool:
        """Use `code` up; False when it is wrong, expired or used."""
        self._expire()
        match = next((c for c in self._codes
                      if hmac.compare_digest(c.encode(), code.encode())), None)
        if match is not None:
            del self._codes[match]
            return True
        self._failures += 1
        if self._failures >= MAX_FAILURES:
            self._codes.clear()
            self._failures = 0
        return False

    def _expire(self) -> None:
        now = self._clock()
        for code in [c for c, at in self._codes.items() if at <= now]:
            del self._codes[code]
