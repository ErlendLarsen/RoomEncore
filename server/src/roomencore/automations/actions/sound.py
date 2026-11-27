"""sleep_timer: set or clear the sleep timer on the groups of the given speakers."""
from __future__ import annotations

from roomencore.automations.registry import Field, TypeSpec


async def sleep_timer(ctx, cfg: dict) -> None:
    speakers = ctx.store.snapshot().speakers
    groups = dict.fromkeys(speakers[r].group_id for r in ctx.present(cfg["speakers"]))
    seconds = int(cfg.get("minutes") or 0) * 60 or None
    for group_id in groups:
        await ctx.backend.set_sleep_timer(group_id, seconds)


SPECS = (
    (TypeSpec("sleep_timer", "Sleep timer", [
        Field("speakers", "speakers", label="Speakers"),
        Field("minutes", "number", min=0, max=1439, label="Minutes"),
    ]), sleep_timer),
)
