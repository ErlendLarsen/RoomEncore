"""Per-guest request limits (decisions 147, 148)."""
from __future__ import annotations

from collections.abc import Collection

from roomencore.errors import LimitReached
from roomencore.party.model import Party, PartyRequest


def check(party: Party, mine: list[PartyRequest], upcoming_uris: Collection[str]) -> None:
    """Raise LimitReached when this guest may not add another song.

    `mine` is all of the guest's requests; `upcoming_uris` the uris in the room's queue after
    the current track. Waiting = pending + queued songs still upcoming; total = pending + queued."""
    live = [r for r in mine if r.status in ("pending", "queued")]
    waiting = sum(r.status == "pending" or r.uri in upcoming_uris for r in live)
    if waiting >= party.max_waiting:
        raise LimitReached("waiting", party.max_waiting)
    if party.max_total is not None and len(live) >= party.max_total:
        raise LimitReached("total", party.max_total)
