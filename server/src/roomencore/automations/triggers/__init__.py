"""Trigger types. Each module has a SPEC and one of on_state / on_event / on_minute."""
from __future__ import annotations

from dataclasses import replace

from roomencore.automations.registry import Registry
from roomencore.automations.triggers import (
    manual,
    playback,
    playlist,
    source,
    sun,
    time,
    track,
    volume,
)

MODULES = (time, sun, playback, volume, source, track, playlist, manual)


def register(reg: Registry) -> None:
    for mod in MODULES:
        reg.add("triggers", replace(mod.SPEC, impl=mod))
