"""sleep_timer: set or clear the sleep timer on the groups of the given rooms."""
from __future__ import annotations

from roomencore.automations.registry import Field, TypeSpec


async def sleep_timer(ctx, cfg: dict) -> None:
    rooms = ctx.store.snapshot().rooms
    groups = dict.fromkeys(rooms[r].group_id for r in ctx.present(cfg["rooms"]))
    seconds = int(cfg.get("minutes") or 0) * 60 or None
    for group_id in groups:
        await ctx.backend.set_sleep_timer(group_id, seconds)


SPECS = (
    (TypeSpec("sleep_timer", "Sleep timer", [
        Field("rooms", "rooms", label="Rooms"),
        Field("minutes", "number", min=0, max=1439, label="Minutes"),
    ]), sleep_timer),
)
