"""wait and run_automation."""
from __future__ import annotations

from roomencore.automations.registry import Field, TypeSpec

MAX_DEPTH = 3


async def wait(ctx, cfg: dict) -> None:
    await ctx.sleep(cfg["seconds"])


async def run_automation(ctx, cfg: dict) -> None:
    await ctx.engine.run_nested(ctx, cfg["automation_id"])


SPECS = (
    (TypeSpec("wait", "Wait", [Field("seconds", "number", min=0, max=3600, label="Seconds")]),
     wait),
    (TypeSpec("run_automation", "Run another automation", [
        Field("automation_id", "automation", label="Automation")]), run_automation),
)
