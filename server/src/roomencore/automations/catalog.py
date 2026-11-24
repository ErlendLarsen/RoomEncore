"""The registry as JSON, so editors (web, HA, Shortcuts) can build their forms."""
from __future__ import annotations

from typing import Any

from roomencore.automations.registry import Registry, TypeSpec


def _spec(s: TypeSpec) -> dict[str, Any]:
    return {"type": s.type, "label": s.label, "fields": [f.to_dict() for f in s.fields],
            "needs_location": s.needs_location}


def catalog(reg: Registry) -> dict[str, list[dict[str, Any]]]:
    return {kind: [_spec(s) for s in getattr(reg, kind).values()]
            for kind in ("triggers", "conditions", "actions")}
