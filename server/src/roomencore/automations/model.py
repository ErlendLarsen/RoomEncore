"""Automation type: triggers (OR) → conditions (AND) → actions (in order)."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

DEFAULT_COOLDOWN_S = 60


@dataclass(frozen=True)
class Automation:
    id: str
    name: str
    enabled: bool = True
    cooldown_s: int = DEFAULT_COOLDOWN_S
    triggers: list[dict] = field(default_factory=list)
    conditions: list[dict] = field(default_factory=list)
    actions: list[dict] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Automation:
        return cls(
            id=data["id"],
            name=data["name"],
            enabled=data.get("enabled", True),
            cooldown_s=data.get("cooldown_s", DEFAULT_COOLDOWN_S),
            triggers=list(data.get("triggers") or []),
            conditions=list(data.get("conditions") or []),
            actions=list(data.get("actions") or []),
        )
