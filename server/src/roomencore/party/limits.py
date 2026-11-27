"""Per-guest request limits (decisions 147, 148)."""
from __future__ import annotations

from collections import Counter

from roomencore.errors import LimitReached
from roomencore.party.model import Party, PartyRequest


def waiting(mine: list[PartyRequest], upcoming: Counter[str]) -> int:
    """Pending requests plus queued ones still upcoming; a uri counts at most as often as it
    is upcoming, so a song requested again after it played counts once."""
    queued = Counter(r.uri for r in mine if r.status == "queued")
    return (sum(r.status == "pending" for r in mine)
            + sum(min(n, upcoming[uri]) for uri, n in queued.items()))


def check(party: Party, mine: list[PartyRequest], upcoming: Counter[str]) -> None:
    """Raise LimitReached when this guest may not add another song.

    `mine` is all of the guest's requests; `upcoming` counts the uris in the speaker's queue after
    the current track. Total = pending + queued."""
    live = [r for r in mine if r.status in ("pending", "queued")]
    if waiting(mine, upcoming) >= party.max_waiting:
        raise LimitReached("waiting", party.max_waiting)
    if party.max_total is not None and len(live) >= party.max_total:
        raise LimitReached("total", party.max_total)
