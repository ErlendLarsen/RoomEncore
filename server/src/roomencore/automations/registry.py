"""Registry of trigger/condition/action types and their field schemas.

Each type's fields drive both validation and the catalog the web editor and HA render.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Literal

from roomencore.errors import InvalidRequest

Kind = Literal["triggers", "conditions", "actions"]
FieldKind = Literal["speaker", "speakers", "scene", "playlist", "time", "weekdays", "number",
                    "enum", "text", "automation", "source", "bool"]

_TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


@dataclass(frozen=True)
class Field:
    name: str
    kind: FieldKind
    required: bool = True
    options: tuple[str, ...] | None = None
    min: float | None = None
    max: float | None = None
    label: str | None = None

    def check(self, value: Any) -> None:
        where = f"field {self.name}"
        ok = {
            "speaker": lambda v: isinstance(v, str) and v != "",
            "scene": lambda v: isinstance(v, str) and v != "",
            "playlist": lambda v: isinstance(v, str) and v != "",
            "automation": lambda v: isinstance(v, str) and v != "",
            "text": lambda v: isinstance(v, str),
            "speakers": lambda v: isinstance(v, list) and all(isinstance(r, str) and r for r in v),
            "time": lambda v: isinstance(v, str) and bool(_TIME.match(v)),
            "weekdays": lambda v: isinstance(v, list)
            and all(isinstance(d, int) and 0 <= d <= 6 for d in v),
            "bool": lambda v: isinstance(v, bool),
            "enum": lambda v: v in (self.options or ()),
            "source": lambda v: isinstance(v, dict) and isinstance(v.get("uri"), str),
            "number": self._number_ok,
        }[self.kind]
        if not ok(value):
            raise InvalidRequest(f"{where}: invalid value")

    def _number_ok(self, v: Any) -> bool:
        if isinstance(v, bool) or not isinstance(v, int | float):
            return False
        return (self.min is None or v >= self.min) and (self.max is None or v <= self.max)

    def to_dict(self) -> dict[str, Any]:
        d: dict[str, Any] = {"name": self.name, "kind": self.kind, "required": self.required,
                             "label": self.label or self.name.replace("_", " ").capitalize()}
        if self.options is not None:
            d["options"] = list(self.options)
        if self.min is not None:
            d["min"] = self.min
        if self.max is not None:
            d["max"] = self.max
        return d


@dataclass
class TypeSpec:
    """One trigger/condition/action type. `impl` is the module or object that runs it."""

    type: str
    label: str
    fields: list[Field]
    impl: Any = None
    needs_location: bool = False
    extra_check: Callable[[dict], None] | None = field(default=None, repr=False)

    def validate(self, cfg: dict) -> None:
        for f in self.fields:
            if cfg.get(f.name) is None:
                if f.required:
                    raise InvalidRequest(f"{self.type}: missing field {f.name}")
                continue
            f.check(cfg[f.name])
        if self.extra_check:
            self.extra_check(cfg)


class Registry:
    def __init__(self) -> None:
        self.triggers: dict[str, TypeSpec] = {}
        self.conditions: dict[str, TypeSpec] = {}
        self.actions: dict[str, TypeSpec] = {}

    def add(self, kind: Kind, spec: TypeSpec) -> None:
        getattr(self, kind)[spec.type] = spec

    def validate(self, kind: Kind, cfg: Any) -> None:
        if not isinstance(cfg, dict) or not isinstance(cfg.get("type"), str):
            raise InvalidRequest(f"{kind} entry needs a type")
        spec = getattr(self, kind).get(cfg["type"])
        if spec is None:
            raise InvalidRequest(f"unknown {kind[:-1]} type {cfg['type']}")
        spec.validate(cfg)
