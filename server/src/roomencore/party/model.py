"""Party, guests and song requests."""
from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Literal

Status = Literal["pending", "queued", "rejected", "removed"]


@dataclass(frozen=True)
class Party:
    group_id: str
    service: str
    code: str
    approval: bool
    max_waiting: int
    max_total: int | None
    started_at: float

    def to_json(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class Guest:
    id: int
    name: str
    blocked: bool
    joined_at: float

    def to_json(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class PartyRequest:
    id: int
    guest_id: int
    ref: str
    title: str
    artist: str | None
    art: str | None
    uri: str
    status: Status
    created_at: float

    def to_json(self) -> dict:
        return asdict(self)
