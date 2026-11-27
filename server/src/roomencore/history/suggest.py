"""Score past plays by how well they fit the current time of day and day type."""
from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Collection, Iterable
from dataclasses import dataclass
from datetime import date, datetime, tzinfo

from roomencore.history.store import Play

WINDOW_S = 90 * 86400
MIN_DISTINCT_DATES = 2


@dataclass(frozen=True)
class Suggestion:
    play: Play  # newest row for that ref
    score: float


def _minutes(dt: datetime) -> int:
    return dt.hour * 60 + dt.minute


def suggest(plays: Iterable[Play], now: float, tz: tzinfo, limit: int,
            speaker_id: str | None = None,
            exclude_refs: Collection[str] = ()) -> list[Suggestion]:
    local_now = datetime.fromtimestamp(now, tz)
    now_min = _minutes(local_now)
    now_weekend = local_now.weekday() >= 5
    scores: dict[str, float] = defaultdict(float)
    dates: dict[str, set[date]] = defaultdict(set)
    newest: dict[str, Play] = {}
    for p in plays:
        if not (now - WINDOW_S <= p.at <= now):
            continue
        if speaker_id is not None and speaker_id not in p.speakers:
            continue
        lt = datetime.fromtimestamp(p.at, tz)
        d = abs(_minutes(lt) - now_min)
        d = min(d, 1440 - d)
        if d <= 60:
            tod = 1.0
        elif d <= 120:
            tod = 0.5
        else:
            continue
        day = 1.0 if (lt.weekday() >= 5) == now_weekend else 0.4
        rec = math.exp(-(now - p.at) / 86400 / 30)
        scores[p.ref] += tod * day * rec
        dates[p.ref].add(lt.date())
        if p.ref not in newest or p.at > newest[p.ref].at:
            newest[p.ref] = p
    out = [Suggestion(newest[r], s) for r, s in scores.items()
           if len(dates[r]) >= MIN_DISTINCT_DATES and r not in exclude_refs]
    out.sort(key=lambda s: (-s.score, -s.play.at))
    return out[:limit]
