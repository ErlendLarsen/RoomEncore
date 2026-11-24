"""Only runs when started by hand: web, API, iPhone Shortcuts or HA."""
from __future__ import annotations

from roomencore.automations.registry import TypeSpec

SPEC = TypeSpec("manual", "Run by hand only", [])
