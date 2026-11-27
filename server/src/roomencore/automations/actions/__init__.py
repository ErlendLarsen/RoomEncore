"""Action types. Each impl is `async (ctx, cfg) -> None`; raising stops the run."""
from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from typing import Any

from roomencore.automations.registry import Registry
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore


@dataclass
class ActionContext:
    backend: SonosBackend
    store: StateStore
    scenes: Any
    automations: Any
    engine: Any
    depth: int = 0
    chain: tuple[str, ...] = ()
    skipped: list[str] = field(default_factory=list)
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep

    def present(self, speakers: list[str]) -> list[str]:
        """The speakers that exist and are reachable; the rest are recorded as skipped."""
        known = self.store.snapshot().speakers
        out = []
        for r in speakers:
            if r in known and known[r].available:
                out.append(r)
            elif r not in self.skipped:
                self.skipped.append(r)
        return out


def register(reg: Registry) -> None:
    from roomencore.automations.actions import flow, grouping, playback, sound, volume
    for mod in (playback, volume, grouping, flow, sound):
        for spec, fn in mod.SPECS:
            reg.add("actions", replace(spec, impl=fn))
