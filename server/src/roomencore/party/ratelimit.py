"""A sliding-window rate limiter keyed by string (decision 149)."""
from __future__ import annotations

import time
from collections import defaultdict, deque
from collections.abc import Callable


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
        hits = self._hits[key]
        while hits and now - hits[0] >= self._per_s:
            hits.popleft()
        if len(hits) >= self._max:
            return False
        hits.append(now)
        return True
