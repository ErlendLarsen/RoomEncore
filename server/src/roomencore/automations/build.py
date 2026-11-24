"""The full registry of built-in trigger, condition and action types."""
from __future__ import annotations

from roomencore.automations import actions, conditions, triggers
from roomencore.automations.registry import Registry


def build_registry() -> Registry:
    reg = Registry()
    triggers.register(reg)
    conditions.register(reg)
    actions.register(reg)
    return reg
