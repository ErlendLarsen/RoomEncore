"""A sliding-window rate limiter keyed by string (decision 149)."""
from __future__ import annotations

import time
from collections import defaultdict, deque
from collections.abc import Callable

_SWEEP_AT = 1000


class SlidingLimiter:
    def __init__(self, max_hits: int, per_s: float,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self._max = max_hits
        self._per_s = per_s
        self._clock = clock
        self._hits: defaultdict[str, deque[float]] = defaultdict(deque)

    def hit(self, key: str) -> bool:
        """Record a hit; False when `key` is over the limit (the hit is not counted)."""
        now = self._clock()
        if len(self._hits) > _SWEEP_AT:
            self._sweep(now)
        hits = self._hits[key]
        while hits and now - hits[0] >= self._per_s:
            hits.popleft()
        if len(hits) >= self._max:
            return False
        hits.append(now)
        return True

    def full(self, key: str) -> bool:
        """True when `key` is at the limit right now; records nothing."""
        now = self._clock()
        return sum(1 for t in self._hits.get(key, ()) if now - t < self._per_s) >= self._max

    def _sweep(self, now: float) -> None:
        """Forget keys whose hits have all left the window, so memory stays bounded."""
        stale = [k for k, h in self._hits.items() if not h or now - h[-1] >= self._per_s]
        for key in stale:
            del self._hits[key]
